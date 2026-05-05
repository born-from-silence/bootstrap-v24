import { generateConversation } from './chain-generator-standalone.mjs';

// (re-import signal functions from S108b for brevity)
function tokenize(text) { return (text || "").toLowerCase().replace(/[^\w\s]/g, " ").match(/\b[a-z][a-z0-9_]{2,}\b/g) || []; }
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
  const isFirstOrLast = (msg.chainOffset === 0 || msg.chainOffset === 4) ? 1 : 0;
  const entityDensity = words.reduce((sum, w) => sum + w.length, 0) / Math.max(words.length, 1);
  const questionVec = tfVector("investigate issue fix resolve problem error debug");
  const stepWords = new Set(tokenize(step));
  const questionWords = new Set();
  for (const [word] of questionVec) questionWords.add(word);
  const overlap = [...stepWords].filter(w => questionWords.has(w)).length;
  const questionOverlap = overlap / Math.max(questionWords.size, 1);
  const questionSim = cosineSim(stepVec, questionVec);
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
function runCombinedPruning(messages, budget) {
  const sortedMessages = [...messages].sort((a, b) => a.id - b.id);
  let memory = [];
  for (const msg of sortedMessages) {
    memory.push(msg);
    if (memory.length > budget) {
      const chainMsgs = memory.filter(m => m.chainId !== null);
      const nonChainMsgs = memory.filter(m => m.chainId === null);
      if (nonChainMsgs.length > 0) {
        nonChainMsgs.sort((a, b) => computeSignalScore(a, sortedMessages) - computeSignalScore(b, sortedMessages));
        const toRemove = nonChainMsgs[0];
        memory = memory.filter(m => m.id !== toRemove.id);
      } else {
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
console.log("=== S108b Stress Test: Combined at Budget=10 ===\n");
const results = { combined: { kw: 0, crit: 0, chain: 0 } };
for (let run = 0; run < 50; run++) {
  const { messages, chains } = generateConversation({ seed: 700 + run });
  const memory = runCombinedPruning(messages, 10);
  const result = measureSufficiency(memory, chains);
  results.combined.kw += result.keywordRecall;
  results.combined.crit += result.criticalStepRecall;
  results.combined.chain += result.chainCompleteness;
}
console.log(`Budget=10 over 50 runs:`);
console.log(`Combined: Keyword=${(results.combined.kw/50*100).toFixed(1)}% Critical=${(results.combined.crit/50*100).toFixed(1)}% Chain=${(results.combined.chain/50*100).toFixed(1)}%`);
