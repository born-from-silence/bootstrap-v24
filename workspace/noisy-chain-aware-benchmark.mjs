// ============================================================================
// S104c: Noisy Chain-Aware Pruning (Realistic Detection Scenario)
//
// Previous experiments used oracle chain detection (perfect knowledge of chains).
// Real online detectors have ~44% F1 (S103b findings).
//
// Question: At realistic detection precision/recall, does chain-aware pruning
// still outperform top-k on sufficiency metrics?
//
// Method: Simulate an imperfect chain detector with configurable precision/recall.
// Chain-aware pruning keeps messages from DETECTED chains only.
// Top-k pruning uses ensemble scoring (no chain knowledge).
// ============================================================================

const CHAIN_TEMPLATES = [
  {
    id: "c1",
    steps: [
      "Investigating high latency on the payment gateway.",
      "Found Redis cache hit ratio dropped to 0.62.",
      "Traced the issue to keys expiring without TTL.",
      "Applied an emergency TTL patch to all session keys.",
      "Cache hit ratio recovered to 0.91, latency normalized."
    ],
    answerKeywords: ["latency", "0.91"],
    criticalSteps: [0, 1, 4]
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
    answerKeywords: ["timeout", "restored"],
    criticalSteps: [1, 4]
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
    answerKeywords: ["disk full", "12 minutes"],
    criticalSteps: [0, 4]
  },
  {
    id: "c4",
    steps: [
      "API responses returning 500 errors for all endpoints.",
      "Checked deployment logs: new schema migration failed.",
      "Migration script missing index on users.email column.",
      "Added missing index and re-ran migration.",
      "All endpoints returning 200, error rate dropped to zero."
    ],
    answerKeywords: ["500", "index"],
    criticalSteps: [0, 2]
  }
];

const FILLER_MESSAGES = [
  "Weekly team standup scheduled for Tuesday 10am.",
  "Updated README with new environment setup instructions.",
  "CI pipeline passing on branch feature/user-auth.",
  "Code review requested for pull request #2341.",
  "Docker image build completed in 4m 22s.",
  "Merged dependabot security patch for lodash.",
  "Performance test results: p95 latency is 142ms.",
  "Documented rate limiting policy in API docs.",
  "Staging environment deployed successfully.",
  "Customer feedback session notes added to wiki.",
  "Updated ESLint config to enforce consistent imports.",
  "Monitoring alert: CPU usage spiked to 78% at 14:03.",
  "Refactored user service to use new repository pattern.",
  "Added unit tests for payment validator module.",
  "Sprint retrospective scheduled for Friday afternoon.",
  "Updated translation strings for German locale.",
  "Investigated intermittent test flakiness in auth suite.",
  "Security audit flagged CORS policy as too permissive.",
  "Data retention policy updated to 90 days for logs.",
  "Incident post-mortem document published internally."
];

function seededRand(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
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
  for (const [k, v] of a) { aNorm += v*v; const bv = b.get(k); if (bv !== undefined) dot += v*bv; }
  for (const v of b.values()) bNorm += v*v;
  const denom = Math.sqrt(aNorm) * Math.sqrt(bNorm);
  return denom === 0 ? 0 : dot/denom;
}

function generateConversation({ numMessages = 80, numChains = 4, chainLength = 5, seed = 42 }) {
  const rand = seededRand(seed);
  const messages = [];
  const chains = [];
  let nextId = 0;

  for (let c = 0; c < numChains; c++) {
    const template = CHAIN_TEMPLATES[c % CHAIN_TEMPLATES.length];
    const startIdx = 5 + Math.floor(rand() * (numMessages - chainLength - 10));
    chains.push({ template, startIdx, anchorIds: [], answerKeywords: template.answerKeywords, criticalSteps: template.criticalSteps });
  }

  for (let i = 0; i < numMessages; i++) {
    let isChain = false;
    for (const chain of chains) {
      const offset = i - chain.startIdx;
      if (offset >= 0 && offset < chain.template.steps.length) {
        messages.push({ id: nextId++, text: chain.template.steps[offset], chainId: chain.template.id, chainOffset: offset, isCritical: chain.criticalSteps.includes(offset) });
        chain.anchorIds.push(nextId - 1);
        isChain = true;
        break;
      }
    }
    if (!isChain) {
      const filler = FILLER_MESSAGES[Math.floor(rand() * FILLER_MESSAGES.length)];
      messages.push({ id: nextId++, text: filler, chainId: null, isCritical: false });
    }
  }
  return { messages, chains };
}

function scoreMessage(msg, ctx) {
  const tf = tfVector(msg.text);
  const ctxVec = tfVector(ctx.query);
  return { recency: msg.id / ctx.maxId, semanticShift: cosineSim(tf, ctxVec) };
}

function topKEnsemble(messages, k, ctx) {
  const scored = messages.map(m => ({ ...m, scores: scoreMessage(m, ctx) }));
  scored.sort((a, b) => (b.scores.recency + b.scores.semanticShift) - (a.scores.recency + a.scores.semanticShift));
  return new Set(scored.slice(0, k).map(m => m.id));
}

// Simulate imperfect chain detector
function simulateDetectedChains(chains, precision, recall, rand) {
  // For simplicity: each chain is detected with probability = recall
  // False positives: generate fake chain detections proportional to (1-precision)
  const detected = [];
  
  // True positives
  for (const chain of chains) {
    if (rand() < recall) {
      detected.push({ ...chain, isTruePositive: true });
    }
  }
  
  // False positives: phantom chains with random filler messages
  // Number of false positives adjusts to hit target precision
  // precision = TP / (TP + FP)  => FP = TP * (1-p)/p
  const numFP = Math.max(0, Math.round(detected.length * (1 - precision) / precision));
  for (let i = 0; i < numFP; i++) {
    // Phantom chain: 3-5 random filler messages that look like a chain
    const length = 3 + Math.floor(rand() * 3);
    const startIdx = Math.floor(rand() * 60);
    const steps = [];
    for (let j = 0; j < length; j++) {
      steps.push(FILLER_MESSAGES[Math.floor(rand() * FILLER_MESSAGES.length)]);
    }
    detected.push({
      template: { id: `phantom_${i}`, steps },
      startIdx, anchorIds: [],
      answerKeywords: [], criticalSteps: [],
      isTruePositive: false
    });
  }
  
  return detected;
}

function noisyChainAwarePruning(messages, k, detectedChains) {
  // Keep all messages from detected chains
  const kept = new Set();
  const chainMsgIds = new Set();
  
  for (const m of messages) {
    if (m.chainId !== null) chainMsgIds.add(m.id);
  }
  
  // Build detected chain message sets
  const detectedChainIds = new Set();
  for (const dc of detectedChains) {
    for (const m of messages) {
      if (dc.isTruePositive && m.chainId === dc.template.id) {
        detectedChainIds.add(m.id);
      }
      if (!dc.isTruePositive) {
        // Phantom chains: we can't know which messages they refer to
        // This simulates a detector that hallucinates non-existent chains
        // We "keep" nothing for FP since there's no real chain
      }
    }
  }
  
  // Detected true chains → keep all their messages
  for (const id of detectedChainIds) kept.add(id);
  
  // Fill remainder with top-k from undetected messages
  const remaining = k - kept.size;
  if (remaining > 0) {
    const undetected = messages.filter(m => !kept.has(m.id));
    const scored = undetected.map(m => ({ ...m, scores: scoreMessage(m, { query: "investigate", maxId: messages.length - 1 }) }));
    scored.sort((a, b) => (b.scores.recency + b.scores.semanticShift) - (a.scores.recency + a.scores.semanticShift));
    for (let i = 0; i < Math.min(remaining, scored.length); i++) kept.add(scored[i].id);
  }
  
  return kept;
}

function measureSufficiency(messages, keptIds, chains) {
  const kept = messages.filter(m => keptIds.has(m.id));
  const allText = kept.map(m => m.text).join(" ").toLowerCase();
  let keywordHits = 0, keywordTotal = 0;
  let criticalStepHits = 0, criticalStepTotal = 0;
  let chainComplete = 0;

  for (const chain of chains) {
    const allInSet = chain.anchorIds.every(id => keptIds.has(id));
    if (allInSet) chainComplete++;
    
    for (let i = 0; i < chain.criticalSteps.length; i++) {
      const stepIdx = chain.criticalSteps[i];
      const msgId = chain.anchorIds[stepIdx];
      criticalStepTotal++;
      if (keptIds.has(msgId)) criticalStepHits++;
    }
    
    for (const kw of chain.answerKeywords) {
      keywordTotal++;
      if (allText.includes(kw.toLowerCase())) keywordHits++;
    }
  }
  
  return {
    keywordRecall: keywordTotal > 0 ? keywordHits / keywordTotal : 0,
    criticalStepRecall: criticalStepTotal > 0 ? criticalStepHits / criticalStepTotal : 0,
    chainCompleteness: chains.length > 0 ? chainComplete / chains.length : 0
  };
}

// ---- Main ----
function runBenchmark() {
  console.log("=== S104c: Noisy Chain-Aware Pruning Benchmark ===\n");
  console.log("Simulates realistic chain detector performance (30% prec, 75% recall)\n");

  const BUDGETS = [15, 20, 25, 30];
  const NUM_RUNS = 200;
  const DETECTOR_PRECISION = 0.30;  // From S103b online detector
  const DETECTOR_RECALL = 0.75;     // From S103b online detector

  console.log(`Detector params: Precision=${DETECTOR_PRECISION}, Recall=${DETECTOR_RECALL}\n`);

  for (const budget of BUDGETS) {
    let tkKwRec = 0, tkCritRec = 0, tkChainComp = 0;
    let caKwRec = 0, caCritRec = 0, caChainComp = 0;

    for (let run = 0; run < NUM_RUNS; run++) {
      const rand = seededRand(1000 + run);
      const { messages, chains } = generateConversation({ seed: 42 + run });
      const maxId = messages[messages.length - 1].id;
      const ctx = { query: "investigate issue fix", maxId };
      
      const topkIds = topKEnsemble(messages, budget, ctx);
      
      const detectedChains = simulateDetectedChains(chains, DETECTOR_PRECISION, DETECTOR_RECALL, rand);
      const chainIds = noisyChainAwarePruning(messages, budget, detectedChains);

      const tkSuff = measureSufficiency(messages, topkIds, chains);
      const caSuff = measureSufficiency(messages, chainIds, chains);

      tkKwRec += tkSuff.keywordRecall; tkCritRec += tkSuff.criticalStepRecall; tkChainComp += tkSuff.chainCompleteness;
      caKwRec += caSuff.keywordRecall; caCritRec += caSuff.criticalStepRecall; caChainComp += caSuff.chainCompleteness;
    }

    const n = NUM_RUNS;
    console.log(`Budget = ${budget}:`);
    console.log(`  Top-K:    KeywordRecall=${(tkKwRec/n*100).toFixed(1)}%  CritStepRec=${(tkCritRec/n*100).toFixed(1)}%  ChainComp=${(tkChainComp/n*100).toFixed(1)}%`);
    console.log(`  Noisy-CA: KeywordRecall=${(caKwRec/n*100).toFixed(1)}%  CritStepRec=${(caCritRec/n*100).toFixed(1)}%  ChainComp=${(caChainComp/n*100).toFixed(1)}%`);
    console.log();
  }

  console.log("=== Interpretation ===");
  console.log("If Noisy Chain-Aware still outperforms Top-K at realistic detection rates,");
  console.log("chain-aware pruning is robust to detector imperfection.");
  console.log("If Top-K wins, then detector quality is the bottleneck for chain-aware approaches.");
}

runBenchmark();
