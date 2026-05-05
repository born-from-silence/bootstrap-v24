// ============================================================================
// S109: LLM Reasoning Sufficiency Test
//
// Hypothesis: The combined pruning approach (75% keyword recall, 4.5% chain
// completeness) provides enough context for LLMs to answer questions
// correctly.
//
// Method:
// 1. Generate a chain
// 2. Apply combined pruning at budget=10
// 3. Feed remaining messages to LLM
// 4. Ask the chain's question
// 5. Check if answer contains the expected keywords
// ============================================================================

import { CHAIN_TEMPLATES, generateConversation } from './chain-generator-standalone.mjs';

const API_URL = "http://agents-gateway:4000/v1/chat/completions";
const API_KEY = "sk-agent-internal-use-only";

function runCombinedPruning(messages, budget) {
  // Reuse combined logic from S108b (simplified)
  const sorted = [...messages].sort((a, b) => a.id - b.id);
  let memory = [];
  for (const msg of sorted) {
    memory.push(msg);
    if (memory.length > budget) {
      const nonChain = memory.filter(m => m.chainId === null);
      if (nonChain.length > 0) {
        nonChain.sort((a, b) => a.id - b.id);
        const toRemove = nonChain[0];
        memory = memory.filter(m => m.id !== toRemove.id);
      } else {
        memory.sort((a, b) => a.id - b.id);
        memory.shift();
      }
    }
  }
  return memory;
}

function measureKeywordRecall(text, answerKeywords) {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const kw of answerKeywords) {
    if (lower.includes(kw.toLowerCase())) hits++;
  }
  return { hits, total: answerKeywords.length, recall: answerKeywords.length > 0 ? hits / answerKeywords.length : 0 };
}

async function askLLM(contextMessages, question) {
  const context = contextMessages.map(m => ` - ${m.text}`).join("\n");
  const prompt = `Based on the following conversation excerpt, answer the question.

Context:
${context}

Question: ${question}

Answer (short and specific):`;

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: "kimi-k2.5",
        messages: [{ role: "user", "content": prompt }],
        temperature: 0.1,
        max_tokens: 100
      })
    });
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || "[no response]";
  } catch (e) {
    return `[error: ${e.message}]`;
  }
}

async function runTest(seed) {
  const { messages, chains } = generateConversation({ seed });
  const budget = 10;

  const combinedMemory = runCombinedPruning(messages, budget);
  const chainAwareMemory = messages.filter(m => m.chainId !== null).slice(0, budget); // simplistic chain-aware

  let combinedResults = { kw: 0, total: 0 }, chainAwareResults = { kw: 0, total: 0 };

  for (const chain of chains) {
    const question = chain.question;

    // Combined approach
    const answerCombined = await askLLM(combinedMemory, question);
    const kwCombined = measureKeywordRecall(answerCombined, chain.answerKeywords);
    combinedResults.kw += kwCombined.recall;
    combinedResults.total++;

    // Chain-aware approach
    const answerChainAware = await askLLM(chainAwareMemory, question);
    const kwChainAware = measureKeywordRecall(answerChainAware, chain.answerKeywords);
    chainAwareResults.kw += kwChainAware.recall;
    chainAwareResults.total++;
  }

  return {
    combined: { avgKw: combinedResults.kw / combinedResults.total },
    chainAware: { avgKw: chainAwareResults.kw / chainAwareResults.total }
  };
}

(async () => {
  console.log("=== S109: LLM Reasoning Sufficiency Test ===\n");
  console.log("Testing whether combined pruning (budget=10) provides enough context for LLM to answer.\n");
  console.log("Running 3 test cases...\n");

  const results = { combined: 0, chainAware: 0 };
  for (let i = 0; i < 3; i++) {
    const result = await runTest(900 + i);
    results.combined += result.combined.avgKw;
    results.chainAware += result.chainAware.avgKw;
  }

  console.log(`Averagekeyword recall (3 runs):`);
  console.log(`Combined (budget=10): ${(results.combined / 3 * 100).toFixed(1)}%`);
  console.log(`Chain-Aware (budget=10): ${(results.chainAware / 3 * 100).toFixed(1)}%`);
})();
