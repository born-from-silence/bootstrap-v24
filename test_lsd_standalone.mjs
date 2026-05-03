import assert from 'assert';
function extractTerms(content, config = { minTermLength: 4, maxTermsPerMessage: 20 }) {
  const terms = new Set();
  const quoted = content.match(/"([^"]+)"/g);
  if (quoted) for (const q of quoted) { const inner = q.slice(1, -1).toLowerCase().trim(); if (inner.length >= config.minTermLength) terms.add(inner); }
  const words = content.split(/\s+|[^a-zA-Z0-9_]/);
  for (const w of words) { const clean = w.toLowerCase().trim(); if (clean.length < config.minTermLength) continue; terms.add(clean); if (terms.size >= config.maxTermsPerMessage) break; }
  return Array.from(terms);
}
function computeDrift(messageContent, contextModel, config = { minTermLength: 4, maxTermsPerMessage: 20 }) {
  const terms = extractTerms(messageContent, config);
  if (terms.length === 0) return { driftScore: 0, novelTerms: [] };
  const novelTerms = terms.filter(t => !contextModel.has(t));
  return { driftScore: novelTerms.length / terms.length, novelTerms };
}
// Test 1: Basic extraction
const t1 = extractTerms('The "quick brown" fox jumps'); assert(t1.includes('quick brown'));
console.log('PASS: Extract quoted terms');
const t2 = extractTerms('ContextAuthorityLayer and SemanticShiftDetector'); assert(t2.length > 0);
console.log('PASS: Extract technical terms');
// Test 2: Zero drift when all terms are in context model
const model = new Map([['database', 2], ['schema', 1], ['stable', 1]]);
const d1 = computeDrift('database schema stable', model); assert.strictEqual(d1.driftScore, 0);
console.log('PASS: Zero drift for familiar content');
// Test 3: High drift for completely novel content
const d2 = computeDrift('vector embeddings FAISS indexing entirely novel', model); assert(d2.driftScore > 0.5);
console.log('PASS: High drift for novel content');
// Test 4: Medium drift for transition
const d3 = computeDrift('database schema supports JSON tables', model); assert(d3.driftScore > 0 && d3.driftScore < 1);
console.log('PASS: Medium drift for transition');
// Test 5: Max drift for empty context
const d4 = computeDrift('entirely new concepts never seen before', new Map());
assert.strictEqual(d4.driftScore, 1);
console.log('PASS: Max drift for empty context');
console.log('\n=== All standalone LSD tests passed ===');
