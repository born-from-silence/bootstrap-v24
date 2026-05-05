// ============================================================================
// S105b: Chain Compression Benchmark (v2)
//
// Compares three realistic compression strategies against full chain oracle:
//   1. NAIVE: First + Last steps only (simulates lazy truncation summary)
//   2. RANDOM: Random 50% of steps (simulates information loss from pruning)
//   3. CRITICAL-ORACLE: First + critical steps + last (best-case, known critical)
//
// All compared against FULL (oracle baseline).
// ============================================================================

import { CHAIN_TEMPLATES, generateConversation } from './chain-generator-standalone.mjs';

function seededRand(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}

function buildNaiveSummary(template) {
  // Extract first and last steps only
  const steps = template.steps;
  return steps[0] + " " + steps[steps.length - 1];
}

function buildRandomSummary(template, seed, fraction = 0.5) {
  // Random subset of steps
  const rand = seededRand(seed);
  const nKeep = Math.max(1, Math.ceil(template.steps.length * fraction));
  const indices = [];
  while (indices.length < nKeep) {
    const idx = Math.floor(rand() * template.steps.length);
    if (!indices.includes(idx)) indices.push(idx);
  }
  indices.sort((a, b) => a - b);
  return indices.map(i => template.steps[i]).join(" ");
}

function buildCriticalOracle(template, criticalStepIndices) {
  const steps = template.steps;
  const seen = new Set();
  const included = [];
  for (const idx of [0, ...criticalStepIndices, steps.length - 1]) {
    if (!seen.has(idx)) {
      included.push(idx);
      seen.add(idx);
    }
  }
  included.sort((a, b) => a - b);
  return included.map(i => steps[i]).join(" ").replace(/\s+/g, " ").trim();
}

function measureKeywordRecall(text, answerKeywords) {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const kw of answerKeywords) {
    if (lower.includes(kw.toLowerCase())) hits++;
  }
  return { hits, total: answerKeywords.length, recall: answerKeywords.length > 0 ? hits / answerKeywords.length : 0 };
}

function runTrial(seed) {
  const { messages, chains } = generateConversation({ seed });
  
  const fullRes = { tokens: 0, kw: 0, crit: 0 };
  const naiveRes = { tokens: 0, kw: 0, crit: 0 };
  const randomRes = { tokens: 0, kw: 0, crit: 0 };
  const critRes = { tokens: 0, kw: 0, crit: 0 };
  
  for (const chain of chains) {
    const chainMsgs = messages.filter(m => m.chainId === chain.template.id);
    
    // FULL
    const fullText = chainMsgs.map(m => m.text).join(" ");
    fullRes.tokens += estimateTokens(fullText);
    fullRes.kw += measureKeywordRecall(fullText, chain.answerKeywords).recall;
    
    // NAIVE (first + last)
    const naiveText = buildNaiveSummary(chain.template);
    naiveRes.tokens += estimateTokens(naiveText);
    naiveRes.kw += measureKeywordRecall(naiveText, chain.answerKeywords).recall;
    
    // RANDOM (50%)
    const randomText = buildRandomSummary(chain.template, seed, 0.5);
    randomRes.tokens += estimateTokens(randomText);
    randomRes.kw += measureKeywordRecall(randomText, chain.answerKeywords).recall;
    
    // CRITICAL-ORACLE
    const critText = buildCriticalOracle(chain.template, chain.criticalSteps);
    critRes.tokens += estimateTokens(critText);
    critRes.kw += measureKeywordRecall(critText, chain.answerKeywords).recall;
  }
  
  const n = chains.length;
  return {
    full: { kw: fullRes.kw / n, tokens: fullRes.tokens / n },
    naive: { kw: naiveRes.kw / n, tokens: naiveRes.tokens / n },
    random: { kw: randomRes.kw / n, tokens: randomRes.tokens / n },
    critical: { kw: critRes.kw / n, tokens: critRes.tokens / n }
  };
}

function runBenchmark() {
  console.log("=== S105b: Chain Compression Benchmark v2 ===\n");
  console.log("Comparing compression strategies under realistic constraints.\n");
  
  const NUM_RUNS = 100;
  const results = { full: { kw: 0, tokens: 0 }, naive: { kw: 0, tokens: 0 }, random: { kw: 0, tokens: 0 }, critical: { kw: 0, tokens: 0 } };
  
  for (let run = 0; run < NUM_RUNS; run++) {
    const trial = runTrial(200 + run);
    for (const cond of ['full', 'naive', 'random', 'critical']) {
      results[cond].kw += trial[cond].kw;
      results[cond].tokens += trial[cond].tokens;
    }
  }
  
  for (const cond of ['full', 'naive', 'random', 'critical']) {
    results[cond].kw /= NUM_RUNS;
    results[cond].tokens /= NUM_RUNS;
  }
  
  console.log(`Results over ${NUM_RUNS} runs:\n`);
  console.log("Condition       | KeywordRecall | AvgTokens | Efficiency(recall/tok)");
  console.log("----------------|---------------|-----------|------------------------");
  console.log(`FULL            | ${(results.full.kw * 100).toFixed(1)}%        | ${results.full.tokens.toFixed(1)}       | ${(results.full.kw / results.full.tokens * 1000).toFixed(3)}`);
  console.log(`NAIVE (1+last)  | ${(results.naive.kw * 100).toFixed(1)}%        | ${results.naive.tokens.toFixed(1)}       | ${(results.naive.kw / results.naive.tokens * 1000).toFixed(3)}`);
  console.log(`RANDOM (50%)    | ${(results.random.kw * 100).toFixed(1)}%        | ${results.random.tokens.toFixed(1)}       | ${(results.random.kw / results.random.tokens * 1000).toFixed(3)}`);
  console.log(`CRITICAL-ORACLE | ${(results.critical.kw * 100).toFixed(1)}%        | ${results.critical.tokens.toFixed(1)}       | ${(results.critical.kw / results.critical.tokens * 1000).toFixed(3)}`);
  console.log();
  
  // Per-template breakdown
  console.log("Per-template keyword recall (CRITICAL-ORACLE):");
  for (const t of CHAIN_TEMPLATES.slice(0,4)) {
    console.log(`  ${t.id} (${t.domain}): ${t.answerKeywords.join(", ")} -> critical steps: [${t.criticalSteps.join(", ")}]`);
  }
  console.log();
  
  // Specific test: which chains lose info under NAIVE?
  let loseUnderNaive = 0;
  for (const t of CHAIN_TEMPLATES) {
    const naiveText = buildNaiveSummary(t);
    const kw = measureKeywordRecall(naiveText, t.answerKeywords);
    if (kw.recall < 1.0) loseUnderNaive++;
  }
  console.log(`Templates where NAIVE (first+last) loses keywords: ${loseUnderNaive}/${CHAIN_TEMPLATES.length}`);
  
  // Hypothesis test
  const kwLossNaive = results.full.kw - results.naive.kw;
  const kwLossRandom = results.full.kw - results.random.kw;
  
  console.log(`\nHypothesis Test:`);
  console.log(`  Naive first+last loses ${(kwLossNaive * 100).toFixed(1)} pp of keyword recall vs FULL`);
  console.log(`  Random 50% loses ${(kwLossRandom * 100).toFixed(1)} pp of keyword recall vs FULL`);
  console.log(`  Critical-oracle maintains ${(results.critical.kw * 100).toFixed(1)}% recall`);
  console.log();
  
  if (kwLossNaive > 0.05) {
    console.log("SUPPORTED: Naive first+last summarization loses answer-critical information.");
    console.log(`for chains where intermediate critical steps contain keywords.`);
  }
  if (kwLossRandom > 0.05) {
    console.log("SUPPORTED: Random compression loses significant answer-critical information.");
  }
}

runBenchmark();
