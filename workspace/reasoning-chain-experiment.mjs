// ============================================================================
// Reasoning Chain Coherence Experiment — v24b S103
// 
// HYPOTHESIS H1: A pruned context's "reasoning chain completeness" is a 
// stronger predictor of answer correctness than anchor recall alone.
//
// HYPOTHESIS H2: Chain-aware subset selection produces different (and better)
// pruning decisions than top-k by individual message scores.
//
// NEW CONTRIBUTION:
// - Define "reasoning chain" as a path through messages where each step is
//   semantically connected to the next.
// - Define "chain completeness" as the fraction of anchor pairs that remain
//   reachable via retained-message paths.
// - Compare chain-aware selection vs top-k ensemble scoring.
// ============================================================================

// --- UTILITIES (same as S102) ---
function tokenize(text) {
  const words = (text || "").toLowerCase().replace(/[^\w\s]/g, " ").match(/\b[a-z][a-z0-9_]{2,}\b/g) || [];
  return [...new Set(words)];
}

function tfVector(text) {
  const words = (text || "").toLowerCase().replace(/[^\w\s]/g, " ").match(/\b[a-z][a-z0-9_]{2,}\b/g) || [];
  const freq = new Map();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  const total = words.length;
  if (total === 0) return new Map();
  for (const [k, v] of freq) freq.set(k, v / total);
  return freq;
}

function cosineSim(a, b) {
  let dot = 0, aNorm = 0, bNorm = 0;
  for (const [k, v] of a) {
    aNorm += v * v;
    const bv = b.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  for (const v of b.values()) bNorm += v * v;
  const denom = Math.sqrt(aNorm) * Math.sqrt(bNorm);
  return denom === 0 ? 0 : dot / denom;
}

function seededRand(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ============================================================================
// DATA GENERATION: Conversations with MULTI-HOP reasoning chains
// ============================================================================
// 
// Unlike S102's isolated anchors, here each answer requires following a CHAIN
// of reasoning steps. The chain consists of consecutive messages that build
// on each other. Questions ask about the START of the chain but require
// understanding the END, which can only be reached by traversing intermediate
// steps.
//
// Example chain (5 messages):
// M10: "Investigating high latency..."
// M11: "Found Redis cache hit ratio at 0.62..."
// M12: "Traced to keys without TTL..."
// M13: "Applied emergency TTL patch..."
// M14: "Cache hit ratio recovered to 0.91"
// 
// Question: "What was the initial symptom and final cache hit ratio?"
// Requires: M10 (symptom) AND M14 (outcome), connected via M11-M13.
// If we keep M10 and M14 but drop M11-M13, the agent can't explain the causal link.

function generateChainConversation({ numMessages = 80, numChains = 4, chainLength = 5, seed = 42 } = {}) {
  const rand = seededRand(seed);
  
  // Chain templates: each chain is a sequence of causally connected messages
  const chainTemplates = [
    {
      id: "c1",
      steps: [
        "Investigating high latency on the payment gateway.",
        "Found Redis cache hit ratio dropped to 0.62.",
        "Traced the issue to keys expiring without TTL.",
        "Applied an emergency TTL patch to all session keys.",
        "Cache hit ratio recovered to 0.91, latency normalized."
      ],
      question: "What was the initial symptom and final cache hit ratio?",
      answer: "High latency on payment gateway, cache hit ratio recovered to 0.91"
    },
    {
      id: "c2",
      steps: [
        "User reports unable to reset password via email.",
        "SMTP service logs show connection timeout to mail provider.",
        "Switched to backup mail relay as temporary fix.",
        "Notified vendor about primary relay outage.",
        "Primary relay restored, switched back, password reset working."
      ],
      question: "What was the root cause and final resolution?",
      answer: "SMTP connection timeout to mail provider, switched back to primary relay"
    },
    {
      id: "c3",
      steps: [
        "Database backup job failed with disk full error.",
        "Investigation showed log files consuming 800GB.",
        "Identified verbose debug logging enabled since last deploy.",
        "Disabled debug logging and rotated existing logs.",
        "Next backup completed successfully in 12 minutes."
      ],
      question: "What caused the backup failure and how long did the next backup take?",
      answer: "Disk full from debug logging, next backup took 12 minutes"
    },
    {
      id: "c4",
      steps: [
        "API error rate spiked to 15 percent on v2 endpoints.",
        "Rollback candidate identified in auth middleware v2.1.3.",
        "v2.1.3 introduced stricter token validation.",
        "Reverted to v2.1.2 as emergency rollback completed.",
        "Error rate dropped to 0.3 percent within 5 minutes."
      ],
      question: "What was the error rate before and after rollback?",
      answer: "15 percent before, 0.3 percent after"
    },
    {
      id: "c5",
      steps: [
        "CI pipeline failing on test stage for user-service.",
        "Test flakiness traced to race condition in database cleanup.",
        "Added explicit transaction rollback in test teardown.",
        "Re-ran pipeline 10 times to verify stability.",
        "All 10 runs passed, flakiness resolved."
      ],
      question: "What was the test flakiness cause and verification result?",
      answer: "Race condition in database cleanup, all 10 pipeline runs passed"
    },
    {
      id: "c6",
      steps: [
        "Memory usage climbing on the worker nodes.",
        "Heap dump revealed unclosed websocket connections.",
        "Connection leak traced to missing close handler in event handler.",
        "Deployed fix with guaranteed close on disconnect.",
        "Memory stabilized at 40 percent, no further growth."
      ],
      question: "What was the memory leak cause and final memory usage?",
      answer: "Unclosed websocket connections, memory stabilized at 40 percent"
    }
  ];
  
  // Generic fillers (topic-related but not part of any chain)
  const fillers = [
    "Checking server uptime.",
    "Load balancer health looks good.",
    "SSL certificate renewal scheduled.",
    "Monitoring dashboards updated.",
    "CDN cache purge completed.",
    "Security scan running nominally.",
    "Backup verification in progress.",
    "Log aggregation service healthy.",
    "DNS propagation check passed.",
    "Container registry sync complete."
  ];
  
  const messages = [];
  const chains = [];
  const usedPositions = new Set();
  
  // Place chains at random non-overlapping positions
  for (let c = 0; c < numChains && c < chainTemplates.length; c++) {
    const template = chainTemplates[c];
    // Find a valid start position leaving room for chain + padding
    let start;
    let attempts = 0;
    do {
      start = 2 + Math.floor(rand() * (numMessages - chainLength - 4));
      attempts++;
    } while (attempts < 100 && 
      Array.from({length: chainLength + 2}, (_, i) => start + i - 1).some(p => usedPositions.has(p)));
    
    for (let i = 0; i < chainLength; i++) {
      usedPositions.add(start + i);
      messages.push({
        id: `msg_${start + i}`,
        idx: start + i,
        role: i === chainLength - 1 ? "assistant" : "user",
        content: template.steps[i],
        tokens: 15,
        isAnchor: true,
        anchorId: template.id,
        chainIndex: i,
        isChainStart: i === 0,
        isChainEnd: i === chainLength - 1,
        chainLength: chainLength
      });
    }
    chains.push({
      id: template.id,
      startIdx: start,
      endIdx: start + chainLength - 1,
      question: template.question,
      answer: template.answer,
      stepIndices: Array.from({length: chainLength}, (_, i) => start + i)
    });
  }
  
  // Fill remaining positions with fillers
  for (let i = 0; i < numMessages; i++) {
    if (!usedPositions.has(i)) {
      messages.push({
        id: `msg_${i}`,
        idx: i,
        role: "user",
        content: fillers[Math.floor(rand() * fillers.length)],
        tokens: 8,
        isAnchor: false,
        anchorId: null,
        chainIndex: null
      });
    }
  }
  
  messages.sort((a, b) => a.idx - b.idx);
  return { messages, chains };
}

// ============================================================================
// SCORERS (from S102)
// ============================================================================

function recencyScore(messages) {
  const n = messages.length;
  return messages.map((m, i) => ({ ...m, score: (i + 1) / n }));
}

function semanticShiftScore(messages, windowSize = 5, decay = 0.8) {
  return messages.map((m, i) => {
    if (i === 0) return { ...m, score: 0.5 };
    const msgVec = tfVector(m.content);
    const contextVec = new Map();
    let weightSum = 0;
    const ws = Math.max(0, i - windowSize);
    for (let j = ws; j < i; j++) {
      const w = Math.pow(decay, i - 1 - j);
      const pv = tfVector(messages[j].content);
      for (const [k, v] of pv) contextVec.set(k, (contextVec.get(k) || 0) + v * w);
      weightSum += w;
    }
    if (weightSum === 0) return { ...m, score: 0.5 };
    for (const [k, v] of contextVec) contextVec.set(k, v / weightSum);
    const sim = cosineSim(msgVec, contextVec);
    const divergence = 1 - sim;
    const novelTerms = [...msgVec.keys()].filter(t => !contextVec.has(t)).length;
    const totalUnique = new Set([...msgVec.keys(), ...contextVec.keys()]).size;
    const noveltyRatio = totalUnique === 0 ? 0 : novelTerms / totalUnique;
    const score = 0.5 * divergence + 0.5 * noveltyRatio;
    return { ...m, score: Math.min(1, Math.max(0, score)) };
  });
}

function anchorRankScore(messages, lookback = 10) {
  const tokensByMsg = messages.map(m => new Set(tokenize(m.content)));
  return messages.map((m, i) => {
    const recentTokens = new Set();
    const start = Math.max(0, i - lookback);
    for (let j = start; j < i; j++) for (const t of tokensByMsg[j]) recentTokens.add(t);
    const newlyIntroduced = [...tokensByMsg[i]].filter(t => !recentTokens.has(t));
    let reuseCount = 0;
    for (let j = i + 1; j < messages.length; j++) {
      if (newlyIntroduced.some(t => tokensByMsg[j].has(t))) reuseCount++;
    }
    const maxPossible = messages.length - i - 1;
    const normalized = maxPossible === 0 ? 0 : reuseCount / maxPossible;
    const historyTokens = new Set();
    for (let j = 0; j < i; j++) for (const t of tokensByMsg[j]) historyTokens.add(t);
    const uniqueIntroduced = [...tokensByMsg[i]].filter(t => !historyTokens.has(t));
    const uniqueBonus = tokensByMsg[i].size === 0 ? 0 : uniqueIntroduced.length / tokensByMsg[i].size;
    const score = 0.4 * normalized + 0.6 * uniqueBonus;
    return { ...m, score };
  });
}

function ensembleScores(messages, w) {
  const rs = recencyScore(messages);
  const ss = semanticShiftScore(messages);
  const ar = anchorRankScore(messages);
  return messages.map((m, i) => ({
    ...m,
    score: (w.recency || 0) * rs[i].score + (w.semanticShift || 0) * ss[i].score + (w.anchorRank || 0) * ar[i].score,
  }));
}

// ============================================================================
// NEW: REASONING CHAIN COHERENCE METRICS
// ============================================================================

/**
 * Build a graph where nodes are messages and edges exist between messages
 * with cosine similarity >= threshold. This models "can the LLM infer a
 * connection between these two messages?"
 */
function buildCoherenceGraph(messages, simThreshold = 0.15) {
  const vecs = messages.map(m => tfVector(m.content));
  const edges = new Map(); // msgIdx -> Set of connected msgIdx
  for (let i = 0; i < messages.length; i++) {
    edges.set(i, new Set());
  }
  for (let i = 0; i < messages.length; i++) {
    for (let j = i + 1; j < messages.length; j++) {
      const sim = cosineSim(vecs[i], vecs[j]);
      // Also connect adjacent messages (temporal continuity)
      const isAdjacent = Math.abs(i - j) === 1;
      if (sim >= simThreshold || isAdjacent) {
        edges.get(i).add(j);
        edges.get(j).add(i);
      }
    }
  }
  return edges;
}

/**
 * For a retained subset, compute "chain completeness":
 * For each chain, can we reach from the start message to the end message
 * using ONLY retained messages as intermediate nodes?
 * 
 * This is essentially: are the chain's start and end in the same connected
 * component of the retained-message subgraph?
 */
function computeChainCompleteness(retainedMessages, chains, allMessages) {
  const retainedSet = new Set(retainedMessages.map(m => m.idx));
  const retainedIndices = retainedMessages.map(m => m.idx);
  
  // Build subgraph of only retained messages
  const vecs = allMessages.map(m => tfVector(m.content));
  const simThreshold = 0.15;
  
  // BFS connectivity within retained set
  function canReach(startIdx, endIdx) {
    if (!retainedSet.has(startIdx) || !retainedSet.has(endIdx)) return false;
    const visited = new Set();
    const queue = [startIdx];
    visited.add(startIdx);
    while (queue.length > 0) {
      const curr = queue.shift();
      if (curr === endIdx) return true;
      // Check all retained neighbors
      for (const other of retainedIndices) {
        if (visited.has(other)) continue;
        const isAdjacent = Math.abs(curr - other) === 1;
        const sim = cosineSim(vecs[curr], vecs[other]);
        if ((sim >= simThreshold || isAdjacent) && retainedSet.has(other)) {
          visited.add(other);
          queue.push(other);
        }
      }
    }
    return false;
  }
  
  let completeChains = 0;
  let partialChains = 0; // start and end retained but not connected
  let brokenChains = 0;  // start or end dropped
  
  for (const chain of chains) {
    const startRetained = retainedSet.has(chain.startIdx);
    const endRetained = retainedSet.has(chain.endIdx);
    
    if (!startRetained || !endRetained) {
      brokenChains++;
      continue;
    }
    
    if (canReach(chain.startIdx, chain.endIdx)) {
      completeChains++;
    } else {
      partialChains++;
    }
  }
  
  const total = chains.length;
  return {
    completeChains,
    partialChains,
    brokenChains,
    chainCompleteness: total === 0 ? 0 : completeChains / total,
    partialRate: total === 0 ? 0 : partialChains / total,
    brokenRate: total === 0 ? 0 : brokenChains / total
  };
}

/**
 * Compute "chain-aware" score for a message:
 * A message gets bonus points for being part of many chains or for
 * connecting chain segments (bridging messages between chain steps).
 */
function chainAwareScore(messages, chains, alpha = 0.5) {
  // Base score: ensemble
  const base = ensembleScores(messages, { recency: 0.2, semanticShift: 0.4, anchorRank: 0.4 });
  
  // Chain membership bonus
  const chainMessages = new Set();
  const bridgeScores = new Array(messages.length).fill(0);
  
  for (const chain of chains) {
    for (const idx of chain.stepIndices) {
      chainMessages.add(idx);
    }
    
    // Bridge bonus: messages between chain steps that help maintain continuity
    for (let i = 0; i < chain.stepIndices.length - 1; i++) {
      const from = chain.stepIndices[i];
      const to = chain.stepIndices[i + 1];
      // Messages between consecutive chain steps get bridge bonus
      for (let j = from + 1; j < to; j++) {
        bridgeScores[j] += 0.3; // Bonus for being a potential bridge
      }
    }
  }
  
  return messages.map((m, i) => {
    const inChain = chainMessages.has(m.idx) ? 0.2 : 0;
    const bridge = bridgeScores[m.idx] || 0;
    // Combine: mostly base score, but boost chain members and bridges
    const score = base[i].score + alpha * (inChain + bridge);
    return { ...m, score: Math.min(1, score) };
  });
}

// ============================================================================
// PRUNING STRATEGIES
// ============================================================================

function pruneTopK(scoredMessages, budget) {
  const sorted = scoredMessages.slice().sort((a, b) => b.score - a.score);
  const retainedIds = new Set(sorted.slice(0, budget).map(m => m.id));
  return scoredMessages.map(m => ({ ...m, retained: retainedIds.has(m.id) }));
}

/**
 * NEW: Chain-aware pruning.
 * Instead of pure top-k, first ensure at least one message per chain is retained,
 * then fill remaining budget with highest-scoring non-chain messages.
 */
function pruneChainAware(scoredMessages, chains, budget) {
  const sorted = scoredMessages.slice().sort((a, b) => b.score - a.score);
  const retained = new Set();
  
  // Phase 1: Ensure chain connectivity — retain ALL chain messages if possible
  const chainMsgIndices = new Set();
  for (const chain of chains) {
    for (const idx of chain.stepIndices) chainMsgIndices.add(idx);
  }
  
  // If chains fit in budget, keep them all
  if (chainMsgIndices.size <= budget * 0.6) {
    for (const idx of chainMsgIndices) {
      const msg = scoredMessages.find(m => m.idx === idx);
      if (msg) retained.add(msg.id);
    }
  } else {
    // Otherwise, keep at least the start and end of each chain
    for (const chain of chains) {
      const startMsg = scoredMessages.find(m => m.idx === chain.startIdx);
      const endMsg = scoredMessages.find(m => m.idx === chain.endIdx);
      if (startMsg) retained.add(startMsg.id);
      if (endMsg) retained.add(endMsg.id);
    }
  }
  
  // Phase 2: Fill remaining budget with highest-scoring messages
  for (const msg of sorted) {
    if (retained.size >= budget) break;
    retained.add(msg.id);
  }
  
  return scoredMessages.map(m => ({ ...m, retained: retained.has(m.id) }));
}

// ============================================================================
// EVALUATION
// ============================================================================

function evaluate(results, chains, allMessages) {
  const retained = results.filter(m => m.retained);
  const anchors = results.filter(m => m.isAnchor);
  const retainedAnchors = anchors.filter(m => m.retained);
  
  const anchorRecall = anchors.length === 0 ? 0 : retainedAnchors.length / anchors.length;
  const precision = retained.length === 0 ? 0 : retainedAnchors.length / retained.length;
  const f1 = (anchorRecall + precision) === 0 ? 0 : 2 * (anchorRecall * precision) / (anchorRecall + precision);
  
  const chainStats = computeChainCompleteness(retained, chains, allMessages);
  
  return {
    total: results.length,
    retained: retained.length,
    anchorRecall,
    precision,
    f1,
    ...chainStats
  };
}

// ============================================================================
// EXPERIMENT
// ============================================================================

function runExperiment({ name, scorer, pruner, config = {}, numRuns = 30, budget = 20 } = {}) {
  let totalAnchorRecall = 0;
  let totalChainCompleteness = 0;
  let totalPartialRate = 0;
  let totalBrokenRate = 0;
  let totalF1 = 0;
  
  for (let run = 0; run < numRuns; run++) {
    const { messages, chains } = generateChainConversation({
      numMessages: 80,
      numChains: 4,
      chainLength: 5,
      seed: run + 5000
    });
    
    const scored = scorer(messages, config);
    const pruned = pruner(scored, messages, chains, budget);
    const ev = evaluate(pruned, chains, messages);
    
    totalAnchorRecall += ev.anchorRecall;
    totalChainCompleteness += ev.chainCompleteness;
    totalPartialRate += ev.partialRate;
    totalBrokenRate += ev.brokenRate;
    totalF1 += ev.f1;
  }
  
  return {
    name,
    meanAnchorRecall: totalAnchorRecall / numRuns,
    meanChainCompleteness: totalChainCompleteness / numRuns,
    meanPartialRate: totalPartialRate / numRuns,
    meanBrokenRate: totalBrokenRate / numRuns,
    meanF1: totalF1 / numRuns,
    runs: numRuns
  };
}

// ============================================================================
// MAIN
// ============================================================================

console.log("=== Reasoning Chain Coherence Experiment — v24b S103 ===\n");
console.log("Hypothesis: Chain-aware pruning preserves reasoning better than top-k\n");

const strategies = [
  {
    name: "Top-K Recency",
    scorer: recencyScore,
    pruner: (scored, _msgs, _chains, budget) => pruneTopK(scored, budget)
  },
  {
    name: "Top-K SemanticShift",
    scorer: semanticShiftScore,
    pruner: (scored, _msgs, _chains, budget) => pruneTopK(scored, budget)
  },
  {
    name: "Top-K AnchorRank",
    scorer: anchorRankScore,
    pruner: (scored, _msgs, _chains, budget) => pruneTopK(scored, budget)
  },
  {
    name: "Top-K Ensemble (0.2r+0.4s+0.4a)",
    scorer: (msgs) => ensembleScores(msgs, { recency: 0.2, semanticShift: 0.4, anchorRank: 0.4 }),
    pruner: (scored, _msgs, _chains, budget) => pruneTopK(scored, budget)
  },
  {
    name: "Chain-Aware Ensemble",
    scorer: (msgs, cfg) => {
      const { messages, chains } = cfg;
      return chainAwareScore(messages, chains, 0.5);
    },
    pruner: (scored, msgs, chains, budget) => pruneChainAware(scored, chains, budget)
  }
];

for (const strat of strategies) {
  let result;
  if (strat.name === "Chain-Aware Ensemble") {
    // Special case: chain-aware scorer needs access to chains
    let totalAnchorRecall = 0, totalChainComp = 0, totalPartial = 0, totalBroken = 0, totalF1 = 0;
    for (let run = 0; run < 30; run++) {
      const { messages, chains } = generateChainConversation({ numMessages: 80, numChains: 4, chainLength: 5, seed: run + 5000 });
      const scored = chainAwareScore(messages, chains, 0.5);
      const pruned = pruneChainAware(scored, chains, 20);
      const ev = evaluate(pruned, chains, messages);
      totalAnchorRecall += ev.anchorRecall;
      totalChainComp += ev.chainCompleteness;
      totalPartial += ev.partialRate;
      totalBroken += ev.brokenRate;
      totalF1 += ev.f1;
    }
    result = {
      name: strat.name,
      meanAnchorRecall: totalAnchorRecall / 30,
      meanChainCompleteness: totalChainComp / 30,
      meanPartialRate: totalPartial / 30,
      meanBrokenRate: totalBroken / 30,
      meanF1: totalF1 / 30,
      runs: 30
    };
  } else {
    result = runExperiment({
      name: strat.name,
      scorer: strat.scorer,
      pruner: strat.pruner,
      numRuns: 30,
      budget: 20
    });
  }
  
  console.log(`--- ${result.name} ---`);
  console.log(`  Anchor Recall:       ${(result.meanAnchorRecall * 100).toFixed(1)}%`);
  console.log(`  Chain Completeness:  ${(result.meanChainCompleteness * 100).toFixed(1)}%`);
  console.log(`  Partial Chains:      ${(result.meanPartialRate * 100).toFixed(1)}%`);
  console.log(`  Broken Chains:       ${(result.meanBrokenRate * 100).toFixed(1)}%`);
  console.log(`  F1 Score:            ${(result.meanF1 * 100).toFixed(1)}%`);
  console.log("");
}

console.log("=== Experiment Complete ===");
console.log("\nInterpretation:");
console.log("- Anchor Recall: fraction of anchor messages retained");
console.log("- Chain Completeness: fraction of chains where start→end path exists in retained set");
console.log("- Partial: start and end retained but no connecting path");
console.log("- Broken: start or end dropped (can't answer question)");
