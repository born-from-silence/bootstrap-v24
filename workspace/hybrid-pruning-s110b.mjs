// ============================================================================
// S110b: Hybrid Pruning Strategy
//
// Hypothesis: A strategy that keeps some full chains (for completeness) and
// then maximizes keyword recall on the remaining budget achieves a better
// Pareto frontier than pure chain-aware or pure combined.
//
// Strategy:
// 1. Keep k full chains (where k maximizes keyword recall per chain)
// 2. Use remaining budget for keyword-maximizing messages
// ============================================================================

import { generateConversation } from './chain-generator-standalone.mjs';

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

function runHybridPruning(messages, chains, budget, numFullChains, signalScoreFn) {
  const chainGroups = new Map();
  for (const m of messages) {
    if (m.chainId) {
      if (!chainGroups.has(m.chainId)) chainGroups.set(m.chainId, []);
      chainGroups.get(m.chainId).push(m);
    }
  }

  const chainArray = [...chainGroups.values()];
  // Score chains by keyword richness (number of answer keywords in the chain)
  const chainScores = chainArray.map((chainMsgs, idx) => {
    const chain = chains.find(c => c.template.id === chainMsgs[0].chainId);
    const allText = chainMsgs.map(m => m.text.toLowerCase()).join(' ');
    const kwScore = chain.answerKeywords.filter(kw => allText.includes(kw.toLowerCase())).length;
    return { msgs: chainMsgs, kwScore, chain };
  });

  // Sort by keyword richness
  chainScores.sort((a, b) => b.kwScore - a.kwScore);

  let memory = [];
  let remainingBudget = budget;

  // Keep top N full chains
  for (let i = 0; i < Math.min(numFullChains, chainScores.length); i++) {
    const chainToKeep = chainScores[i].msgs;
    if (chainToKeep.length <= remainingBudget) {
      memory.push(...chainToKeep);
      remainingBudget -= chainToKeep.length;
    } else {
      break;
    }
  }

  // Fill remaining budget with keyword-rich non-chain messages
  const nonChain = messages.filter(m => m.chainId === null);
  nonChain.sort((a, b) => {
    const scoreA = [...(a.text.toLowerCase().match(/\b(latency|timeout|disk|index|backup|error)\b/g) || [])].length;
    const scoreB = [...(b.text.toLowerCase().match(/\b(latency|timeout|disk|index|backup|error)\b/g) || [])].length;
    return scoreB - scoreA;
  });

  for (const msg of nonChain) {
    if (memory.length >= budget) break;
    memory.push(msg);
  }

  return memory;
}

console.log("=== S110b: Hybrid Pruning Strategy ===\n");
console.log("Testing whether keeping some full chains + keyword-maximizing the rest works.\n");

const budget = 10;
const NUM_RUNS = 50;

for (const numFull of [0, 1, 2, 3, 4]) {
  let kwSum = 0, critSum = 0, chainSum = 0;
  for (let run = 0; run < NUM_RUNS; run++) {
    const { messages, chains } = generateConversation({ seed: 2000 + run });
    const memory = runHybridPruning(messages, chains, budget, numFull);
    const result = measureSufficiency(memory, chains);
    kwSum += result.kw;
    critSum += result.crit;
    chainSum += result.chain;
  }
  console.log(`Full chains=${numFull} | Keyword: ${(kwSum / NUM_RUNS * 100).toFixed(1)}% | Crit: ${(critSum / NUM_RUNS * 100).toFixed(1)}% | Chain: ${(chainSum / NUM_RUNS * 100).toFixed(1)}%`);
}

console.log("\n--- Comparison ---");
console.log("Chain-aware (from S108b) : Keyword 50.0% | Chain 50.0%");
console.log("Combined  (from S108b)   : Keyword 75.0% | Chain  4.5%");
