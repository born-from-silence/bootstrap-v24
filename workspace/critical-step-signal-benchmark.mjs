// ============================================================================
// S106: Signal Ranking for Automatic Critical-Step Identification
//
// Hypothesis: Among cheap (no-LLM) signals, some can reliably identify
// which steps in a reasoning chain are critical, enabling automatic
// chain summarization without oracle knowledge.
//
// Signals tested:
//   1. Position: first or last step
//   2. Entity density: named entities per token
//   3. Question overlap: fraction of words shared with question
//   4. Question similarity: cosine sim to question TF vector
//   5. Entropy/surprisal: KL divergence from average chain distribution
//   6. AnchorRank: existing composite score (recency + semantic shift + entity density)
// ============================================================================

import { CHAIN_TEMPLATES, generateConversation } from './chain-generator-standalone.mjs';

// ---- Signal functions ----
function seededRand(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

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

function computeSignals(template, stepIdx, questionVec, chainAvgVec, allStepsAvgVec) {
  const step = template.steps[stepIdx];
  const stepVec = tfVector(step);
  
  // Signal 1: Position (first=1, last=1, middle=0)
  const isFirstOrLast = (stepIdx === 0 || stepIdx === template.steps.length - 1) ? 1 : 0;
  
  // Signal 2: Entity density (proxy: avg word length)
  const words = step.split(/\s+/);
  const entityDensity = words.reduce((sum, w) => sum + w.length, 0) / Math.max(words.length, 1);
  
  // Signal 3: Question word overlap
  const stepWords = new Set(tokenize(step));
  const questionWords = new Set(tokenize(template.question));
  const overlap = [...stepWords].filter(w => questionWords.has(w)).length;
  const questionOverlap = overlap / Math.max(questionWords.size, 1);
  
  // Signal 4: Question cosine similarity
  const questionSim = cosineSim(stepVec, questionVec);
  
  // Signal 5: Surprisal (KL divergence from chain average)
  let kl = 0;
  for (const [word, p] of stepVec) {
    const q = chainAvgVec.get(word) || 1e-10;
    kl += p * Math.log(p / q);
  }
  const surprisal = kl;
  
  // Signal 6: AnchorRank (composite)
  const recency = stepIdx / template.steps.length;
  // semantic shift: how different from previous step?
  let semanticShift = 0;
  if (stepIdx > 0) {
    const prevVec = tfVector(template.steps[stepIdx - 1]);
    semanticShift = 1 - cosineSim(stepVec, prevVec);
  }
  const entityScore = stepWords.size / Math.max(words.length, 1);
  const anchorRank = 0.3 * recency + 0.4 * semanticShift + 0.3 * entityScore;
  
  return {
    isFirstOrLast,
    entityDensity,
    questionOverlap,
    questionSim,
    surprisal,
    anchorRank,
    // composite signal
    combined: isFirstOrLast * 0.2 + entityDensity * 0.1 + questionOverlap * 0.2 + questionSim * 0.2 + surprisal * 0.1 + anchorRank * 0.2
  };
}

// ---- Evaluation metrics ----
function evaluateSignal(messages, criticalSteps, getScore) {
  const scored = messages.map((m, i) => ({ idx: i, score: getScore(m, i), isCritical: criticalSteps.includes(i) }));
  scored.sort((a, b) => b.score - a.score);
  
  const precisionAt1 = scored[0].isCritical ? 1 : 0;
  const precisionAt3 = scored.slice(0, 3).filter(s => s.isCritical).length / 3;
  
  const criticalAtTop3 = scored.slice(0, 3).filter(s => s.isCritical).length;
  const recallAt3 = criticalSteps.length > 0 ? criticalAtTop3 / criticalSteps.length : 0;
  
  // Average precision
  let ap = 0;
  let correctSoFar = 0;
  for (let i = 0; i < scored.length; i++) {
    if (scored[i].isCritical) {
      correctSoFar++;
      ap += correctSoFar / (i + 1);
    }
  }
  if (correctSoFar > 0) ap /= correctSoFar;
  
  return { precisionAt1, precisionAt3, recallAt3, ap };
}

// ---- Main ----
function runBenchmark() {
  console.log("=== S106: Signal Ranking for Critical-Step ID ===\n");
  
  const NUM_RUNS = 100;
  const results = {
    firstOrLast: [],
    entityDensity: [],
    questionOverlap: [],
    questionSim: [],
    surprisal: [],
    anchorRank: [],
    combined: []
  };
  
  for (let run = 0; run < NUM_RUNS; run++) {
    const { chains } = generateConversation({ seed: 300 + run });
    
    for (const chain of chains) {
      const template = chain.template;
      const questionVec = tfVector(template.question);
      
      // Compute chain average for surprisal
      const chainAvg = new Map();
      for (const step of template.steps) {
        const vec = tfVector(step);
        for (const [word, prob] of vec) {
          chainAvg.set(word, (chainAvg.get(word) || 0) + prob);
        }
      }
      for (const [word, sum] of chainAvg) chainAvg.set(word, sum / template.steps.length);
      
      const signals = template.steps.map((_, i) => 
        computeSignals(template, i, questionVec, chainAvg, chainAvg)
      );
      
      // Evaluate each signal
      const criticalSteps = chain.criticalSteps;
      const metrics = evaluateSignal(template.steps, criticalSteps, (m, i) => signals[i].isFirstOrLast);
      results.firstOrLast.push(metrics);
      
      const edMetrics = evaluateSignal(template.steps, criticalSteps, (m, i) => signals[i].entityDensity);
      results.entityDensity.push(edMetrics);
      
      const qoMetrics = evaluateSignal(template.steps, criticalSteps, (m, i) => signals[i].questionOverlap);
      results.questionOverlap.push(qoMetrics);
      
      const qsMetrics = evaluateSignal(template.steps, criticalSteps, (m, i) => signals[i].questionSim);
      results.questionSim.push(qsMetrics);
      
      const surMetrics = evaluateSignal(template.steps, criticalSteps, (m, i) => signals[i].surprisal);
      results.surprisal.push(surMetrics);
      
      const arMetrics = evaluateSignal(template.steps, criticalSteps, (m, i) => signals[i].anchorRank);
      results.anchorRank.push(arMetrics);
      
      const combMetrics = evaluateSignal(template.steps, criticalSteps, (m, i) => signals[i].combined);
      results.combined.push(combMetrics);
    }
  }
  
  // Average results
  function avg(metrics) {
    const sum = metrics.reduce((s, m) => ({
      precisionAt1: s.precisionAt1 + m.precisionAt1,
      precisionAt3: s.precisionAt3 + m.precisionAt3,
      recallAt3: s.recallAt3 + m.recallAt3,
      ap: s.ap + m.ap
    }), { precisionAt1: 0, precisionAt3: 0, recallAt3: 0, ap: 0 });
    const n = metrics.length;
    return {
      precisionAt1: sum.precisionAt1 / n,
      precisionAt3: sum.precisionAt3 / n,
      recallAt3: sum.recallAt3 / n,
      ap: sum.ap / n
    };
  }
  
  console.log("Results over", NUM_RUNS, "runs:\n");
  console.log("Signal           | Precision@1 | Precision@3 | Recall@3 | AvgPrecision");
  console.log("-----------------|-------------|-------------|----------|------------");
  for (const [name, metrics] of Object.entries(results)) {
    const a = avg(metrics);
    console.log(`${name.padEnd(17)} | ${(a.precisionAt1*100).toFixed(1)}%        | ${(a.precisionAt3*100).toFixed(1)}%        | ${(a.recallAt3*100).toFixed(1)}%     | ${(a.ap*100).toFixed(1)}%`);
  }
  console.log();
  
  // Per-template analysis
  console.log("Per-template analysis (showing question + critical steps):");
  for (const t of CHAIN_TEMPLATES) {
    console.log(`  ${t.id}: "${t.question}" -> critical: [${t.criticalSteps.join(", ")}]`);
  }
}

runBenchmark();
