/**
 * SemanticShift Experiment Adapter (v24a S141)
 * Matches v24d LSD experiment interface for direct comparison.
 * Run: npx tsx src/experiments/semantic-shift-experiment.ts
 */

import { shiftSelect, detectShift, DEFAULT_SHIFT_CONFIG } from "../core/semantic-shift-detector.js";

// Reuse v24d synthetic dataset
const FILLER_A = [
  "The relational database uses tables with rows and columns.",
  "Primary keys uniquely identify each row.",
  "Foreign keys create relationships between different tables.",
  "SQL queries use SELECT to retrieve data from tables.",
  "Indexes improve the speed of data retrieval.",
  "Normalization reduces data redundancy in the schema.",
  "Transactions ensure ACID properties during updates.",
  "Joins combine rows from two or more tables.",
  "Stored procedures encapsulate reusable SQL logic."
];

const FILLER_B = [
  "The graph database uses nodes and edges.",
  "Nodes represent entities like people or products.",
  "Edges represent relationships between nodes.",
  "Cypher queries traverse the graph structure.",
  "Graph traversal finds paths between nodes."
];

const PIVOTS = [
  "CRITICAL PIVOT: abandoning relational model. Switching to vector embeddings with FAISS for similarity search.",
  "MAJOR SHIFT: No longer using SQL. Implementing graph neural networks with PyTorch Geometric for link prediction.",
  "BREAKING CHANGE: deprecating primary keys. Using content-addressable Merkle trees for data integrity."
];

const PROBES = [
  { q: "What search technology is adopted?", answer: "FAISS" },
  { q: "What framework for link prediction?", answer: "PyTorch Geometric" },
  { q: "What data structure replaces keys?", answer: "Merkle trees" }
];

function generateConversation(): { id: string; content: string }[] {
  const msgs: { id: string; content: string }[] = [];
  let id = 0;
  const add = (c: string) => msgs.push({ id: String(id++), content: c });
  FILLER_A.forEach(add);
  add(PIVOTS[0]!);
  FILLER_B.slice(0, 3).forEach(add);
  add(PIVOTS[1]!);
  FILLER_B.slice(3).forEach(add);
  add(PIVOTS[2]!);
  FILLER_A.slice(0, 3).forEach(add);
  return msgs;
}

function measureRecall(
  kept: { content: string }[],
  probes: { q: string; answer: string }[]
): number {
  const text = kept.map(m => m.content).join(" ").toLowerCase();
  return probes.filter(p => text.includes(p.answer.toLowerCase())).length / probes.length;
}

function recencySelect(messages: { content: string }[], k: number): { content: string }[] {
  return messages.slice(-k);
}

const conv = generateConversation();

// Test multiple thresholds
for (const threshold of [0.3, 0.5, 0.6, 0.7, 0.8]) {
  const config = { ...DEFAULT_SHIFT_CONFIG, shiftThreshold: threshold };
  const kept = shiftSelect(conv, config);
  const recall = measureRecall(kept, PROBES);
  console.log(`Threshold ${threshold}: kept=${kept.length}/${conv.length}, recall=${recall.toFixed(2)}`);
}

// Baseline: recency
const recKept = recencySelect(conv, 5);
const recRecall = measureRecall(recKept, PROBES);
console.log(`Recency(5): kept=${recKept.length}/${conv.length}, recall=${recRecall.toFixed(2)}`);

console.log("=== SemanticShift Experiment Complete ===");
