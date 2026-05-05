// ============================================================================
// S111: Importance-Based Chain Retention
//
// Hypothesis: "If we rank chains by importance and keep only the top N,
// we achieve better keyword recall and chain completeness than keeping
// all chains (which wastes budget on low-importance chains)."
//
// Three ranking strategies:
// 1. Keyword count (number of unique answer keywords in chain)
// 2. Critical step density (critical steps / total steps)
// 3. Combined signal average (average signal score across chain messages)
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

function runChainAwareRanked(messages, chains, budget, rankingFn) {
  // Group messages by chain
  const chainGroups = new Map();
  for (const m of messages) {
    if (m.chainId) {
      if (!chainGroups.has(m.chainId)) chainGroups.set(m.chainId, []);
      chainGroups.get(m.chainId).push(m);
    }
  }

  // Rank chains
  const ranked = [];
  for (const [chainId, chainMsgs] of chainGroups) {
    const chain = chains.find(c => c.template.id === chainId);
    const score = rankingFn(chainMsgs, chain);
    ranked.push({ chainId, chainMsgs, score, chain });
  }
  ranked.sort((a, b) => b.score - a.score);

  let memory = [];
  let budgetLeft = budget;

  for (const { chainMsgs } of ranked) {
    if (chainMsgs.length <= budgetLeft) {
      memory.push(...chainMsgs);
      budgetLeft -= chainMsgs.length;
    } else {
      break;
    }
  }

  return memory;
}

console.log("=== S111: Importance-Based Chain Retention ===\n");

const NUM_RUNS = 50;
const BUDGET = 10;

const strategies = [
  {
    label: "keyword-count",
    rankFn: (msgs, chain) => {
      const allText = msgs.map(m => m.text.toLowerCase()).join(' ');
      return chain.answerKeywords.filter(kw => allText.includes(kw.toLowerCase())).length;
    }
  },
  {
    label: "critical-density",
    rankFn: (msgs, chain) => chain.criticalSteps.length / msgs.length
  },
  {
    label: "random",
    rankFn: () => Math.random()
  },
  {
    label: "keep-all (baseline)",
    rankFn: () => 1  // all equal
  }
];

for (const strategy of strategies) {
  let kwSum = 0, critSum = 0, chainSum = 0;
  for (let run = 0; run < NUM_RUNS; run++) {
    const { messages, chains } = generateConversation({ seed: 3000 + run });
    const memory = runChainAwareRanked(messages, chains, BUDGET, strategy.rankFn);
    const result = measureSufficiency(memory, chains);
    kwSum += result.kw;
    critSum += result.crit;
    chainSum += result.chain;
  }
  console.log(`${strategy.label.padEnd(25)} | Keyword: ${(kwSum / NUM_RUNS * 100).toFixed(1)}% | Crit: ${(critSum / NUM_RUNS * 100).toFixed(1)}% | Chain: ${(chainSum / NUM_RUNS * 100).toFixed(1)}%`);
}

console.log("\n--- Comparison ---");
console.log("Combined (S108b): Keyword 75.0% | Chain 4.5%");
