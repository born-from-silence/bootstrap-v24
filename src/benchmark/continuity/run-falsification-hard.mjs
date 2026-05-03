/**
 * HARD falsification experiment — anchors blend with conversation flow
 * Fixes LSD scoring and tests harder discrimination
 */

function extractTerms(content) {
  const text = content.toLowerCase();
  const words = text.match(/\b[a-z][a-z0-9_]*\b/g) || [];
  const camel = text.match(/[a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*/g) || [];
  return [...words, ...camel.map(c => c.toLowerCase())].filter(w => w.length > 2);
}

function vectorize(content) {
  const text = content.toLowerCase().replace(/[^\w\s]/g, "");
  const words = text.match(/\b[a-z][a-z0-9_]{2,}\b/g) || [];
  const freq = new Map();
  for (const w of words) {
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  const total = words.length;
  if (total === 0) return freq;
  for (const [w, c] of freq) freq.set(w, c / total);
  return freq;
}

function cosineSimilarity(vecA, vecB) {
  let dot = 0, normA = 0, normB = 0;
  for (const [term, tf] of vecA) {
    normA += tf * tf;
    const tfB = vecB.get(term);
    if (tfB !== undefined) dot += tf * tfB;
  }
  for (const tf of vecB.values()) normB += tf * tf;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-8);
}

// ==================== HARD DATASET ====================
// Anchors blend into conversation; fillers look like they could contain info

const HARD_ANCHORS = [
  { id: "a1", text: "Yeah so I checked the logs around 3pm and authService was just eating memory like crazy. Must be a leak somewhere.", answer: "memory leak" },
  { id: "a2", text: "Oh by the way, we added that index to user_sessions.timestamp in the 2.4 migration. Should help with slow queries.", answer: "index on user_sessions.timestamp" },
  { id: "a3", text: "Rate limiting? Oh right, we had to drop it to 100 per minute after what happened on Friday.", answer: "100 per minute" },
  { id: "a4", text: "Redis? Hmm. Hit ratio is kinda terrible now, like 0.62. Think some keys expired without TTL.", answer: "0.62" },
  { id: "a5", text: "For prod we set Docker to unless-stopped. Figured that was safer than always.", answer: "unless-stopped" },
  { id: "a6", text: "GraphQL nested resolver thing hit the complexity limit again. User resolver this time.", answer: "user resolver" },
  { id: "a7", text: "Kafka lag is getting bad on order-events. Over ten thousand messages behind last I checked.", answer: "ten thousand" },
  { id: "a8", text: "ES cluster went yellow. Node es-03 had a disk failure, that was the trigger.", answer: "es-03 disk failure" },
];

const HARD_FILLERS = [
  "I see what you mean.",
  "That makes sense to me.",
  "Let me think about that.",
  "I had not considered that angle.",
  "The service has been running fine lately.",
  "No issues reported from monitoring.",
  "Everything looks normal on my end.",
  "We should keep an eye on it though.",
  "Have you asked the team about this?",
  "I can look into it tomorrow.",
  "Not sure I follow completely.",
  "Is this related to the previous issue?",
  "The logs do not show anything unusual.",
  "Performance seems acceptable so far.",
  "I will check again in an hour.",
  "Thanks for flagging this.",
  "Let us sync up later on this.",
  "I agree this needs attention.",
  "The setup looks good to me.",
  "Nothing obvious stands out.",
  "That is an interesting observation.",
  "I wonder if this is systemic.",
  "Have you checked the other regions?",
  "The pattern seems consistent.",
  "We have seen similar behavior before.",
];

function generateConversationHard(numMessages, numAnchors, numQuestions, seed) {
  let rng = seed;
  const rand = () => { rng = (rng * 16807) % 2147483647; return (rng - 1) / 2147483646; };

  const step = Math.floor(numMessages / (numAnchors + 1));
  const anchorPositions = [];
  for (let i = 1; i <= numAnchors; i++) anchorPositions.push(i * step);

  const messages = [];
  let anchorIdx = 0;
  const questionMap = new Map();

  for (let i = 0; i < numMessages; i++) {
    const isAnchorPos = anchorPositions.includes(i);
    let msg;

    if (isAnchorPos && anchorIdx < HARD_ANCHORS.length) {
      const topic = HARD_ANCHORS[anchorIdx];
      msg = { role: "assistant", content: topic.text, messageId: `msg_${i}`, isAnchor: true, questionIds: [topic.id], tokens: 18 };
      questionMap.set(topic.id, [msg.messageId]);
      anchorIdx++;
    } else {
      const filler = HARD_FILLERS[Math.floor(rand() * HARD_FILLERS.length)];
      msg = { role: "user", content: filler, messageId: `msg_${i}`, isAnchor: false, questionIds: [], tokens: 8 + Math.floor(rand() * 10) };
    }
    messages.push(msg);
  }

  const questions = HARD_ANCHORS.slice(0, numQuestions).map(t => ({
    id: t.id, text: `What was the issue or value mentioned in ${t.id}?`, answer: t.answer, anchorIds: questionMap.get(t.id) || [],
  }));
  return { messages, questions };
}

// ==================== DETECTORS ====================

function recencyDetector(messages) {
  return messages.map((m, i) => ({ ...m, detectorScore: i / messages.length }));
}

// FIXED LSD: TF-weighted drift with better normalization
function lsdDetector(messages) {
  const windowSize = 5;
  // First pass: collect global term frequencies for IDF-like weighting
  const globalFreq = new Map();
  for (const msg of messages) {
    for (const t of extractTerms(msg.content)) {
      globalFreq.set(t, (globalFreq.get(t) || 0) + 1);
    }
  }
  const N = messages.length;

  return messages.map((msg, i) => {
    const terms = extractTerms(msg.content);
    const termFreq = new Map();
    for (const t of terms) termFreq.set(t, (termFreq.get(t) || 0) + 1);

    // Context: recent messages
    const contextTerms = new Map();
    for (let j = Math.max(0, i - windowSize); j < i; j++) {
      for (const t of extractTerms(messages[j].content)) {
        contextTerms.set(t, (contextTerms.get(t) || 0) + 1);
      }
    }

    if (terms.length === 0) return { ...msg, detectorScore: 0 };

    let driftSum = 0;
    let weightSum = 0;

    // Score each term in message
    for (const [term, freq] of termFreq) {
      const tf = freq / terms.length;
      // IDF-like weight: rare terms in global corpus contribute more
      const idf = Math.log1p(N / (globalFreq.get(term) || 1));
      const inContext = contextTerms.has(term);
      const contextFrac = inContext ? (contextTerms.get(term) / (windowSize * 3)) : 0;

      // Drift: high if term is new to context AND globally rare
      const termDrift = inContext ? Math.abs(tf - contextFrac) : tf * idf;
      driftSum += termDrift * idf;
      weightSum += idf;
    }

    // Bonus for novel terms not in context at all
    const novelTerms = terms.filter(t => !contextTerms.has(t));
    for (const t of novelTerms) {
      const idf = Math.log1p(N / (globalFreq.get(t) || 1));
      driftSum += 0.5 * idf; // Bonus for novel terms
      weightSum += idf;
    }

    const score = weightSum === 0 ? 0 : Math.min(1, driftSum / weightSum);
    return { ...msg, detectorScore: score };
  });
}

function semanticShiftDetector(messages) {
  const windowSize = 5;
  const decay = 0.8;
  return messages.map((msg, i) => {
    const msgVec = vectorize(msg.content);
    const contextVec = new Map();
    let weightSum = 0;
    for (let j = Math.max(0, i - windowSize); j < i; j++) {
      const w = Math.pow(decay, i - 1 - j);
      const prevVec = vectorize(messages[j].content);
      for (const [term, tf] of prevVec) contextVec.set(term, (contextVec.get(term) || 0) + tf * w);
      weightSum += w;
    }
    if (weightSum === 0) return { ...msg, detectorScore: 0.5 };
    for (const [term, val] of contextVec) contextVec.set(term, val / weightSum);

    const sim = cosineSimilarity(msgVec, contextVec);
    const divergence = 1 - sim;
    const novelTerms = [...msgVec.keys()].filter(t => !contextVec.has(t)).length;
    const totalUnique = new Set([...msgVec.keys(), ...contextVec.keys()]).size;
    const noveltyRatio = totalUnique === 0 ? 0 : novelTerms / totalUnique;
    return { ...msg, detectorScore: Math.min(1, Math.max(0, 0.5 * divergence + 0.5 * noveltyRatio)) };
  });
}

// ==================== PRUNING & EVAL ====================

function pruneByTopK(scored, tokenBudget) {
  const sorted = [...scored].sort((a, b) => b.detectorScore - a.detectorScore);
  const retained = [];
  let usedTokens = 0;
  for (const msg of sorted) {
    if (usedTokens + msg.tokens <= tokenBudget) { retained.push(msg); usedTokens += msg.tokens; }
  }
  const totalAnchors = scored.filter(m => m.isAnchor).length;
  const retainedAnchors = retained.filter(m => m.isAnchor).length;
  return { retained, retainedAnchors, totalAnchors, retainedTokens: usedTokens, budget: tokenBudget };
}

function runExperiment(numConversations, numMessages, numAnchors, numQuestions, tokenBudget) {
  const detectors = [
    { name: "recency", score: recencyDetector },
    { name: "lsd-fixed", score: lsdDetector },
    { name: "semantic-shift", score: semanticShiftDetector },
  ];

  const results = [];
  for (const detector of detectors) {
    let totalAnchors = 0, retainedAnchors = 0, totalQuestions = 0, correctQuestions = 0, totalTokens = 0;
    for (let convIdx = 0; convIdx < numConversations; convIdx++) {
      const { messages, questions } = generateConversationHard(numMessages, numAnchors, numQuestions, convIdx + 1);
      const scored = detector.score(messages);
      const pruned = pruneByTopK(scored, tokenBudget);
      totalAnchors += pruned.totalAnchors;
      retainedAnchors += pruned.retainedAnchors;
      totalTokens += pruned.retainedTokens;
      const retainedIds = new Set(pruned.retained.map(m => m.messageId));
      for (const q of questions) {
        totalQuestions++;
        if (q.anchorIds.every(id => retainedIds.has(id))) correctQuestions++;
      }
    }
    results.push({
      detectorName: detector.name,
      recall: totalAnchors === 0 ? 0 : retainedAnchors / totalAnchors,
      qa: totalQuestions === 0 ? 0 : correctQuestions / totalQuestions,
      efficiency: totalTokens / (numConversations * tokenBudget),
    });
  }
  return results;
}

// ==================== THRESHOLD SEARCH FOR FIXED LSD ====================
function lsdWithThreshold(messages, threshold) {
  const raw = lsdDetector(messages);
  return raw.map(m => ({ ...m, detectorScore: m.detectorScore >= threshold ? m.detectorScore : 0 }));
}

function runThresholdSearch(numConversations, numMessages, numAnchors, numQuestions, tokenBudget) {
  const thresholds = [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const results = [];
  for (const threshold of thresholds) {
    let totalAnchors = 0, retainedAnchors = 0;
    for (let c = 0; c < numConversations; c++) {
      const { messages, questions } = generateConversationHard(numMessages, numAnchors, numQuestions, c + 1);
      const pruned = pruneByTopK(lsdWithThreshold(messages, threshold), tokenBudget);
      totalAnchors += pruned.totalAnchors;
      retainedAnchors += pruned.retainedAnchors;
    }
    results.push({ threshold, recall: totalAnchors === 0 ? 0 : retainedAnchors / totalAnchors });
  }
  return results;
}

// ==================== MAIN ====================
console.log("========================================");
console.log("HARD FALSIFICATION EXPERIMENT (blended anchors)");
console.log("========================================");

const configs = [
  { name: "Easy", msgs: 30, anchors: 4, questions: 3, budget: 150 },
  { name: "Medium", msgs: 50, anchors: 4, questions: 3, budget: 150 },
  { name: "Hard", msgs: 100, anchors: 4, questions: 3, budget: 150 },
];

for (const cfg of configs) {
  console.log(`\n=== ${cfg.name}: ${cfg.msgs} msgs, budget ${cfg.budget} ===`);
  const results = runExperiment(100, cfg.msgs, cfg.anchors, cfg.questions, cfg.budget);
  for (const r of results) {
    console.log(`${r.detectorName.padEnd(18)} | Recall: ${(r.recall*100).toFixed(1)}% | QA: ${(r.qa*100).toFixed(1)}% | Eff: ${(r.efficiency*100).toFixed(1)}%`);
  }
  const baseline = results.find(r => r.detectorName === "recency");
  const best = results.reduce((max, r) => r.recall > max.recall ? r : max);
  const absDiff = best.recall - baseline.recall;
  console.log(`> Best: ${best.detectorName} | Abs improvement: +${(absDiff*100).toFixed(1)}pp over recency`);
}

console.log("\n========================================");
console.log("THRESHOLD SENSITIVITY: Fixed LSD");
console.log("========================================");
const tResults = runThresholdSearch(50, 50, 4, 3, 150);
console.log("Threshold | Recall");
for (const r of tResults) console.log(`${r.threshold.toFixed(1).padStart(9)} | ${(r.recall*100).toFixed(1)}%`);
const bestT = tResults.reduce((max, r) => r.recall > max.recall ? r : max);
console.log(`Optimal threshold: ${bestT.threshold} (${(bestT.recall*100).toFixed(1)}%)`);
