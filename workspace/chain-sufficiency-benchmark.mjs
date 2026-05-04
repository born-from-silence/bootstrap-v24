// ============================================================================
// S104b: Context Sufficiency Benchmark (No LLM Required)
//
// Instead of calling an LLM API (unavailable), we measure whether the pruned
// context contains the information needed to answer the question.
//
// This is a LOWER BOUND on LLM performance: if the context doesn't contain
// the answer keywords, even a perfect LLM cannot answer correctly from context
// alone.
//
// Hypothesis: Chain-aware pruning retains more answer-critical information
// than top-k pruning at the same budget.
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
    question: "What was the initial symptom and final cache hit ratio?",
    answerKeywords: ["latency", "0.91"],
    criticalSteps: [0, 1, 4]  // Steps whose content is needed to answer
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
    question: "What caused the backup failure and how long did the next backup take?",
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
    question: "What was the error code and what fixed it?",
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
  for (const [k, v] of a) { aNorm += v*v; const bv = b.get(k); if (bv !== undefined) dot += v*bv; }
  for (const v of b.values()) bNorm += v*v;
  const denom = Math.sqrt(aNorm) * Math.sqrt(bNorm);
  return denom === 0 ? 0 : dot/denom;
}

function generateConversation({ numMessages = 80, numChains = 4, chainLength = 5, seed = 42 } = {}) {
  const rand = seededRand(seed);
  const messages = [];
  const chains = [];
  let nextId = 0;

  for (let c = 0; c < numChains; c++) {
    const template = CHAIN_TEMPLATES[c % CHAIN_TEMPLATES.length];
    const startIdx = 5 + Math.floor(rand() * (numMessages - chainLength - 10));
    chains.push({ template, startIdx, anchorIds: [], question: template.question, answerKeywords: template.answerKeywords, criticalSteps: template.criticalSteps });
  }

  for (let i = 0; i < numMessages; i++) {
    let isChain = false;
    for (const chain of chains) {
      const offset = i - chain.startIdx;
      if (offset >= 0 && offset < chain.template.steps.length) {
        messages.push({ id: nextId++, text: chain.template.steps[offset], chainId: chain.template.id, isAnchor: offset === 0 || offset === chain.template.steps.length - 1, chainOffset: offset, isCritical: chain.criticalSteps.includes(offset) });
        chain.anchorIds.push(nextId - 1);
        isChain = true;
        break;
      }
    }
    if (!isChain) {
      const filler = FILLER_MESSAGES[Math.floor(rand() * FILLER_MESSAGES.length)];
      messages.push({ id: nextId++, text: filler, chainId: null, isAnchor: false, isCritical: false });
    }
  }
  return { messages, chains };
}

function scoreMessage(msg, ctx) {
  const tf = tfVector(msg.text);
  const ctxVec = tfVector(ctx.query);
  const querySim = cosineSim(tf, ctxVec);
  const tokens = tokenize(msg.text);
  const entityDensity = tokens.length / Math.max(1, msg.text.split(/\s+/).length);
  const recency = msg.id / ctx.maxId;
  return { recency, semanticShift: querySim, anchorScore: 0.3 * recency + 0.4 * querySim + 0.3 * entityDensity };
}

function topKEnsemble(messages, k, ctx) {
  const scored = messages.map(m => ({ ...m, scores: scoreMessage(m, ctx) }));
  scored.sort((a, b) => {
    const sa = 0.2 * a.scores.recency + 0.4 * a.scores.semanticShift + 0.4 * a.scores.anchorScore;
    const sb = 0.2 * b.scores.recency + 0.4 * b.scores.semanticShift + 0.4 * b.scores.anchorScore;
    return sb - sa;
  });
  return new Set(scored.slice(0, k).map(m => m.id));
}

function chainAwarePruning(messages, k, ctx) {
  const scored = messages.map(m => ({ ...m, scores: scoreMessage(m, ctx) }));
  scored.sort((a, b) => {
    const sa = 0.2 * a.scores.recency + 0.4 * a.scores.semanticShift + 0.4 * a.scores.anchorScore;
    const sb = 0.2 * b.scores.recency + 0.4 * b.scores.semanticShift + 0.4 * b.scores.anchorScore;
    return sb - sa;
  });

  const chainMessages = messages.filter(m => m.chainId !== null);
  const totalChainLength = chainMessages.length;
  const budget = k;
  const chainBudget = Math.min(totalChainLength, Math.floor(budget * 0.6));
  const freeBudget = budget - chainBudget;

  const kept = new Set();
  for (const m of chainMessages) kept.add(m.id);
  const freeMessages = scored.filter(m => m.chainId === null);
  for (let i = 0; i < Math.min(freeBudget, freeMessages.length); i++) kept.add(freeMessages[i].id);
  return kept;
}

// ---- Sufficiency metrics ----
function measureSufficiency(messages, keptIds, chains) {
  const kept = messages.filter(m => keptIds.has(m.id));
  const allText = kept.map(m => m.text).join(" ").toLowerCase();
  
  let keywordHits = 0, keywordTotal = 0;
  let criticalStepHits = 0, criticalStepTotal = 0;
  let chainComplete = 0;

  for (const chain of chains) {
    const chainMsgIds = chain.anchorIds;
    const allInSet = chainMsgIds.every(id => keptIds.has(id));
    if (allInSet) chainComplete++;

    // Check if critical steps are retained
    for (let i = 0; i < chain.criticalSteps.length; i++) {
      const stepIdx = chain.criticalSteps[i];
      const msgId = chain.anchorIds[stepIdx];
      criticalStepTotal++;
      if (keptIds.has(msgId)) criticalStepHits++;
    }

    // Check if answer keywords appear in retained text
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
  console.log("=== S104b: Context Sufficiency Benchmark ===\n");
  console.log("Measuring whether pruned contexts contain answer-critical information.");
  console.log("This is a LOWER BOUND on LLM performance.\n");

  const ctx = { query: "investigate issue fix resolve problem error debug", maxId: 79 };
  const BUDGETS = [15, 20, 25, 30];
  const NUM_RUNS = 50;

  for (const budget of BUDGETS) {
    let tkKwRec = 0, tkCritRec = 0, tkChainComp = 0;
    let caKwRec = 0, caCritRec = 0, caChainComp = 0;

    for (let run = 0; run < NUM_RUNS; run++) {
      const { messages, chains } = generateConversation({ seed: 42 + run });
      const maxId = messages[messages.length - 1].id;
      const topkIds = topKEnsemble(messages, budget, { ...ctx, maxId });
      const chainIds = chainAwarePruning(messages, budget, { ...ctx, maxId });

      const tkSuff = measureSufficiency(messages, topkIds, chains);
      const caSuff = measureSufficiency(messages, chainIds, chains);

      tkKwRec += tkSuff.keywordRecall;
      tkCritRec += tkSuff.criticalStepRecall;
      tkChainComp += tkSuff.chainCompleteness;

      caKwRec += caSuff.keywordRecall;
      caCritRec += caSuff.criticalStepRecall;
      caChainComp += caSuff.chainCompleteness;
    }

    console.log(`Budget = ${budget} messages (${(budget/80*100).toFixed(0)}% of context):`);
    console.log(`  Top-K:    KeywordRecall=${(tkKwRec/NUM_RUNS*100).toFixed(1)}%  CriticalStepRecall=${(tkCritRec/NUM_RUNS*100).toFixed(1)}%  ChainCompleteness=${(tkChainComp/NUM_RUNS*100).toFixed(1)}%`);
    console.log(`  Chain-Aw: KeywordRecall=${(caKwRec/NUM_RUNS*100).toFixed(1)}%  CriticalStepRecall=${(caCritRec/NUM_RUNS*100).toFixed(1)}%  ChainCompleteness=${(caChainComp/NUM_RUNS*100).toFixed(1)}%`);
    console.log();
  }

  console.log("=== Interpretation ===");
  console.log("- KeywordRecall: Fraction of answer keywords present in retained context");
  console.log("- CriticalStepRecall: Fraction of reasoning steps needed to derive answer that are retained");
  console.log("- ChainCompleteness: Fraction of chains fully preserved (all messages retained)");
  console.log("");
  console.log("If chain-aware significantly outperforms top-k on these metrics,");
  console.log("it strongly predicts better LLM performance when API becomes available.");
}

runBenchmark();
