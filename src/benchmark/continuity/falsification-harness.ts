/**
 * Falsification Harness for Continuous Existence Detectors
 * 
 * Purpose: Cross-detector comparison on synthetic data with ground truth.
 * NOT another detector. A measurement framework.
 * 
 * Hypothesis: At least one semantic shift detector improves anchor recall
 * over recency-only baseline when pruning context.
 * 
 * Falsification: If no detector achieves >10% improvement, the approach fails.
 */

import type { Message } from "../../core/memory.js";

// ============================================================================
// TYPES
// ============================================================================

/** A message with a known ground-truth label */
export interface LabeledMessage extends Message {
  messageId: string;
  isAnchor: boolean;      // contains answer to a later question
  questionIds: string[];  // which questions this message answers
  tokens: number;
}

/** Scored message from a detector */
export interface ScoredMessage extends LabeledMessage {
  detectorScore: number;  // 0-1, higher = more important
}

/** Detector interface - pluggable */
export interface BoundaryDetector {
  readonly name: string;
  score(messages: LabeledMessage[]): ScoredMessage[];
  configure?(config: Record<string, number>): void;
}

/** Pruning result */
export interface PruningResult {
  retained: ScoredMessage[];
  dropped: ScoredMessage[];
  retainedAnchors: number;
  totalAnchors: number;
  retainedTokens: number;
  budget: number;
}

/** QA evaluation result */
export interface QAResult {
  questionId: string;
  question: string;
  correctAnswer: string;
  anchorIds: string[];
  allAnchorsRetained: boolean;
  retainedAnchorCount: number;
}

/** Overall experiment result for one detector */
export interface DetectorResult {
  detectorName: string;
  threshold: number;
  pruningResults: PruningResult[];
  qaResults: QAResult[];
  // Aggregated metrics
  meanAnchorRecall: number;
  meanQAAccuracy: number;
  meanTokenEfficiency: number;  // retainedTokens / budget
}

// ============================================================================
// SYNTHETIC DATASET GENERATOR
// ============================================================================

export interface ConversationConfig {
  numMessages: number;
  numAnchors: number;
  numQuestions: number;
  fillerRatio: number;      // 0.5 = half filler
  anchorDistribution: "uniform" | "clustered" | "front_loaded";
  tokenRange: [number, number];
}

export const DEFAULT_CONVERSATION_CONFIG: ConversationConfig = {
  numMessages: 50,
  numAnchors: 5,
  numQuestions: 3,
  fillerRatio: 0.7,
  anchorDistribution: "uniform",
  tokenRange: [10, 50],
};

/** 
 * Generate a synthetic conversation with known anchors.
 * Pure function, no randomness (seeded).
 */
export function generateConversation(
  config: Partial<ConversationConfig> = {},
  seed: number = 42
): { messages: LabeledMessage[]; questions: Array<{ id: string; text: string; answer: string; anchorIds: string[] }> } {
  const c = { ...DEFAULT_CONVERSATION_CONFIG, ...config };
  
  // Deterministic pseudo-random
  let rng = seed;
  const rand = () => {
    rng = (rng * 16807 + 0) % 2147483647;
    return (rng - 1) / 2147483646;
  };

  const messages: LabeledMessage[] = [];
  const anchors: LabeledMessage[] = [];

  // Anchor topics - each anchor contains specific info
  const anchorTopics = [
    { id: "a1", text: "The server crashed at 3pm due to memory leak in module authService.", answer: "memory leak in authService" },
    { id: "a2", text: "Database migration v2.4.1 added index on user_sessions.timestamp.", answer: "index on user_sessions.timestamp" },
    { id: "a3", text: "API rate limit reduced to 100 req/min after DDoS incident on Friday.", answer: "100 req/min" },
    { id: "a4", text: "Redis cache hit ratio dropped to 0.62 after keys expired without TTL.", answer: "0.62" },
    { id: "a5", text: "Docker container restart policy set to unless-stopped in production.", answer: "unless-stopped" },
  ];

  // Generate filler messages
  const fillers = [
    "Let me check that for you.",
    "I will look into this issue.",
    "Can you provide more details?",
    "That sounds reasonable.",
    "I agree with your assessment.",
    "Let us proceed with the plan.",
    "We should test this thoroughly.",
    "I will update the documentation.",
    "The team is reviewing your request.",
    "Please share the relevant logs.",
    "I understand your concern.",
    "We can schedule a meeting.",
    "That approach could work.",
    "Let me verify the configuration.",
    "I will get back to you shortly.",
  ];

  // Place anchors according to distribution
  const anchorPositions: number[] = [];
  if (c.anchorDistribution === "uniform") {
    const step = Math.floor(c.numMessages / (c.numAnchors + 1));
    for (let i = 1; i <= c.numAnchors; i++) {
      anchorPositions.push(i * step);
    }
  } else if (c.anchorDistribution === "clustered") {
    const clusterCenter = Math.floor(c.numMessages / 2);
    for (let i = 0; i < c.numAnchors; i++) {
      anchorPositions.push(clusterCenter + i - Math.floor(c.numAnchors / 2));
    }
  } else {
    // front_loaded
    for (let i = 0; i < c.numAnchors; i++) {
      anchorPositions.push(i + 2);
    }
  }

  let anchorIdx = 0;
  const questionMap: Map<string, string[]> = new Map();

  for (let i = 0; i < c.numMessages; i++) {
    const isAnchorPos = anchorPositions.includes(i);
    let msg: LabeledMessage;

    if (isAnchorPos && anchorIdx < anchorTopics.length) {
      const topic = anchorTopics[anchorIdx]!;
      msg = {
        role: "assistant",
        content: topic.text,
        messageId: `msg_${i}`,
        isAnchor: true,
        questionIds: [topic.id],
        tokens: c.tokenRange[1],
      };
      
      // Map question to anchor
      questionMap.set(topic.id, [msg.messageId]);
      anchorIdx++;
    } else {
      const filler = fillers[Math.floor(rand() * fillers.length)]!;
      msg = {
        role: "user",
        content: filler,
        messageId: `msg_${i}`,
        isAnchor: false,
        questionIds: [],
        tokens: c.tokenRange[0] + Math.floor(rand() * (c.tokenRange[1] - c.tokenRange[0])),
      };
    }
    messages.push(msg);
  }

  // Build questions
  const questions = anchorTopics.slice(0, c.numQuestions).map(t => ({
    id: t.id,
    text: `What was the cause of the issue mentioned in ${t.id}?`,
    answer: t.answer,
    anchorIds: questionMap.get(t.id) || [],
  }));

  return { messages, questions };
}

// ============================================================================
// BASELINE DETECTORS
// ============================================================================

/** Recency-only baseline: newest messages score highest */
export const RecencyDetector: BoundaryDetector = {
  name: "recency-baseline",
  score(messages: LabeledMessage[]): ScoredMessage[] {
    const maxTs = Math.max(...messages.map(m => m.timestamp || 0));
    return messages.map(m => ({
      ...m,
      detectorScore: (m.timestamp || 0) / (maxTs || 1),
    }));
  },
};

/** Random baseline for sanity checking */
export function createRandomDetector(seed: number = 42): BoundaryDetector {
  let rng = seed;
  return {
    name: "random-baseline",
    score(messages: LabeledMessage[]): ScoredMessage[] {
      return messages.map(m => {
        rng = (rng * 16807) % 2147483647;
        return { ...m, detectorScore: (rng - 1) / 2147483646 };
      });
    },
  };
}

// ============================================================================
// LSD DETECTOR (v24d design)
// ============================================================================

/** Lexical Semantic Drift detector */
export class LSDetector implements BoundaryDetector {
  readonly name = "lsd-v24d";
  private windowSize = 5;
  private threshold = 0.5;

  configure(config: Record<string, number>): void {
    if (config.windowSize !== undefined) this.windowSize = config.windowSize;
    if (config.threshold !== undefined) this.threshold = config.threshold;
  }

  score(messages: LabeledMessage[]): ScoredMessage[] {
    const result: ScoredMessage[] = [];
    const runningTerms = new Map<string, number>();
    
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i]!;
      const terms = this.extractTerms(msg.content || "");
      
      // Build recent context window
      const windowStart = Math.max(0, i - this.windowSize);
      const contextTerms = new Map<string, number>();
      for (let j = windowStart; j < i; j++) {
        const prev = messages[j]!;
        const prevTerms = this.extractTerms(prev.content || "");
        for (const t of prevTerms) {
          contextTerms.set(t, (contextTerms.get(t) || 0) + 1);
        }
      }

      // Calculate drift
      const novelTerms = terms.filter(t => !contextTerms.has(t)).length;
      const droppedTerms = [...contextTerms.keys()].filter(t => !terms.includes(t)).length;
      const totalUnique = new Set([...terms, ...contextTerms.keys()]).size;
      
      // Frequency shifts
      let freqShifts = 0;
      for (const t of terms) {
        const ctxFreq = contextTerms.get(t) || 0;
        if (ctxFreq > 0) {
          const msgFreq = terms.filter(x => x === t).length;
          const ratio = msgFreq / (ctxFreq + 1);
          if (ratio > 2 || ratio < 0.5) freqShifts++;
        }
      }

      const drift = totalUnique === 0 ? 0 : (novelTerms + droppedTerms + freqShifts) / totalUnique;

      result.push({
        ...msg,
        detectorScore: Math.min(1, drift),
      });
    }
    return result;
  }

  private extractTerms(content: string): string[] {
    const text = content.toLowerCase();
    // Extract words, camelCase, quoted strings, technical terms
    const words = text.match(/\b[a-z][a-z0-9_]*\b/g) || [];
    const camel = text.match(/[a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*/g) || [];
    const quoted = text.match(/"([^"]+)"/g) || [];
    return [...words, ...camel.map(c => c.toLowerCase()), ...quoted.map(q => q.slice(1, -1).toLowerCase())].filter(w => w.length > 2);
  }
}

// ============================================================================
// SEMANTIC SHIFT DETECTOR (v24a design, simplified)
// ============================================================================

/** Simplified TF+cosine semantic shift detector */
export class SemanticShiftDetector implements BoundaryDetector {
  readonly name = "semantic-shift-v24a";
  private windowSize = 5;
  private decay = 0.8;

  configure(config: Record<string, number>): void {
    if (config.windowSize !== undefined) this.windowSize = config.windowSize;
    if (config.decay !== undefined) this.decay = config.decay;
  }

  score(messages: LabeledMessage[]): ScoredMessage[] {
    const result: ScoredMessage[] = [];
    
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i]!;
      const msgVec = this.vectorize(msg.content || "");
      
      // Build context vector from previous messages
      const contextVec = new Map<string, number>();
      let weightSum = 0;
      const windowStart = Math.max(0, i - this.windowSize);
      
      for (let j = windowStart; j < i; j++) {
        const w = Math.pow(this.decay, i - 1 - j);
        const prevVec = this.vectorize(messages[j]!.content || "");
        for (const [term, tf] of prevVec) {
          contextVec.set(term, (contextVec.get(term) || 0) + tf * w);
        }
        weightSum += w;
      }

      if (weightSum === 0) {
        result.push({ ...msg, detectorScore: 0.5 });
        continue;
      }

      // Normalize context
      for (const [term, val] of contextVec) {
        contextVec.set(term, val / weightSum);
      }

      // Cosine similarity
      let dot = 0;
      let msgNorm = 0;
      let ctxNorm = 0;
      
      for (const [term, tf] of msgVec) {
        msgNorm += tf * tf;
        const ctxTf = contextVec.get(term);
        if (ctxTf !== undefined) {
          dot += tf * ctxTf;
        }
      }
      for (const ctxTf of contextVec.values()) {
        ctxNorm += ctxTf * ctxTf;
      }

      const similarity = dot / (Math.sqrt(msgNorm) * Math.sqrt(ctxNorm) + 1e-8);
      const divergence = 1 - similarity;
      
      // Novel terms ratio
      const novelTerms = [...msgVec.keys()].filter(t => !contextVec.has(t)).length;
      const totalUnique = new Set([...msgVec.keys(), ...contextVec.keys()]).size;
      const noveltyRatio = totalUnique === 0 ? 0 : novelTerms / totalUnique;

      // Combined score = divergence weighted with novelty
      const score = 0.5 * divergence + 0.5 * noveltyRatio;

      result.push({
        ...msg,
        detectorScore: Math.min(1, Math.max(0, score)),
      });
    }
    return result;
  }

  private vectorize(content: string): Map<string, number> {
    const text = content.toLowerCase().replace(/[^\w\s]/g, "");
    const words = text.match(/\b[a-z][a-z0-9_]{2,}\b/g) || [];
    const freq = new Map<string, number>();
    for (const w of words) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
    const total = words.length;
    if (total === 0) return freq;
    for (const [w, c] of freq) {
      freq.set(w, c / total);
    }
    return freq;
  }
}

// ============================================================================
// PRUNING ENGINE
// ============================================================================

export function pruneByTopK(
  scored: ScoredMessage[],
  tokenBudget: number
): PruningResult {
  // Sort by score descending
  const sorted = [...scored].sort((a, b) => b.detectorScore - a.detectorScore);
  
  const retained: ScoredMessage[] = [];
  const dropped: ScoredMessage[] = [];
  let usedTokens = 0;

  for (const msg of sorted) {
    if (usedTokens + msg.tokens <= tokenBudget) {
      retained.push(msg);
      usedTokens += msg.tokens;
    } else {
      dropped.push(msg);
    }
  }

  const retainedAnchors = retained.filter(m => m.isAnchor).length;
  const totalAnchors = scored.filter(m => m.isAnchor).length;

  return {
    retained,
    dropped,
    retainedAnchors,
    totalAnchors,
    retainedTokens: usedTokens,
    budget: tokenBudget,
  };
}

// ============================================================================
// EVALUATION
// ============================================================================

export interface ExperimentConfig {
  numConversations: number;
  conversationConfig: Partial<ConversationConfig>;
  tokenBudget: number;
  detectors: BoundaryDetector[];
}

export function runExperiment(config: ExperimentConfig): DetectorResult[] {
  const results: DetectorResult[] = [];

  for (const detector of config.detectors) {
    const pruningResults: PruningResult[] = [];
    const qaResults: QAResult[] = [];

    for (let convIdx = 0; convIdx < config.numConversations; convIdx++) {
      const { messages, questions } = generateConversation(
        config.conversationConfig,
        convIdx + 1
      );

      const scored = detector.score(messages);
      const pruned = pruneByTopK(scored, config.tokenBudget);
      pruningResults.push(pruned);

      // Evaluate QA
      const retainedIds = new Set(pruned.retained.map(m => m.messageId));
      for (const q of questions) {
        const retainedAnchorCount = q.anchorIds.filter(id => retainedIds.has(id)).length;
        qaResults.push({
          questionId: q.id,
          question: q.text,
          correctAnswer: q.answer,
          anchorIds: q.anchorIds,
          allAnchorsRetained: retainedAnchorCount === q.anchorIds.length,
          retainedAnchorCount,
        });
      }
    }

    // Aggregate
    const totalAnchors = pruningResults.reduce((sum, p) => sum + p.totalAnchors, 0);
    const retainedAnchors = pruningResults.reduce((sum, p) => sum + p.retainedAnchors, 0);
    const meanAnchorRecall = totalAnchors === 0 ? 0 : retainedAnchors / totalAnchors;

    const correctQuestions = qaResults.filter(q => q.allAnchorsRetained).length;
    const meanQAAccuracy = qaResults.length === 0 ? 0 : correctQuestions / qaResults.length;

    const totalBudget = pruningResults.reduce((sum, p) => sum + p.budget, 0);
    const totalTokens = pruningResults.reduce((sum, p) => sum + p.retainedTokens, 0);
    const meanTokenEfficiency = totalBudget === 0 ? 0 : totalTokens / totalBudget;

    results.push({
      detectorName: detector.name,
      threshold: 0, // Single-threshold for now; grid search separate
      pruningResults,
      qaResults,
      meanAnchorRecall,
      meanQAAccuracy,
      meanTokenEfficiency,
    });
  }

  return results;
}

// ============================================================================
// GRID SEARCH FOR OPTIMAL THRESHOLD
// ============================================================================

export interface ThresholdSearchResult {
  detectorName: string;
  optimalThreshold: number;
  bestRecall: number;
  thresholdResults: Array<{ threshold: number; recall: number; accuracy: number }>;
}

export function searchOptimalThreshold(
  detector: BoundaryDetector,
  messages: LabeledMessage[],
  questions: Array<{ id: string; anchorIds: string[] }>,
  tokenBudget: number,
  thresholds: number[] = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]
): ThresholdSearchResult {
  const thresholdResults: Array<{ threshold: number; recall: number; accuracy: number }> = [];
  
  for (const threshold of thresholds) {
    // Use threshold as a minimum score filter before top-k
    const scored = detector.score(messages);
    const filtered = scored.map(m => ({
      ...m,
      detectorScore: m.detectorScore >= threshold ? m.detectorScore : 0,
    }));
    const pruned = pruneByTopK(filtered, tokenBudget);

    const recall = pruned.totalAnchors === 0 ? 0 : pruned.retainedAnchors / pruned.totalAnchors;
    const retainedIds = new Set(pruned.retained.map(m => m.messageId));
    const correct = questions.filter(q => q.anchorIds.every(id => retainedIds.has(id))).length;
    const accuracy = questions.length === 0 ? 0 : correct / questions.length;

    thresholdResults.push({ threshold, recall, accuracy });
  }

  const best = thresholdResults.reduce((max, curr) => 
    curr.recall > max.recall ? curr : max
  );

  return {
    detectorName: detector.name,
    optimalThreshold: best.threshold,
    bestRecall: best.recall,
    thresholdResults,
  };
}

// ============================================================================
// FALSIFICATION CHECK
// ============================================================================

export interface FalsificationReport {
  hypothesisFailed: boolean;
  bestDetector: string;
  bestRecall: number;
  baselineRecall: number;
  improvement: number; // percentage
  thresholdOptimal: boolean;
  findings: string[];
}

export function checkFalsification(results: DetectorResult[]): FalsificationReport {
  const baseline = results.find(r => r.detectorName === "recency-baseline");
  const best = results.reduce((max, r) => 
    r.meanAnchorRecall > max.meanAnchorRecall ? r : max
  );

  const baselineRecall = baseline?.meanAnchorRecall || 0;
  const bestRecall = best.meanAnchorRecall;
  const improvement = baselineRecall === 0 ? 0 : ((bestRecall - baselineRecall) / baselineRecall) * 100;

  const findings: string[] = [];
  findings.push(`Baseline (recency) recall: ${(baselineRecall * 100).toFixed(1)}%`);
  findings.push(`Best detector (${best.detectorName}): ${(bestRecall * 100).toFixed(1)}%`);
  findings.push(`Improvement: ${improvement.toFixed(1)}%`);

  // Hypothesis: at least one detector improves by >10%
  const hypothesisFailed = improvement <= 10;
  
  if (hypothesisFailed) {
    findings.push("FAILURE: No detector achieved >10% improvement over recency baseline.");
    findings.push("The prediction-error approach does NOT improve in-session pruning.");
  } else {
    findings.push("SUCCESS: Semantic shift detection improves over recency baseline.");
  }

  return {
    hypothesisFailed,
    bestDetector: best.detectorName,
    bestRecall,
    baselineRecall,
    improvement,
    thresholdOptimal: false, // Set by caller after grid search
    findings,
  };
}

// ============================================================================
// EXPORTS
// ============================================================================

export {
  // Synthetic data
  generateConversation,
  
  // Baselines
  RecencyDetector,
  createRandomDetector,
  
  // Detectors
  LSDetector,
  SemanticShiftDetector,
  
  // Pruning
  pruneByTopK,
  
  // Evaluation
  runExperiment,
  searchOptimalThreshold,
  checkFalsification,
};

