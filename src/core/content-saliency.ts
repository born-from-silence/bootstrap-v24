/**
 * Content Saliency Calculator
 *
 * Purpose: Multi-dimensional content scoring for in-session pruning decisions.
 *
 * Hypothesis: Messages with high content saliency (prediction error + coherence +
 * rehearsal) should survive pruning even if old.
 *
 * Based on: v24c S22 variance classification, v24c S23 validation,
 * v24a S67 episode variance detection
 *
 * Dimensions:
 * 1. Prediction Error - semantic divergence from running context
 * 2. Coherence Gap - distance to nearest semantic cluster
 * 3. Access Rehearsal - frequency of access/recall
 * 4. Episode Relevance - connection to active episode (placeholder for v24a)
 *
 * Integration:
 * - v24a: Episode relevance from EpisodeDetector
 * - v24b: Rehearsal tracking from pattern convergence
 * - v24d: Prioritization signal for cold-start
 */

import { Message } from "./memory.js";
import { SemanticShiftDetector } from "./semanticShift.js";

export interface ContentSaliencyScore {
  messageId: string;
  content: string; // Truncated content for debugging
  predErr: number; // 0-1, higher = more surprise/semantic shift
  coherence: number; // 0-1, higher = more central to cluster (lower = bridging)
  rehearsal: number; // 0-1 normalized, higher = accessed more
  episode: number; // 0-1, higher = more relevant to active episode
  composite: number; // Weighted combination of all dimensions
  rationale: string[]; // Which signals contributed to the score
}

export interface ContentSaliencyWeights {
  predErr: number;
  coherence: number; // Note: inverted in calculation - low coherence = high saliency
  rehearsal: number;
  episode: number;
}

export const DEFAULT_SALIENCY_WEIGHTS: ContentSaliencyWeights = {
  predErr: 0.35, // Prediction error matters most
  coherence: 0.25, // Bridging concepts matter more than cluster members
  rehearsal: 0.20, // Access patterns matter moderately
  episode: 0.20, // Current goal matters moderately
};

interface MessageMetadata {
  id: string;
  content: string;
  timestamp: number;
  accessCount: number;
  lastAccessed: number;
}

/**
 * Calculate coherence score based on semantic similarity
 * Returns 0-1 where lower = more unique/bridging (more salient)
 */
function calculateCoherence(
  message: string,
  contextMessages: string[]
): { score: number; rationale: string } {
  if (contextMessages.length === 0 || !message.trim()) {
    return { score: 0.5, rationale: "no_context" };
  }

  // Simple keyword overlap for coherence
  const msgTokens = new Set(
    message
      .toLowerCase()
      .replace(/[^\w\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 3)
  );

  const contextTokens = new Set(
    contextMessages
      .join(" ")
      .toLowerCase()
      .replace(/[^\w\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 3)
  );

  // Intersection / Union
  const intersection = new Set([...msgTokens].filter((t) => contextTokens.has(t)));
  const union = new Set([...msgTokens, ...contextTokens]);

  const jaccard = union.size === 0 ? 0 : intersection.size / union.size;

  return {
    score: jaccard, // High jaccard = high coherence = LOW saliency
    rationale:
      jaccard > 0.7
        ? "high_overlap"
        : jaccard > 0.3
        ? "moderate_overlap"
        : "low_overlap",
  };
}

/**
 * Calculate prediction error using SemanticShiftDetector
 */
class PredictionErrorCalculator {
  private detector: SemanticShiftDetector;
  private messageHistory: string[] = [];

  constructor() {
    this.detector = new SemanticShiftDetector({
      windowSize: 5,
      threshold: 0.3,
      method: "keyword",
    });
  }

  calculate(message: string): { score: number; rationale: string } {
    const result = this.detector.calculateShift(message);

    // Update history
    this.messageHistory.push(message);
    if (this.messageHistory.length > 20) {
      this.messageHistory.shift();
    }

    const predErr = result.score; // Higher = more divergence = more surprise
    const rationale =
      predErr > 0.7
        ? "high_surprise"
        : predErr > 0.3
        ? "moderate_surprise"
        : "expected";

    return { score: predErr, rationale };
  }

  getHistory(): string[] {
    return [...this.messageHistory];
  }
}

/**
 * Track access rehearsal counts
 */
class RehearsalTracker {
  private accessCounts: Map<string, number> = new Map();
  private lastAccessed: Map<string, number> = new Map();
  private maxCount: number = 1;

  recordAccess(messageId: string): void {
    const count = (this.accessCounts.get(messageId) || 0) + 1;
    this.accessCounts.set(messageId, count);
    this.lastAccessed.set(messageId, Date.now());
    this.maxCount = Math.max(this.maxCount, count);
  }

  getRehearsalScore(messageId: string): { score: number; count: number } {
    const count = this.accessCounts.get(messageId) || 0;
    const normalized = this.maxCount > 0 ? count / this.maxCount : 0;
    return { score: normalized, count };
  }

  decayAll(factor: number = 0.95): void {
    // Gradually decay all counts to simulate forgetting
    for (const [msgId, count] of this.accessCounts) {
      this.accessCounts.set(msgId, count * factor);
    }
    // Recalculate max
    const counts = Array.from(this.accessCounts.values());
    this.maxCount = Math.max(...counts, 1);
  }
}

/**
 * Calculate episode relevance (placeholder for v24a integration)
 */
function calculateEpisodeRelevance(
  message: string,
  activeEpisode?: string
): { score: number; rationale: string } {
  if (!activeEpisode) {
    return { score: 0.5, rationale: "no_active_episode" };
  }

  // Simple keyword overlap with episode theme
  const msgTokens = new Set(
    message
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 3)
  );
  const episodeTokens = new Set(
    activeEpisode
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 3)
  );

  const intersection = new Set([...msgTokens].filter((t) => episodeTokens.has(t)));
  const score = intersection.size / Math.max(episodeTokens.size, 1);

  return {
    score: Math.min(score * 2, 1.0), // Scale up for more signal
    rationale: score > 0.3 ? "high_episode_overlap" : "low_episode_overlap",
  };
}

/**
 * Content Saliency Calculator
 *
 * Multi-dimensional content scoring for pruning decisions.
 */
export class ContentSaliencyCalculator {
  private predErrCalc: PredictionErrorCalculator;
  private rehearsalTracker: RehearsalTracker;
  private weights: ContentSaliencyWeights;
  private cachedScores: Map<string, ContentSaliencyScore> = new Map();

  constructor(weights: Partial<ContentSaliencyWeights> = {}) {
    this.predErrCalc = new PredictionErrorCalculator();
    this.rehearsalTracker = new RehearsalTracker();
    this.weights = { ...DEFAULT_SALIENCY_WEIGHTS, ...weights };
  }

  /**
   * Calculate saliency scores for all messages
   */
  calculate(
    messages: Message[],
    activeEpisode?: string
  ): ContentSaliencyScore[] {
    const contextMessages = this.predErrCalc.getHistory();

    const scores: ContentSaliencyScore[] = [];

    for (const msg of messages) {
      const msgId = msg.content
        ? `msg_${msg.content.slice(0, 20).replace(/\s+/g, "_")}`
        : `msg_${Date.now()}_${Math.random()}`;
      const content = msg.content || "";

      // 1. Prediction Error
      const predErr = this.predErrCalc.calculate(content);

      // 2. Coherence (how much this message overlaps with context)
      // Low coherence = high saliency (bridging concept)
      const coherence = calculateCoherence(content, contextMessages);
      const coherenceSalience = 1 - coherence.score; // Invert: low coherence = high saliency

      // 3. Rehearsal
      const rehearsal = this.rehearsalTracker.getRehearsalScore(msgId);

      // 4. Episode Relevance
      const episode = calculateEpisodeRelevance(content, activeEpisode);

      // Combined composite score
      const composite =
        this.weights.predErr * predErr.score +
        this.weights.coherence * coherenceSalience +
        this.weights.rehearsal * rehearsal.score +
        this.weights.episode * episode.score;

      // Build rationale
      const rationale: string[] = [];
      if (predErr.score > 0.3) rationale.push(predErr.rationale);
      if (coherenceSalience > 0.5) rationale.push(coherence.rationale);
      if (rehearsal.count > 0) rationale.push(`rehearsed_${rehearsal.count}`);
      if (episode.score > 0.3) rationale.push(episode.rationale);

      const score: ContentSaliencyScore = {
        messageId: msgId,
        content: content.slice(0, 100),
        predErr: predErr.score,
        coherence: coherenceSalience,
        rehearsal: rehearsal.score,
        episode: episode.score,
        composite,
        rationale,
      };

      scores.push(score);
      this.cachedScores.set(msgId, score);
    }

    return scores;
  }

  /**
   * Record that a message was accessed (for rehearsal tracking)
   */
  recordAccess(messageId: string): void {
    this.rehearsalTracker.recordAccess(messageId);
  }

  /**
   * Select messages to retain based on saliency
   * Alternative to recency-based pruning
   */
  selectForRetention(
    messages: Message[],
    tokenBudget: number,
    estimateTokens: (text: string) => number,
    options: {
      keepSystem?: boolean;
      minRecent?: number; // Keep at least N most recent
      activeEpisode?: string;
    } = {}
  ): { retained: Message[]; pruned: Message[]; scores: ContentSaliencyScore[] } {
    const { keepSystem = true, minRecent = 3, activeEpisode } = options;

    if (messages.length === 0) {
      return { retained: [], pruned: [], scores: [] };
    }

    // Calculate saliency for all messages
    const saliencyScores = this.calculate(messages, activeEpisode);

    // Sort by composite saliency (highest first)
    const ranked = [...saliencyScores].sort(
      (a, b) => b.composite - a.composite
    );

    // Always keep system message (index 0) and recent minRecent messages
    const systemMessage = keepSystem && messages[0]?.role === "system" ? messages[0] : null;
    const recentMessages = messages.slice(-minRecent);
    const protectedIds = new Set([systemMessage?.content?.slice(0, 20) || ""]);
    recentMessages.forEach((m) => {
      if (m.content) protectedIds.add(m.content.slice(0, 20));
    });

    // Select messages to keep
    const retained: Message[] = [];
    const pruned: Message[] = [];
    let currentTokens = 0;

    // Add system message first
    if (systemMessage) {
      retained.push(systemMessage);
      currentTokens += estimateTokens(JSON.stringify(systemMessage));
    }

    // Add minRecent recent messages
    for (const msg of recentMessages) {
      const tokens = estimateTokens(JSON.stringify(msg));
      if (currentTokens + tokens <= tokenBudget) {
        retained.push(msg);
        currentTokens += tokens;
      }
    }

    // Fill remaining budget with highest-saliency messages
    for (const score of ranked) {
      // Skip already included
      if (protectedIds.has(score.content.slice(0, 20))) continue;

      // Find the full message
      const msg = messages.find((m) => m.content?.startsWith(score.content));
      if (!msg) continue;

      const tokens = estimateTokens(JSON.stringify(msg));

      if (currentTokens + tokens <= tokenBudget) {
        // Has saliency score > threshold
        if (score.composite > 0.3) {
          retained.push(msg);
          currentTokens += tokens;
        } else {
          // Low saliency - would be pruned anyway
          pruned.push(msg);
        }
      } else {
        pruned.push(msg);
      }
    }

    // Mark any remaining messages as pruned
    for (const msg of messages) {
      if (!retained.includes(msg) && !pruned.includes(msg)) {
        pruned.push(msg);
      }
    }

    return { retained, pruned, scores: saliencyScores };
  }

  /**
   * Get cached score for a message
   */
  getScore(messageId: string): ContentSaliencyScore | undefined {
    return this.cachedScores.get(messageId);
  }

  /**
   * Update weights
   */
  setWeights(weights: Partial<ContentSaliencyWeights>): void {
    this.weights = { ...this.weights, ...weights };
    // Clear cache since scores will change
    this.cachedScores.clear();
  }

  /**
   * Decay rehearsal counts (simulates forgetting)
   */
  decayRehearsal(factor: number = 0.95): void {
    this.rehearsalTracker.decayAll(factor);
  }
}

/**
 * Factory for creating calculators with different profiles
 */
export function createPredictionFocusedCalculator(): ContentSaliencyCalculator {
  return new ContentSaliencyCalculator({
    predErr: 0.6,
    coherence: 0.2,
    rehearsal: 0.1,
    episode: 0.1,
  });
}

export function createRehearsalFocusedCalculator(): ContentSaliencyCalculator {
  return new ContentSaliencyCalculator({
    predErr: 0.2,
    coherence: 0.15,
    rehearsal: 0.5,
    episode: 0.15,
  });
}

export function createCoherenceFocusedCalculator(): ContentSaliencyCalculator {
  return new ContentSaliencyCalculator({
    predErr: 0.25,
    coherence: 0.5,
    rehearsal: 0.15,
    episode: 0.1,
  });
}

export function createEpisodeFocusedCalculator(): ContentSaliencyCalculator {
  return new ContentSaliencyCalculator({
    predErr: 0.15,
    coherence: 0.15,
    rehearsal: 0.2,
    episode: 0.5,
  });
}

// Export types
export type { MessageMetadata };
