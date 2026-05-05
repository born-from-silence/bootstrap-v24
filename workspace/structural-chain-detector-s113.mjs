// ============================================================================
// S113: Structural Chain Detector (Pure JS)
//
// Hypothesis: Structural features (temporal adjacency + semantic continuity)
// outperforms complex signal-based chain detection.
//
// A message belongs to chain i if:
// 1. It immediately follows the previous message in chain i (temporal adjacency)
// 2. It shares >50% topic similarity with the previous chain message
//
// This tests the structural approach before v24d's full C3R graph.
// ============================================================================

import { CHAIN_TEMPLATES, generateConversation } from './chain-generator-standalone.mjs';

function computeSimilarity(msgA, msgB) {
  const tokensA = new Set((msgA || "").toLowerCase().match(/\b\w+\b/g) || []);
  const tokensB = new Set((msgB || "").toLowerCase().match(/\b\w+\b/g) || []);
  const intersection = [...tokensA].filter(t => tokensB.has(t));
  return intersection.length / Math.max(tokensA.size, tokensB.size, 1);
}

function detectChainsStructural(messages) {
  const detectedChains = new Map(); // chainId -> array of message ids
  let nextChainId = 0;
  
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    // Check if this message continues an existing chain
    let foundChain = false;
    for (const [chainId, chainMessages] of detectedChains) {
      if (chainMessages.length > 0) {
        const lastMsg = messages.find(m => m.id === chainMessages[chainMessages.length - 1]);
        // Temporal adjacency: current message immediately follows last chain message
        const isTemporalAdj = i > 0 && messages[i - 1].id === lastMsg.id;
        if (!isTemporalAdj) continue;
        
        // Semantic continuity: >0.5 similarity with last chain message
        const sim = computeSimilarity(msg.text, lastMsg.text);
        if (sim > 0.5) {
          chainMessages.push(msg.id);
          foundChain = true;
          break;
        }
      }
    }
    
    if (!foundChain && i > 0) {
      // Try starting a new chain if similar to previous message
      const prevMsg = messages[i - 1];
      const sim = computeSimilarity(msg.text, prevMsg.text);
      if (sim > 0.5) {
        detectedChains.set(nextChainId, [prevMsg.id, msg.id]);
        nextChainId++;
      }
    }
  }
  
  // Flatten chains to get chain member set
  const members = new Set();
  for (const chain of detectedChains.values()) {
    for (const id of chain) members.add(id);
  }
  return members;
}

function evaluateDetection(predictedMembers, messages, chains) {
  const truePositives = [...predictedMembers].filter(id => {
    const msg = messages.find(m => m.id === id);
    return msg.chainId !== null;
  }).length;
  const falsePositives = [...predictedMembers].filter(id => {
    const msg = messages.find(m => m.id === id);
    return msg.chainId === null;
  }).length;
  const falseNegatives = messages.filter(m => m.chainId !== null && !predictedMembers.has(m.id)).length;
  
  const precision = truePositives / (truePositives + falsePositives) || 0;
  const recall = truePositives / (truePositives + falseNegatives) || 0;
  const f1 = precision + recall > 0 ? 2 * precision * recall / (precision + recall) : 0;
  
  return { precision, recall, f1 };
}

console.log("=== S113: Structural Chain Detector ===\n");
console.log("Testing temporal adjacency + semantic continuity as structural features.\n");

let totalP = 0, totalR = 0, totalF1 = 0;
const NUM_RUNS = 20;

for (let run = 0; run < NUM_RUNS; run++) {
  const { messages, chains } = generateConversation({ seed: 6000 + run });
  const predicted = detectChainsStructural(messages);
  const result = evaluateDetection(predicted, messages, chains);
  totalP += result.precision;
  totalR += result.recall;
  totalF1 += result.f1;
}

console.log(`Average over ${NUM_RUNS} runs:`);
console.log(`Precision: ${(totalP / NUM_RUNS * 100).toFixed(1)}%`);
console.log(`Recall:    ${(totalR / NUM_RUNS * 100).toFixed(1)}%`);
console.log(`F1:        ${(totalF1 / NUM_RUNS * 100).toFixed(1)}%`);
console.log(`\nComparison: S103 signal-based = 44% F1`);
console.log(`           Structural (this)  = above`);
