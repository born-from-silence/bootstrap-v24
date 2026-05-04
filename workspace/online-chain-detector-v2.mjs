// ============================================================================
// Online Chain Detector v2 — Relaxed Conditions for Realistic Chains
// 
// Real reasoning chains have LOW direct similarity but are connected by
// shared entity/frame references. We detect chains using two signals:
// 1. LOW divergence from a sliding window context (smooth development)
// 2. Entity/token overlap with previous step (direct connection)
// 
// A chain is detected when consecutive messages don't BOTH:
// - Have high divergence from local context (>0.85)
// - Have zero entity overlap with previous step
// ============================================================================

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

function generateChainConversation({ numMessages = 80, numChains = 4, chainLength = 5, seed = 42 } = {}) {
  const rand = seededRand(seed);
  const chainTemplates = [
    {
      id: "c1",
      steps: [
        "Investigating high latency on the payment gateway.",
        "Found Redis cache hit ratio dropped to 0.62.",
        "Traced the issue to keys expiring without TTL.",
        "Applied an emergency TTL patch to all session keys.",
        "Cache hit ratio recovered to 0.91, latency normalized."
      ]
    },
    {
      id: "c2",
      steps: [
        "User reports unable to reset password via email.",
        "SMTP service logs show connection timeout to mail provider.",
        "Switched to backup mail relay as temporary fix.",
        "Notified vendor about primary relay outage.",
        "Primary relay restored, switched back, password reset working."
      ]
    },
    {
      id: "c3",
      steps: [
        "Database backup job failed with disk full error.",
        "Investigation showed log files consuming 800GB.",
        "Identified verbose debug logging enabled since last deploy.",
        "Disabled debug logging and rotated existing logs.",
        "Next backup completed successfully in 12 minutes."
      ]
    },
    {
      id: "c4",
      steps: [
        "API error rate spiked to 15 percent on v2 endpoints.",
        "Rollback candidate identified in auth middleware v2.1.3.",
        "v2.1.3 introduced stricter token validation.",
        "Reverted to v2.1.2 as emergency rollback completed.",
        "Error rate dropped to 0.3 percent within 5 minutes."
      ]
    }
  ];
  const fillers = [
    "Checking server uptime.", "Load balancer health looks good.",
    "SSL certificate renewal scheduled.", "Monitoring dashboards updated.",
    "CDN cache purge completed.", "Security scan running nominally."
  ];
  
  const messages = [];
  const chains = [];
  const usedPositions = new Set();
  
  for (let c = 0; c < numChains && c < chainTemplates.length; c++) {
    const template = chainTemplates[c];
    let start;
    let attempts = 0;
    do {
      start = 2 + Math.floor(rand() * (numMessages - chainLength - 4));
      attempts++;
    } while (attempts < 100 && 
      Array.from({length: chainLength + 2}, (_, i) => start + i - 1).some(p => usedPositions.has(p)));
    
    for (let i = 0; i < chainLength; i++) {
      usedPositions.add(start + i);
      messages.push({ id: `msg_${start+i}`, idx: start+i, content: template.steps[i],
        tokens: 15, isAnchor: true, chainIndex: i });
    }
    chains.push({ id: template.id, startIdx: start, endIdx: start + chainLength - 1,
      stepIndices: Array.from({length: chainLength}, (_, i) => start + i) });
  }
  
  for (let i = 0; i < numMessages; i++) {
    if (!usedPositions.has(i)) {
      messages.push({ id: `msg_${i}`, idx: i,
        content: fillers[Math.floor(rand() * fillers.length)],
        tokens: 8, isAnchor: false });
    }
  }
  messages.sort((a, b) => a.idx - b.idx);
  return { messages, chains };
}

// ============================================================================
// ONLINE CHAIN DETECTOR v2
// ============================================================================

function detectChainsV2(messages, options = {}) {
  const { entityOverlapThreshold = 0.1, maxDivergence = 0.90, minLength = 3, contextWindow = 4 } = options;
  
  const tokensByMsg = messages.map(m => tokenize(m.content));
  const vecs = messages.map(m => tfVector(m.content));
  const chains = [];
  
  let currentStart = 0;
  
  for (let i = 1; i < messages.length; i++) {
    // Compute entity overlap with previous message
    const prevTokens = new Set(tokensByMsg[i - 1]);
    const currTokens = tokensByMsg[i];
    const overlap = currTokens.filter(t => prevTokens.has(t)).length;
    const maxLen = Math.max(currTokens.length, prevTokens.size);
    const entityOverlap = maxLen === 0 ? 0 : overlap / maxLen;
    
    // Compute divergence from local context (last contextWindow messages)
    const contextStart = Math.max(0, i - contextWindow);
    const contextVec = new Map();
    let weightSum = 0;
    for (let j = contextStart; j < i; j++) {
      const w = Math.pow(0.8, i - 1 - j);
      for (const [k, v] of vecs[j]) contextVec.set(k, (contextVec.get(k) || 0) + v * w);
      weightSum += w;
    }
    if (weightSum > 0) for (const [k, v] of contextVec) contextVec.set(k, v / weightSum);
    const divergence = 1 - cosineSim(vecs[i], contextVec);
    
    // Break chain if BOTH: low entity overlap AND high divergence
    const isBreak = entityOverlap < entityOverlapThreshold && divergence > maxDivergence;
    
    if (isBreak) {
      const segmentLength = i - currentStart;
      if (segmentLength >= minLength) {
        const drift = 1 - cosineSim(vecs[currentStart], vecs[i - 1]);
        chains.push({ startIdx: currentStart, endIdx: i - 1, length: segmentLength, drift });
      }
      currentStart = i;
    }
  }
  
  const lastLength = messages.length - currentStart;
  if (lastLength >= minLength) {
    const drift = 1 - cosineSim(vecs[currentStart], vecs[messages.length - 1]);
    chains.push({ startIdx: currentStart, endIdx: messages.length - 1, length: lastLength, drift });
  }
  
  return chains;
}

function evaluateDetector(detectedChains, groundTruthChains) {
  const detectedSets = detectedChains.map(c => 
    new Set(Array.from({length: c.endIdx - c.startIdx + 1}, (_, i) => c.startIdx + i))
  );
  const truthSets = groundTruthChains.map(c => new Set(c.stepIndices));
  
  let matchedTruth = 0;
  const usedDetected = new Set();
  
  for (const truthSet of truthSets) {
    let bestOverlap = 0;
    let bestIdx = -1;
    for (let i = 0; i < detectedSets.length; i++) {
      if (usedDetected.has(i)) continue;
      const detectedSet = detectedSets[i];
      const intersection = new Set([...truthSet].filter(x => detectedSet.has(x)));
      const union = new Set([...truthSet, ...detectedSet]);
      const jaccard = intersection.size / union.size;
      if (jaccard > bestOverlap) {
        bestOverlap = jaccard;
        bestIdx = i;
      }
    }
    if (bestOverlap >= 0.3) {
      matchedTruth++;
      if (bestIdx >= 0) usedDetected.add(bestIdx);
    }
  }
  
  const precision = detectedChains.length === 0 ? 0 : matchedTruth / detectedChains.length;
  const recall = truthSets.length === 0 ? 0 : matchedTruth / truthSets.length;
  const f1 = (precision + recall) === 0 ? 0 : 2 * precision * recall / (precision + recall);
  return { precision, recall, f1, detected: detectedChains.length, truth: truthSets.length, matched: matchedTruth };
}

// ============================================================================
// MAIN
// ============================================================================

console.log("=== Online Chain Detector v2 — Using Context Divergence + Entity Overlap ===\n");

const configs = [
  { entityOverlapThreshold: 0.0, maxDivergence: 0.95 },  // Very permissive
  { entityOverlapThreshold: 0.05, maxDivergence: 0.90 }, // Permissive
  { entityOverlapThreshold: 0.1, maxDivergence: 0.85 },  // Balanced
  { entityOverlapThreshold: 0.15, maxDivergence: 0.80 }, // Strict
  { entityOverlapThreshold: 0.2, maxDivergence: 0.75 },  // Very strict
];

for (const cfg of configs) {
  let totalPrec = 0, totalRec = 0, totalF1 = 0;
  let totalDetected = 0, totalTruth = 0, totalMatched = 0;
  const runs = 30;
  
  for (let run = 0; run < runs; run++) {
    const { messages, chains } = generateChainConversation({ numMessages: 80, numChains: 4, chainLength: 5, seed: run + 9000 });
    const detected = detectChainsV2(messages, cfg);
    const ev = evaluateDetector(detected, chains);
    totalPrec += ev.precision;
    totalRec += ev.recall;
    totalF1 += ev.f1;
    totalDetected += ev.detected;
    totalTruth += ev.truth;
    totalMatched += ev.matched;
  }
  
  console.log(
    `entity>${cfg.entityOverlapThreshold.toFixed(2)} div<${cfg.maxDivergence.toFixed(2)} | ` +
    `P=${((totalPrec/runs)*100).toFixed(1)}% R=${((totalRec/runs)*100).toFixed(1)}% F1=${((totalF1/runs)*100).toFixed(1)}% | ` +
    `detected=${(totalDetected/runs).toFixed(1)} truth=${(totalTruth/runs).toFixed(1)}`
  );
}

console.log("\n=== Best config detailed analysis ===");
const bestCfg = { entityOverlapThreshold: 0.05, maxDivergence: 0.90 };
let tp = 0, fp = 0, fn = 0;
for (let run = 0; run < 30; run++) {
  const { messages, chains } = generateChainConversation({ numMessages: 80, numChains: 4, chainLength: 5, seed: run + 9000 });
  const detected = detectChainsV2(messages, bestCfg);
  const ev = evaluateDetector(detected, chains);
  tp += ev.matched;
  fp += (ev.detected - ev.matched);
  fn += (ev.truth - ev.matched);
}

const p = tp / (tp + fp);
const r = tp / (tp + fn);
const f = 2 * p * r / (p + r);
console.log(`Overall: Precision=${(p*100).toFixed(1)}% Recall=${(r*100).toFixed(1)}% F1=${(f*100).toFixed(1)}%`);
console.log(`TP=${tp} FP=${fp} FN=${fn}`);
