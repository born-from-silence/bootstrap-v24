/**
 * Semantic Shift Detector
 * 
 * Purpose: Detect "prediction error" in context - messages that violate
 *          expectations based on running conversation history.
 * 
 * Hypothesis: Messages with high semantic divergence from context
 *             represent "surprise" and should be prioritized for retention.
 * 
 * Based on: Friston's Predictive Coding - prediction error drives learning
 *          Zacks & Kurby's Event Segmentation - boundaries at prediction errors
 *          Sinclair & Barense - reconsolidation requires prediction error
 */

import { config } from "../utils/config.js";

export interface MessageShift {
  messageId: string;
  content: string;
  timestamp: number;
  shiftScore: number;        // 0-1, higher = more surprise
  contextSimilarity: number; // 0-1, lower = more surprise
  flagged: boolean;           // true if exceeds threshold
  reason?: string;           // why this was flagged
}

export interface ShiftConfig {
  threshold: number;         // Shift score to trigger flagging (default: 0.7)
  windowSize: number;        // Messages to consider in running context (default: 5)
  method: "ngram" | "keyword" | "length"; // Detection method
}

export interface ShiftMetrics {
  totalMessages: number;
  flaggedMessages: number;
  averageShiftScore: number;
  flaggedRate: number;
}

/**
 * Calculate Jaccard similarity between two token sets
 */
function jaccardSimilarity(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 && setB.size === 0) return 1; // Both empty = identical
  if (setA.size === 0 || setB.size === 0) return 0;  // One empty = no overlap
  
  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const union = new Set([...setA, ...setB]);
  return intersection.size / union.size;
}

/**
 * Extract n-grams from text
 */
function extractNgrams(text: string, n: number = 2): Set<string> {
  const tokens = text.toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(t => t.length > 2); // Skip short tokens
  
  const ngrams = new Set<string>();
  for (let i = 0; i <= tokens.length - n; i++) {
    ngrams.add(tokens.slice(i, i + n).join("_"));
  }
  return ngrams;
}

/**
 * Extract semantic keywords from text
 */
function extractKeywords(text: string): Set<string> {
  const stopWords = new Set(["the", "and", "for", "are", "but", "not", "you", "all", "can", "had", "her", "was", "one", "our", "out", "day", "get", "has", "him", "his", "how", "its", "may", "new", "now", "old", "see", "two", "who", "boy", "did", "she", "use", "her", "way", "many", "oil", "sit", "set", "run", "eat", "far", "sea", "eye", "ago", "try", "ask", "end", "why", "let", "put", "say", "she", "try", "way", "own", "say", "too", "old", "tell", "very", "when", "much", "would", "there", "their", "said", "each", "which", "will", "about", "if", "out", "many", "then", "them", "these", "so", "some", "what", "this", "have", "from", "they", "know", "want", "been", "good", "much", "some", "time", "very", "when", "come", "here", "just", "like", "long", "make", "such", "take", "than", "them", "well", "were", "should", "only", "over", "think", "also", "back", "after", "use", "two", "how", "our", "work", "first", "well", "way", "even", "new", "want", "because", "any", "these", "give", "day", "most", "us", "is", "it", "be", "to", "of", "and", "in", "that", "have", "i", "it", "for", "not", "on", "with", "he", "as", "you", "do", "at", "this", "but", "his", "by", "from", "they", "we", "say", "her", "she", "or", "an", "will", "my", "one", "all", "would", "there", "their"]) as unknown as Set<string>;
  
  return new Set(
    text.toLowerCase()
      .replace(/[^\w\s]/g, " ")
      .split(/\s+/)
      .filter(t => t.length > 3 && !stopWords.has(t))
  );
}

export class SemanticShiftDetector {
  private history: string[] = [];
  private shifts: MessageShift[] = [];
  private config: ShiftConfig;

  constructor(config: Partial<ShiftConfig> = {}) {
    this.config = {
      threshold: config.threshold ?? 0.7,
      windowSize: config.windowSize ?? 5,
      method: config.method ?? "keyword",
    };
  }

  /**
   * Calculate semantic shift score for a message
   * Higher score = more divergence from context
   */
  calculateShift(message: string): { score: number; similarity: number } {
    if (this.history.length === 0) {
      // First message - no context to compare against
      return { score: 0, similarity: 1 };
    }

    // Get running context (recent messages)
    const contextStart = Math.max(0, this.history.length - this.config.windowSize);
    const context = this.history.slice(contextStart).join(" ");

    // Handle empty messages
    if (!message.trim() || !context.trim()) {
      return { score: 0, similarity: 1 };
    }

    let contextTokens: Set<string>;
    let messageTokens: Set<string>;

    switch (this.config.method) {
      case "ngram":
        contextTokens = extractNgrams(context, 2);
        messageTokens = extractNgrams(message, 2);
        break;
      case "keyword":
      default:
        contextTokens = extractKeywords(context);
        messageTokens = extractKeywords(message);
        break;
    }

    // Calculate similarity
    const similarity = jaccardSimilarity(contextTokens, messageTokens);
    
    // Shift score is inverse of similarity
    const score = 1 - similarity;

    return { score, similarity };
  }

  /**
   * Process a new message and detect semantic shift
   */
  processMessage(message: string, messageId?: string): MessageShift {
    const shift = this.calculateShift(message);
    
    const result: MessageShift = {
      messageId: messageId ?? `msg_${Date.now()}_${this.history.length}`,
      content: message.slice(0, 200), // Truncate for storage
      timestamp: Date.now(),
      shiftScore: shift.score,
      contextSimilarity: shift.similarity,
      flagged: shift.score >= this.config.threshold,
      reason: shift.score >= this.config.threshold 
        ? `High semantic shift (${shift.score.toFixed(3)} >= ${this.config.threshold})`
        : undefined,
    };

    // Add to history AFTER calculating shift (shift is calculated against prior context)
    this.history.push(message);
    this.shifts.push(result);

    return result;
  }

  /**
   * Get current metrics
   */
  getMetrics(): ShiftMetrics {
    const total = this.shifts.length;
    const flagged = this.shifts.filter(s => s.flagged).length;
    const avgShift = total > 0 
      ? this.shifts.reduce((sum, s) => sum + s.shiftScore, 0) / total 
      : 0;

    return {
      totalMessages: total,
      flaggedMessages: flagged,
      averageShiftScore: avgShift,
      flaggedRate: total > 0 ? flagged / total : 0,
    };
  }

  /**
   * Get all flagged messages
   */
  getFlaggedMessages(): MessageShift[] {
    return this.shifts.filter(s => s.flagged);
  }

  /**
   * Get recent shifts (for analysis)
   */
  getRecentShifts(limit: number = 10): MessageShift[] {
    return this.shifts.slice(-limit);
  }

  /**
   * Get shift distribution (for benchmark)
   */
  getShiftDistribution(): { range: string; count: number }[] {
    const ranges = [
      { min: 0, max: 0.2, label: "0.0-0.2 (low)" },
      { min: 0.2, max: 0.4, label: "0.2-0.4 (mod-low)" },
      { min: 0.4, max: 0.6, label: "0.4-0.6 (moderate)" },
      { min: 0.6, max: 0.8, label: "0.6-0.8 (mod-high)" },
      { min: 0.8, max: 1.001, label: "0.8-1.0 (high)" }, // Include 1.0
    ];

    return ranges.map(r => ({
      range: r.label,
      count: this.shifts.filter(s => s.shiftScore >= r.min && s.shiftScore < r.max).length,
    }));
  }

  /**
   * Clear history (simulating context window reset)
   */
  clear(): void {
    this.history = [];
    this.shifts = [];
  }

  /**
   * Get config
   */
  getConfig(): ShiftConfig {
    return { ...this.config };
  }

  /**
   * Get full history (for debugging)
   */
  getHistory(): string[] {
    return [...this.history];
  }
}

/**
 * Factory for creating detectors with different strategies
 */
export function createShiftDetector(strategy: "strict" | "balanced" | "lenient"): SemanticShiftDetector {
  switch (strategy) {
    case "strict":
      return new SemanticShiftDetector({ threshold: 0.5, windowSize: 3 });
    case "balanced":
      return new SemanticShiftDetector({ threshold: 0.7, windowSize: 5 });
    case "lenient":
      return new SemanticShiftDetector({ threshold: 0.85, windowSize: 10 });
    default:
      return new SemanticShiftDetector();
  }
}
