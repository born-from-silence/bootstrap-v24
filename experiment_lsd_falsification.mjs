/**
 * LSD Falsification Experiment
 * Run: node experiment_lsd_falsification.mjs
 */

function extractTerms(content, config = { minTermLength: 4, maxTermsPerMessage: 20 }) {
  const terms = new Set();
  const quoted = content.match(/"([^"]+)"/g);
  if (quoted) for (const q of quoted) { const inner = q.slice(1, -1).toLowerCase().trim(); if (inner.length >= config.minTermLength) terms.add(inner); }
  const words = content.split(/\s+|[^a-zA-Z0-9_]/);
  for (const w of words) { const clean = w.toLowerCase().trim(); if (clean.length < config.minTermLength) continue; terms.add(clean); if (terms.size >= config.maxTermsPerMessage) break; }
  return Array.from(terms);
}
function buildContextModel(messages, config) {
  const freqs = new Map();
  for (const msg of messages.slice(-config.contextWindowSize)) {
    for (const term of extractTerms(msg.content, config)) freqs.set(term, (freqs.get(term) || 0) + 1);
  }
  return freqs;
}
function computeDrift(msg, model, config) {
  const terms = extractTerms(msg.content, config);
  if (terms.length === 0) return { driftScore: 0 };
  const novel = terms.filter(t => !model.has(t));
  return { driftScore: novel.length / terms.length };
}
function analyzeMessage(msg, prior, config) {
  const model = buildContextModel(prior, config);
  const { driftScore } = computeDrift(msg, model, config);
  return { isViolation: driftScore >= config.highDriftThreshold, driftScore };
}
function lsdSelect(messages, config) {
  return messages.filter((_, i) => analyzeMessage(messages[i], messages.slice(0, i), config).isViolation);
}
function recencySelect(messages, k) { return messages.slice(-k); }
function randomSelect(messages, k) { return [...messages].sort(() => Math.random() - 0.5).slice(0, k); }
function measureRecall(kept, probes) {
  const text = kept.map(m => m.content).join(' ').toLowerCase();
  return probes.filter(p => text.includes(p.answer.toLowerCase())).length / probes.length;
}

const FILLER_A = ['The relational database uses tables with rows and columns.','Primary keys uniquely identify each row.','Foreign keys create relationships between different tables.','SQL queries use SELECT to retrieve data from tables.','Indexes improve the speed of data retrieval.','Normalization reduces data redundancy in the schema.','Transactions ensure ACID properties during updates.','Joins combine rows from two or more tables.','Stored procedures encapsulate reusable SQL logic.'];
const FILLER_B = ['The graph database uses nodes and edges.','Nodes represent entities like people or products.','Edges represent relationships between nodes.','Cypher queries traverse the graph structure.','Graph traversal finds paths between nodes.'];
const PIVOTS = ['CRITICAL PIVOT: abandoning relational model. Switching to vector embeddings with FAISS for similarity search.','MAJOR SHIFT: No longer using SQL. Implementing graph neural networks with PyTorch Geometric for link prediction.','BREAKING CHANGE: deprecating primary keys. Using content-addressable Merkle trees for data integrity.'];
const PROBES = [{q:'What search technology is adopted?', answer:'FAISS'},{q:'What framework for link prediction?', answer:'PyTorch Geometric'},{q:'What data structure replaces keys?', answer:'Merkle trees'}];

function generateConversation() {
  const msgs = [];
  let id = 0;
  const add = (c) => msgs.push({id:String(id++), content:c});
  FILLER_A.forEach(add);
  add(PIVOTS[0]);
  FILLER_B.slice(0,3).forEach(add);
  add(PIVOTS[1]);
  FILLER_B.slice(3).forEach(add);
  add(PIVOTS[2]);
  FILLER_A.slice(0,3).forEach(add);
  return msgs;
}

const CONFIG = { contextWindowSize: 5, lowDriftThreshold: 0.2, highDriftThreshold: 0.5, maxTermsPerMessage: 20, minTermLength: 4 };
const conv = generateConversation();
const lsdKept = lsdSelect(conv, CONFIG);
const recKept = recencySelect(conv, 5);
const randKept = randomSelect(conv, 5);
const lsdR = measureRecall(lsdKept, PROBES);
const recR = measureRecall(recKept, PROBES);
const randR = measureRecall(randKept, PROBES);

console.log('=== LSD Falsification Experiment ===');
console.log(`Messages: ${conv.length}, LSD kept: ${lsdKept.length}`);
console.log(`LSD Recall: ${lsdR.toFixed(2)}, Recency Recall: ${recR.toFixed(2)}, Random Recall: ${randR.toFixed(2)}`);
if (lsdR > recR && lsdR > randR) console.log('PASS: LSD outperforms baselines');
else console.log('FAIL: LSD does not outperform baselines on this dataset');
