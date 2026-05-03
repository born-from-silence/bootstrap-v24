// ============================================================================
// AnchorRank Prototype v2 — Fixed Budget + Shared-Tokens
// v24b S102 | Fixed methodology bug: proportional budget → fixed budget
// ============================================================================

// --- UTILITIES ---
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
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

// --- DATA: NATURALISTIC CONVERSATIONS ---
// Anchors are embedded in flowing technical discourse, not isolated facts.
// Fillers SHARE TOPIC TOKENS with anchors to make shift detection harder.
function generateNaturalisticConversation({ numMessages = 50, numAnchors = 5, seed = 42, randomPlacement = false } = {}) {
  const rand = seededRand(seed);
  const messages = [];
  
  const anchorTopics = [
    { id: "a1", text: "Investigating the crash now, it looks like the memory leak in authService caused the outage at 3pm." },
    { id: "a2", text: "The database migration v2.4.1 went through fine, just noting it added the index on user_sessions.timestamp which should help." },
    { id: "a3", text: "After Friday's incident we lowered the API rate limit to 100 req/min, seems stable for now." },
    { id: "a4", text: "Noticed Redis cache hit ratio dropped to 0.62, apparently some keys expired without TTL again." },
    { id: "a5", text: "Updated Docker container restart policy to unless-stopped in the production cluster, should prevent stuck containers." },
    { id: "a6", text: "Kubernetes pod autoscaler threshold adjusted to 75 percent CPU utilization after the load spike last night." },
    { id: "a7", text: "Elasticsearch shard rebalancing is paused during the backup window, will resume automatically." },
    { id: "a8", text: "GraphQL query complexity limit is now enforced for public endpoints to prevent expensive queries." },
  ];

  // Topic-related fillers that SHARE tokens with anchors (harder to distinguish)
  const relatedFillers = [
    "Let me check the auth service logs.",
    "The database looks healthy from here.",
    "API response times are within normal range.",
    "Redis ping is successful, latency low.",
    "Docker containers are running normally.",
    "Kubernetes nodes all report ready.",
    "Elasticsearch cluster status is green.",
    "GraphQL playground is accessible.",
    "Server uptime looks good.",
    "Checking migration status.",
    "Rate limits seem reasonable.",
    "Cache eviction policy reviewed.",
    "Restart cycle completed.",
    "Autoscaler metrics updated.",
    "Shard allocation looks balanced.",
    "Query patterns are typical today.",
  ];

  const step = Math.floor(numMessages / (numAnchors + 1));
  let anchorPositions = [];
  if (randomPlacement) {
    // Random unique positions, clustered toward middle (realistic)
    while (anchorPositions.length < numAnchors) {
      const pos = 5 + Math.floor(rand() * (numMessages - 10));
      if (!anchorPositions.includes(pos)) anchorPositions.push(pos);
    }
    anchorPositions.sort((a, b) => a - b);
  } else {
    for (let i = 1; i <= numAnchors; i++) anchorPositions.push(i * step);
  }

  let anchorIdx = 0;
  for (let i = 0; i < numMessages; i++) {
    const isAnchor = anchorPositions.includes(i);
    let msg;
    if (isAnchor && anchorIdx < anchorTopics.length) {
      const t = anchorTopics[anchorIdx];
      msg = { id: `msg_${i}`, idx: i, role: "assistant", content: t.text, tokens: 20, isAnchor: true, anchorId: t.id, answer: t.text };
      anchorIdx++;
    } else {
      const f = relatedFillers[Math.floor(rand() * relatedFillers.length)];
      msg = { id: `msg_${i}`, idx: i, role: "user", content: f, tokens: 8, isAnchor: false, anchorId: null };
    }
    messages.push(msg);
  }
  return messages;
}

// --- DETECTORS ---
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

// NEW: AnchorRank — dependency / future-reuse score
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

// Temporal Coherence Chain detector (v24d proposal)
function coherenceChainScore(messages, simThreshold = 0.3) {
  // Compute pairwise cosine similarities between all messages
  const vecs = messages.map(m => tfVector(m.content));
  const sims = [];
  for (let i = 0; i < messages.length; i++) {
    const row = [];
    for (let j = 0; j < messages.length; j++) row.push(cosineSim(vecs[i], vecs[j]));
    sims.push(row);
  }
  
  // Find coherence chains using eigenvector centrality of local windows
  return messages.map((m, i) => {
    const windowSize = 8;
    const ws = Math.max(0, i - windowSize);
    const we = Math.min(messages.length, i + windowSize + 1);
    
    // Average similarity to messages in local window
    let avgSim = 0, count = 0;
    for (let j = ws; j < we; j++) { if (i !== j) { avgSim += sims[i][j]; count++; } }
    avgSim = count === 0 ? 0 : avgSim / count;
    
    // Cumulative drift: how much does message i differ from messages far back?
    let farDivergence = 0, farCount = 0;
    for (let j = 0; j < Math.max(0, i - windowSize * 2); j++) {
      farDivergence += (1 - sims[i][j]);
      farCount++;
    }
    farDivergence = farCount === 0 ? 0 : farDivergence / farCount;
    
    // Chain score: high local coherence + non-zero far divergence
    const score = avgSim * farDivergence;
    return { ...m, score };
  });
}

function randomScore(messages, seed = 42) {
  const rand = seededRand(seed);
  return messages.map(m => ({ ...m, score: rand() }));
}

function ensembleScores(messages, w) {
  const rs = recencyScore(messages);
  const ss = semanticShiftScore(messages);
  const ar = anchorRankScore(messages);
  return messages.map((m, i) => ({
    ...m,
    score: (w.recency||0) * rs[i].score + (w.semanticShift||0) * ss[i].score + (w.anchorRank||0) * ar[i].score,
  }));
}

// --- PRUNING (by message count, fixed budget) ---
function prune(scoredMessages, targetCount) {
  const sorted = scoredMessages.slice().sort((a, b) => b.score - a.score);
  const retainedIds = new Set(sorted.slice(0, targetCount).map(m => m.id));
  return scoredMessages.map(m => ({ ...m, retained: retainedIds.has(m.id) }));
}

// --- EVALUATION ---
function evaluate(results) {
  const anchors = results.filter(m => m.isAnchor);
  const retainedAnchors = anchors.filter(m => m.retained);
  const retainedAll = results.filter(m => m.retained);
  const recall = anchors.length === 0 ? 0 : retainedAnchors.length / anchors.length;
  const precision = retainedAll.length === 0 ? 0 : retainedAnchors.length / retainedAll.length;
  const f1 = (recall + precision) === 0 ? 0 : 2 * (recall * precision) / (recall + precision);
  return { total: results.length, retained: retainedAll.length, totalAnchors: anchors.length, retainedAnchors: retainedAnchors.length, recall, precision, f1 };
}

// --- EXPERIMENT ---
function runExperiment({ name, scorer, config = {}, numRuns = 50, fixedBudget = 15, randomPlacement = false } = {}) {
  const difficulties = [
    { label: "Easy (30)", numMessages: 30 },
    { label: "Medium (50)", numMessages: 50 },
    { label: "Hard (100)", numMessages: 100 },
  ];
  
  const report = [];
  for (const diff of difficulties) {
    let totalRecall = 0, totalF1 = 0;
    for (let run = 0; run < numRuns; run++) {
      const messages = generateNaturalisticConversation({ 
        numMessages: diff.numMessages, numAnchors: 5, seed: run + 1000, randomPlacement 
      });
      const budget = fixedBudget; // FIXED context window size
      const scored = scorer(messages, config);
      const pruned = prune(scored, budget);
      const ev = evaluate(pruned);
      totalRecall += ev.recall;
      totalF1 += ev.f1;
    }
    report.push({ difficulty: diff.label, meanRecall: totalRecall / numRuns, meanF1: totalF1 / numRuns, runs: numRuns });
  }
  return { name, report };
}

// --- MAIN ---
console.log("=== AnchorRank Experiment v2 — Fixed Budget, Shared Tokens (v24b S102) ===\n");

const baselines = [
  { name: "Random", scorer: (msgs, cfg) => randomScore(msgs, cfg?.seed || 42) },
  { name: "Recency", scorer: recencyScore },
  { name: "SemanticShift", scorer: semanticShiftScore },
  { name: "AnchorRank", scorer: anchorRankScore },
  { name: "CoherenceChain", scorer: coherenceChainScore },
  { name: "Ensemble (0.2r + 0.4s + 0.4a)", scorer: (msgs) => ensembleScores(msgs, { recency: 0.2, semanticShift: 0.4, anchorRank: 0.4 }) },
];

for (const b of baselines) {
  const result = runExperiment({ name: b.name, scorer: b.scorer, numRuns: 50, fixedBudget: 15 });
  console.log(`--- ${result.name} ---`);
  for (const r of result.report) {
    console.log(`  ${r.difficulty.padEnd(14)} | Recall: ${(r.meanRecall * 100).toFixed(1)}% | F1: ${(r.meanF1 * 100).toFixed(1)}%`);
  }
  console.log("");
}

console.log("=== Experiment Complete ===");
