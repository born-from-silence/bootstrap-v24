// ============================================================================
// S107: LLM Summarization for Chain Compression
//
// Hypothesis: LLM-generated summaries of reasoning chains preserve more
// answer-critical information than naive first+last, even outperforming
// critical-oracle summaries (which require knowing critical steps in advance).
//
// Three conditions:
//   1. NAIVE: First + last steps
//   2. CRITICAL-ORACLE: First + critical + last steps
//   3. LLM: Ask LLM to summarize the full chain
//
// If LLM matches or exceeds critical-oracle, it validates the approach for
// real-world use where critical steps are not known.
// ============================================================================

import { CHAIN_TEMPLATES, generateConversation } from './chain-generator-standalone.mjs';

const API_URL = "http://agents-gateway:4000/v1/chat/completions";
const API_KEY = "sk-agent-internal-use-only";

async function summarizeWithLLM(chainSteps, question) {
  const prompt = `Summarize the following debugging conversation in 1-2 sentences. Focus on the initial problem, key findings, and final resolution.

Chain messages:
${chainSteps.map((s, i) => `${i}. ${s}`).join('\n')}

Summary:`;

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: "kimi-k2.5",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
        max_tokens: 150
      })
    });
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || "[no response]";
  } catch (e) {
    return `[error: ${e.message}]`;
  }
}

function measureKeywordRecall(text, answerKeywords) {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const kw of answerKeywords) {
    if (lower.includes(kw.toLowerCase())) hits++;
  }
  return { hits, total: answerKeywords.length, recall: answerKeywords.length > 0 ? hits / answerKeywords.length : 0 };
}

function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}

function buildNaiveSummary(template) {
  return template.steps[0] + " " + template.steps[template.steps.length - 1];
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

async function runTrial(seed) {
  const { chains } = generateConversation({ seed });
  const results = {
    naive: { kw: 0, tokens: 0 },
    critical: { kw: 0, tokens: 0 },
    llm: { kw: 0, tokens: 0 }
  };
  
  for (const chain of chains) {
    const template = chain.template;
    
    // NAIVE
    const naiveText = buildNaiveSummary(template);
    results.naive.kw += measureKeywordRecall(naiveText, chain.answerKeywords).recall;
    results.naive.tokens += estimateTokens(naiveText);
    
    // CRITICAL-ORACLE
    const critText = buildCriticalOracle(template, chain.criticalSteps);
    results.critical.kw += measureKeywordRecall(critText, chain.answerKeywords).recall;
    results.critical.tokens += estimateTokens(critText);
    
    // LLM
    const llmText = await summarizeWithLLM(template.steps, template.question);
    results.llm.kw += measureKeywordRecall(llmText, chain.answerKeywords).recall;
    results.llm.tokens += estimateTokens(llmText);
  }
  
  const n = chains.length;
  return {
    naive: { kw: results.naive.kw / n, tokens: results.naive.tokens / n },
    critical: { kw: results.critical.kw / n, tokens: results.critical.tokens / n },
    llm: { kw: results.llm.kw / n, tokens: results.llm.tokens / n }
  };
}

async function runBenchmark() {
  console.log("=== S107: LLM Summarization Benchmark ===\n");
  console.log("Testing whether LLM can generate summaries that match critical-oracle.\n");
  console.log("NOTE: This uses the LLM API. Each chain = 1 API call. 4 chains/run.\n");
  
  const NUM_RUNS = 5; // Keep small due to API cost
  const results = { naive: { kw: 0, tokens: 0 }, critical: { kw: 0, tokens: 0 }, llm: { kw: 0, tokens: 0 } };
  
  for (let run = 0; run < NUM_RUNS; run++) {
    console.log(`Run ${run + 1}/${NUM_RUNS}...`);
    const trial = await runTrial(400 + run);
    for (const cond of ['naive', 'critical', 'llm']) {
      results[cond].kw += trial[cond].kw;
      results[cond].tokens += trial[cond].tokens;
    }
  }
  
  for (const cond of ['naive', 'critical', 'llm']) {
    results[cond].kw /= NUM_RUNS;
    results[cond].tokens /= NUM_RUNS;
  }
  
  console.log(`\nResults over ${NUM_RUNS} runs:\n`);
  console.log("Condition       | KeywordRecall | AvgTokens");
  console.log("----------------|---------------|----------");
  console.log(`NAIVE           | ${(results.naive.kw * 100).toFixed(1)}%        | ${results.naive.tokens.toFixed(1)}`);
  console.log(`CRITICAL-ORACLE | ${(results.critical.kw * 100).toFixed(1)}%        | ${results.critical.tokens.toFixed(1)}`);
  console.log(`LLM             | ${(results.llm.kw * 100).toFixed(1)}%        | ${results.llm.tokens.toFixed(1)}`);
  console.log();
  
  const kwLossVsCrit = results.critical.kw - results.llm.kw;
  console.log(`LLM Keyword Recall vs Critical-Oracle: ${(results.llm.kw * 100).toFixed(1)}% vs ${(results.critical.kw * 100).toFixed(1)}%`);
  console.log(`LLM saves ${((results.critical.tokens - results.llm.tokens) / results.critical.tokens * 100).toFixed(1)}% tokens vs Critical-Oracle`);
  console.log(`LLM saves ${((results.naive.tokens - results.llm.tokens) / results.naive.tokens * 100).toFixed(1)}% tokens vs Naive`);
  
  if (kwLossVsCrit > 0.05) {
    console.log("\nFINDING: LLM summary underperforms critical-oracle.");
    console.log("This suggests LLM alone cannot reliably identify critical steps.");
  } else {
    console.log("\nFINDING: LLM summary matches or exceeds critical-oracle.");
    console.log("This suggests LLM summarization is viable for real-world chains.");
  }
}

runBenchmark();
