// ============================================================================
// S112: LLM-Based Chain Detector
//
// Hypothesis: LLMs can detect logical/causal dependencies between messages,
// enabling online chain detection with far higher accuracy than signal-based
// methods. This directly addresses the hard question: the signal is
// "membership in a detected reasoning chain."
//
// Method:
// 1. For each new message, ask LLM if it logically follows from recent
// 2. If yes, add dependency edge
// 3. Chains = longest paths in dependency graph
// 4. Test F1 vs S103 signal-based detector
// ============================================================================

import { CHAIN_TEMPLATES, generateConversation } from './chain-generator-standalone.mjs';

const API_URL = "http://agents-gateway:4000/v1/chat/completions";
const API_KEY = "sk-agent-internal-use-only";

async function areDependent(msgA, msgB) {
  const prompt = `The first message is: "${msgA}"

The second message is: "${msgB}" 

Does the second message logically follow from or relate to the first? Answer only "yes" or "no".`;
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
        temperature: 0.0,
        max_tokens: 5
      })
    });
    const data = await res.json();
    const answer = data.choices?.[0]?.message?.content?.trim().toLowerCase() || "";
    return answer.includes("yes");
  } catch (e) {
    return false;
  }
}

async function detectChainLLM(messages) {
  const edges = [];
  const chainIds = new Map();
  let nextChainId = 0;

  // For each message, check dependency with recent messages
  for (let i = 0; i < messages.length; i++) {
    for (let j = Math.max(0, i - 4); j < i; j++) {
      const isDependent = await areDependent(messages[j].text, messages[i].text);
      if (isDependent) {
        edges.push({ from: messages[j].id, to: messages[i].id });
        // Assign chain ID
        if (!chainIds.has(messages[j].id)) {
          chainIds.set(messages[j].id, nextChainId++);
        }
        chainIds.set(messages[i].id, chainIds.get(messages[j].id));
      }
    }
  }

  return edges;
}

function evaluateChainDetection(edges, messages, chains) {
  const predictedPairs = new Set();
  for (const { from, to } of edges) {
    predictedPairs.add(`${from}-${to}`);
  }

  const groundTruthPairs = new Set();
  for (const chain of chains) {
    for (let i = 0; i < chain.anchorIds.length - 1; i++) {
      groundTruthPairs.add(`${chain.anchorIds[i]}-${chain.anchorIds[i+1]}`);
    }
  }

  const truePositives = [...predictedPairs].filter(p => groundTruthPairs.has(p)).length;
  const falsePositives = [...predictedPairs].filter(p => !groundTruthPairs.has(p)).length;
  const falseNegatives = [...groundTruthPairs].filter(p => !predictedPairs.has(p)).length;

  const precision = truePositives / (truePositives + falsePositives) || 0;
  const recall = truePositives / (truePositives + falseNegatives) || 0;
  const f1 = precision + recall > 0 ? 2 * precision * recall / (precision + recall) : 0;

  return { precision, recall, f1 };
}

async function runTest(seed) {
  const { messages, chains } = generateConversation({ seed });
  const edges = await detectChainLLM(messages);
  return evaluateChainDetection(edges, messages, chains);
}

console.log("=== S112: LLM-Based Chain Detector ===\n");
console.log("Testing whether LLM can detect logical dependencies between messages.");
console.log("This will take a while due to API calls...\n");

async function main() {
  const NUM_RUNS = 3; // Keep small due to API cost
  let totalPrecision = 0, totalRecall = 0, totalF1 = 0;

  for (let i = 0; i < NUM_RUNS; i++) {
    console.log(`Run ${i + 1}/${NUM_RUNS}...`);
    const result = await runTest(4000 + i);
    totalPrecision += result.precision;
    totalRecall += result.recall;
    totalF1 += result.f1;
    console.log(`  Precision: ${(result.precision * 100).toFixed(1)}%, Recall: ${(result.recall * 100).toFixed(1)}%, F1: ${(result.f1 * 100).toFixed(1)}%`);
  }

  console.log(`\nAverage over ${NUM_RUNS} runs:`);
  console.log(`Precision: ${(totalPrecision / NUM_RUNS * 100).toFixed(1)}%`);
  console.log(`Recall:    ${(totalRecall / NUM_RUNS * 100).toFixed(1)}%`);
  console.log(`F1:        ${(totalF1 / NUM_RUNS * 100).toFixed(1)}%`);
  console.log(`\nComparison: S103 signal-based = 30% precision, 75% recall, ~44% F1`);
}

main();