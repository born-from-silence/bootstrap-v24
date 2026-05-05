// ============================================================================
// S108b: Chain-Aware + Signal-Guided Combined Pruning
//
// Hypothesis: The ideal approach combines chain detection (from chain-aware)
// with critical-step prioritization (from signal). This outperforms either
// alone under memory pressure.
// ============================================================================

import { generateConversation } from './chain-generator-standalone.mjs';

// reuse signal functions from S108
function tokenize(text) {
  return (text || "").toLowerCase().replace(/[^\w\s]/g, " ").match(/\b[a-z][a-z0-9_]{2,}\b/g) || [];
}

function tfVector(text) {
  const words = tokenize(text);
  const freq = new Map();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  const total = words.length;
  if (total === 0) return new Map();
  for (const [k, v] of freq) freq.set(k, v / total);
  return freq;
}

function cosineSim(a, b) {
  let dot = 0, aNorm = 0, bNorm = 0;
  for (const [k, v] of a) { aNorm += v*v; const bv = b.get(k); if (bv !== undefined) dot += v*bv; }
  for (const v of b.values()) bNorm += v*v;
  const denom = Math.sqrt(aNorm) * Math.sqrt(bNorm);
  return denom === 0 ? 0 : dot/denom;
}

function computeSignalScore(msg, allMsgs) {
  const step = msg.text;
  const stepVec = tfVector(step);
  const words = step.split(/\s+/);

  // Position
  const isFirstOrLast = (msg.chainOffset === 0 || msg.chainOffset === 4) ? 1 : 0;

  // Entity density
  const entityDensity = words.reduce((sum, w) => sum + w.length, 0) / Math.max(words.length, 1);

  // Question overlap (simple heuristic: check for question words)
  const questionVec = tfVector("investigate issue fix resolve problem error debug");
  const stepWords = new Set(tokenize(step));
  const questionWords = new Set();
  for (const [word] of questionVec) questionWords.add(word);
  const overlap = [...stepWords].filter(w => questionWords.has(w)).length;
  const questionOverlap = overlap / Math.max(questionWords.size, 1);

  // Cosine sim to question
  const questionSim = cosineSim(stepVec, questionVec);

  // Surprisal
  const chainMsgs = allMsgs.filter(m => m.chainId === msg.chainId);
  const chainAvg = new Map();
  for (const m of chainMsgs) {
    const vec = tfVector(m.text);
    for (const [word, prob] of vec) {
      chainAvg.set(word, (chainAvg.get(word) || 0) + prob);
    }
  }
  for (const [word, sum] of chainAvg) chainAvg.set(word, sum / chainMsgs.length);
  let kl = 0;
  for (const [word, p] of stepVec) {
    const q = chainAvg.get(word) || 1e-10;
    kl += p * Math.log(p / q);
  }
  const surprisal = kl;

  // AnchorRank
  const recency = msg.id / allMsgs.length;
  let semanticShift = 0;
  if (msg.chainOffset > 0) {
    const prevMsg = chainMsgs.find(m => m.chainOffset === msg.chainOffset - 1);
    if (prevMsg) {
      const prevVec = tfVector(prevMsg.text);
      semanticShift = 1 - cosineSim(stepVec, prevVec);
    }
  }
  const entityScore = stepWords.size / Math.max(words.length, 1);
  const anchorRank = 0.3 * recency + 0.4 * semanticShift + 0.3 * entityScore;

  return isFirstOrLast * 0.2 + entityDensity * 0.1 + questionOverlap * 0.2 + questionSim * 0.2 + surprisal * 0.1 + anchorRank * 0.2;
}

// Combined pruning: first detect chains, then prioritize within chains
function runCombinedPruning(messages, chains, budget) {
  const sortedMessages = [...messages].sort((a, b) => a.id - b.id);
  let memory = [];

  for (const msg of sortedMessages) {
    memory.push(msg);
    if (memory.length > budget) {
      // Separate chain and non-chain messages
      const chainMsgs = memory.filter(m => m.chainId !== null);
      const nonChainMsgs = memory.filter(m => m.chainId === null);

      // If we have non-chain messages, drop the lowest-scored non-chain
      if (nonChainMsgs.length > 0) {
        nonChainMsgs.sort((a, b) => computeSignalScore(a, sortedMessages) - computeSignalScore(b, sortedMessages));
        const toRemove = nonChainMsgs[0];
        memory = memory.filter(m => m.id !== toRemove.id);
      } else {
        // All messages are chain messages: drop the lowest-scored chain message
        memory.sort((a, b) => computeSignalScore(a, sortedMessages) - computeSignalScore(b, sortedMessages));
        memory.shift();
      }
    }
  }

  return memory;
}

function measureSufficiency(messages, chains) {
  const allText = messages.map(m => m.text).join(" ").toLowerCase();
  let keywordHits = 0, keywordTotal = 0;
  let criticalStepHits = 0, criticalStepTotal = 0;
  let chainComplete = 0;
  const keptIds = new Set(messages.map(m => m.id));

  for (const chain of chains) {
    const chainMsgIds = chain.anchorIds;
    const allInSet = chainMsgIds.every(id => keptIds.has(id));
    if (allInSet) chainComplete++;

    for (const idx of chain.criticalSteps) {
      const msgId = chain.anchorIds[idx];
      criticalStepTotal++;
      if (keptIds.has(msgId)) criticalStepHits++;
    }

    for (const kw of chain.answerKeywords) {
      keywordTotal++;
      if (allText.includes(kw.toLowerCase())) keywordHits++;
    }
  }

  const numChains = chains.length;
  return {
    keywordRecall: keywordTotal > 0 ? keywordHits / keywordTotal : 0,
    criticalStepRecall: criticalStepTotal > 0 ? criticalStepHits / criticalStepTotal : 0,
    chainCompleteness: numChains > 0 ? chainComplete / numChains : 0
  };
}

// Run test
console.log("=== S108b: Combined Chain-Aware + Signal Pruning ===\n");

const NUM_RUNS = 100;
let combinedKw = 0, combinedCrit = 0, combinedChain = 0;

for (let run = 0; run < NUM_RUNS; run++) {
  const { messages, chains } = generateConversation({ seed: 600 + run });
  const memory = runCombinedPruning(messages, chains, 20);
  const result = measureSufficiency(memory, chains);
  combinedKw += result.keywordRecall;
  combinedCrit += result.criticalStepRecall;
  combinedChain += result.chainCompleteness;
}

combinedKw /= NUM_RUNS;
combinedCrit /= NUM_RUNS;
combinedChain /= NUM_RUNS;

console.log(`Results over ${NUM_RUNS} runs:\n`);
console.log("Strategy             | KeywordRecall | CriticalStepRecall | ChainCompleteness");
console.log("---------------------|---------------|--------------------|------------------");
console.log(`Combined (test)      | ${(combinedKw * 100).toFixed(1)}%        | ${(combinedCrit * 100).toFixed(1)}%              | ${(combinedChain * 100).toFixed(1)}%`);
console.log("Top-K (from S108)   | 20.5%         | 12.0%              | 4.5%");
console.log("Chain-Aware (S108)  | 77.8%         | 69.0%              | 6.8%");
console.log("Signal (S108)       | 25.5%         | 21.9%              | 0.0%");
