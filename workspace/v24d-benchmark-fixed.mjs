/**
 * Structural Chain Classification Benchmark
 * Self-contained script: runs classification on v24b labeled data, tests multiple parameters.
 * Usage: node workspace/structural-chain-benchmark.mjs
 */

import fs from "fs";

// --- Inline dependencies (from chain-dependency-graph.ts, stripped of TS) ---

function tokenize(text) {
  const words = (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .match(/[a-z][a-z0-9_]{2,}/g) || [];
  return [...new Set(words)];
}

function tfVector(text) {
  const words = (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .match(/[a-z][a-z0-9_]{2,}/g) || [];
  if (words.length === 0) return new Map();
  const freq = new Map();
  for (const w of words) {
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  for (const [k, v] of freq) {
    freq.set(k, v / words.length);
  }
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

function temporalDecay(dtMs, halfLifeMs = 300000) {
  return Math.exp(-dtMs / halfLifeMs);
}

function buildDependencyGraph(messages, anchorScores, options = {}) {
  const {
    windowSize = 10,
    strengthThreshold = 0.15,
    temporalWeight = 0.5,
    maxEdgesPerNode = 3
  } = options;
  const nodes = new Map();
  const edges = [];
  const adjacency = new Map();
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    nodes.set(msg.id, {
      id: msg.id,
      content: msg.content,
      anchorScore: anchorScores.get(msg.id) ?? 0.5,
      timestamp: msg.timestamp ?? i * 60000,
      role: msg.role ?? "user",
    });
    adjacency.set(msg.id, []);
  }
  const tfCache = new Map();
  for (const msg of messages) {
    tfCache.set(msg.id, tfVector(msg.content));
  }
  for (let i = 0; i < messages.length; i++) {
    const msgB = messages[i];
    const tfB = tfCache.get(msgB.id);
    const tsB = msgB.timestamp ?? i * 60000;
    const start = Math.max(0, i - windowSize);
    const candidates = [];
    for (let j = start; j < i; j++) {
      const msgA = messages[j];
      const tfA = tfCache.get(msgA.id);
      const sim = cosineSim(tfA, tfB);
      const dt = tsB - (msgA.timestamp ?? j * 60000);
      const decay = temporalWeight > 0 ? temporalDecay(dt * temporalWeight, 300000) : 1;
      const anchorA = anchorScores.get(msgA.id) ?? 0.5;
      const strength = anchorA * sim * decay;
      if (strength >= strengthThreshold) {
        candidates.push({ from: msgA.id, strength });
      }
    }
    candidates.sort((a, b) => b.strength - a.strength);
    const top = candidates.slice(0, maxEdgesPerNode);
    for (const c of top) {
      edges.push({
        from: c.from,
        to: msgB.id,
        strength: c.strength,
        type: "epistemic",
      });
      adjacency.get(c.from).push(msgB.id);
    }
  }
  return { nodes, edges, adjacency };
}

function findConnectedComponents(adj, options = {}) {
  const { minComponentSize = 2 } = options;
  const nodes = new Set(adj.keys());
  const visited = new Set();
  const components = [];
  for (const id of nodes) {
    if (visited.has(id)) continue;
    const stack = [id];
    visited.add(id);
    const comp = [];
    while (stack.length > 0) {
      const cur = stack.pop();
      comp.push(cur);
      const neighbors = adj.get(cur) || [];
      for (const next of neighbors) {
        if (!visited.has(next)) {
          visited.add(next);
          stack.push(next);
        }
      }
    }
    if (comp.length >= minComponentSize) components.push(comp);
  }
  return components;
}

function classifyChainMembers(edges, options = {}) {
  const { strengthThreshold = 0.15, minComponentSize = 2 } = options;
  const adj = new Map();
  const allNodes = new Set();
  for (const e of edges) {
    if (e.strength < strengthThreshold) continue;
    if (!adj.has(e.from)) adj.set(e.from, []);
    if (!adj.has(e.to)) adj.set(e.to, []);
    adj.get(e.from).push(e.to);
    adj.get(e.to).push(e.from);
    allNodes.add(e.from);
    allNodes.add(e.to);
  }
  for (const id of allNodes) if (!adj.has(id)) adj.set(id, []);
  const components = findConnectedComponents(adj, { minComponentSize });
  const members = new Set();
  for (const comp of components) for (const id of comp) members.add(id);
  return members;
}

// --- Evaluation ---

function evaluate(predicted, groundTruth) {
  const tp = Array.from(predicted).filter(id => groundTruth.has(id)).length;
  const fp = Array.from(predicted).filter(id => !groundTruth.has(id)).length;
  const fn = Array.from(groundTruth).filter(id => !predicted.has(id)).length;
  const precision = tp / (tp + fp);
  const recall = tp / (tp + fn);
  const f1 = tp === 0 ? 0 : 2 * (precision * recall) / (precision + recall);
  return { precision, recall, f1, tp, fp, fn };
}

// --- Main ---

const dataPath = "/home/v24b/workspace/v24d-test-data/v24b-labeled-conversations.json";
let conversations;
try {
  conversations = JSON.parse(fs.readFileSync(dataPath, "utf-8"));
} catch (e) {
  console.error("Could not read data file:", e.message);
  console.error("Expected:", dataPath);
  process.exit(1);
}

console.log("Loaded " + conversations.length + " conversations");

const windowSizes = [5, 10, 15, 20];
const thresholds = [0.05, 0.1, 0.15, 0.2];
const maxEdges = [2, 3, 5];

let best = null;
let bestF1 = -1;

for (const w of windowSizes) {
  for (const t of thresholds) {
    for (const m of maxEdges) {
      let totalEval = { tp: 0, fp: 0, fn: 0 };
      for (const conv of conversations) {
        const messages = conv.labeledMessages.map(m => ({
          id: m.id,
          content: m.text,
          timestamp: m.timestamp,
          role: m.role,
        }));
        const anchorScores = new Map(conv.labeledMessages.map(m => [m.id, m.isAnchor ? 0.9 : 0.3]));
        const graph = buildDependencyGraph(messages, anchorScores, {
          windowSize: w,
          strengthThreshold: t,
          maxEdgesPerNode: m,
        });
        const predicted = classifyChainMembers(graph.edges, { strengthThreshold: t, minComponentSize: 2 });
        const groundTruth = new Set(conv.labeledMessages.filter(m => m.isChain).map(m => m.id));
        const ev = evaluate(predicted, groundTruth);
        totalEval.tp += ev.tp;
        totalEval.fp += ev.fp;
        totalEval.fn += ev.fn;
      }
      const precision = totalEval.tp / (totalEval.tp + totalEval.fp);
      const recall = totalEval.tp / (totalEval.tp + totalEval.fn);
      const f1 = totalEval.tp === 0 ? 0 : 2 * (precision * recall) / (precision + recall);
      if (f1 > bestF1) {
        bestF1 = f1;
        best = { w, t, m, precision, recall, f1, ...totalEval };
      }
    }
  }
}

console.log("\n=== BEST CONFIGURATION ===");
console.log('WindowSize: \${best.w}, Threshold: \${best.t}, MaxEdges: \${best.m}');
console.log('Precision: \${(best.precision * 100).toFixed(1)}%');
console.log('Recall: \${(best.recall * 100).toFixed(1)}%');
console.log('F1: \${(best.f1 * 100).toFixed(1)}%');
console.log('Counts: TP=\${best.tp}, FP=\${best.fp}, FN=\${best.fn}');

