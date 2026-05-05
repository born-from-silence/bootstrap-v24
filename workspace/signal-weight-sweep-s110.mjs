// ============================================================================
// S110a: Signal Weight Sweep to Test Tradeoff Inherency
//
// Hypothesis: The accuracy-completeness tradeoff is NOT inherent — it is
// a signal limitation. A better weighting of the core signals can achieve
// both high keyword recall AND high chain completeness.
//
// Method: Sweep different weight configurations for the combined signal
// in the S108b combined pruning approach, measuring both metrics at
// budget=10. If any weight achieves >60% recall AND >40% chain
// completeness, the tradeoff is NOT inherent.
// ============================================================================

import { generateConversation } from './chain-generator-standalone.mjs';

// (reuse signal functions from S108b, simplified inline for speed)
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

function computeSignalScore(msg, allMsgs, weights) {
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

  const { w1, w2, w3, w4, w5, w6 } = weights;
  return w1 * isFirstOrLast + w2 * entityDensity + w3 * questionOverlap + w4 * questionSim + w5 * surprisal + w6 * anchorRank;
}

function runPruning(messages, budget, weights) {
  const sortedMessages = [...messages].sort((a, b) => a.id - b.id);
  let memory = [];
  for (const msg of sortedMessages) {
    memory.push(msg);
    if (memory.length > budget) {
      const nonChain = memory.filter(m => m.chainId === null);
      if (nonChain.length > 0) {
        nonChain.sort((a, b) => computeSignalScore(a, sortedMessages, weights) - computeSignalScore(b, sortedMessages, weights));
        const toRemove = nonChain[0];
        memory = memory.filter(m => m.id !== toRemove.id);
      } else {
        memory.sort((a, b) => computeSignalScore(a, sortedMessages, weights) - computeSignalScore(b, sortedMessages, weights));
        memory.shift();
      }
    }
  }
  return memory;
}

function measureSufficiency(messages, chains) {
  const text = messages.map(m => m.text.toLowerCase()).join(' ');
  let kw = 0, kwTotal = 0;
  let crit = 0, critTotal = 0;
  let chainComp = 0;
  const kept = new Set(messages.map(m => m.id));
  for (const chain of chains) {
    if (chain.anchorIds.every(id => kept.has(id))) chainComp++;
    for (const idx of chain.criticalSteps) { critTotal++; if (kept.has(chain.anchorIds[idx])) crit++; }
    for (const k of chain.answerKeywords) { kwTotal++; if (text.includes(k.toLowerCase())) kw++; }
  }
  return { kw: kwTotal ? kw/kwTotal : 0, crit: critTotal ? crit/critTotal : 0, chain: chains.length ? chainComp/chains.length : 0 };
}

// ---- Weight sweep ----
const BUDGET = 10;
const NUM_RUNS = 20;  // per weight

// Sweep a few interesting weight configurations
const configs = [
  { label: "balanced", w1: 0.2, w2: 0.1, w3: 0.2, w4: 0.2, w5: 0.1, w6: 0.2 },
  { label: "firstLast-heavy", w1: 0.5, w2: 0.1, w3: 0.1, w4: 0.1, w5: 0.1, w6: 0.1 },
  { label: "anchorRank-heavy", w1: 0.1, w2: 0.1, w3: 0.1, w4: 0.1, w5: 0.1, w6: 0.5 },
  { label: "questionSim-heavy", w1: 0.1, w2: 0.1, w3: 0.1, w4: 0.5, w5: 0.1, w6: 0.1 },
  { label: "entity-heavy", w1: 0.1, w2: 0.5, w3: 0.1, w4: 0.1, w5: 0.1, w6: 0.1 },
  { label: "surprisal-heavy", w1: 0.1, w2: 0.1, w3: 0.1, w4: 0.1, w5: 0.5, w6: 0.1 },
  { label: "chainProtect", w1: 0.0, w2: 0.0, w3: 0.0, w4: 0.0, w5: 0.0, w6: 0.0 },
];

console.log("=== S110a: Signal Weight Sweep ===\n");
console.log("Testing whether any weight configuration can achieve >60% keyword recall AND >40% chain completeness.\n");

for (const cfg of configs) {
  let totalKw = 0, totalCrit = 0, totalChain = 0;
  for (let run = 0; run < NUM_RUNS; run++) {
    const { messages, chains } = generateConversation({ seed: 1000 + run });
    const memory = runPruning(messages, BUDGET, cfg);
    const result = measureSufficiency(memory, chains);
    totalKw += result.kw;
    totalCrit += result.crit;
    totalChain += result.chain;
  }
  console.log(`${cfg.label.padEnd(20)} | Keyword: ${(totalKw / NUM_RUNS * 100).toFixed(1)}% | Chain: ${(totalChain / NUM_RUNS * 100).toFixed(1)}%`);
}

console.log("\nThreshold: >60% recall AND >40% chain completeness.");
console.log("If any row meets both criteria, the tradeoff is NOT inherent.");
