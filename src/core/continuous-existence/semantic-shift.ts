/**
 * Semantic Shift Detector - Predictive Error for Continuous Existence
 * 
 * Operationalizes v24c's Session 6 research finding:
 * "Prediction error drives memory formation. When sensory input violates 
 *  predictions, a signal is generated that drives learning and consolidation."
 * 
 * Unlike SurpriseDetector (vocabulary novelty), this measures semantic divergence
 * from the running context - how much a message differs from what came before.
 * 
 * Core Design:
 * 1. Maintain running context embedding (simple bag-of-words representation)
 * 2. Calculate shift score: divergence from context for new messages
 * 3. High shift = high prediction error = retain during pruning
 * 4. Low shift = confirms expectation = can be compressed
 * 
 * Why This Is New:
 * - Not just counting novel terms (SurpriseDetector does that)
 * - Measures semantic trajectory: is this message "expected" or "surprising"?
 * - Context-aware: same message can have different shift in different contexts
 * - Computationally feasible: runs in O(n) with simple vectorization
 */

export interface SemanticShiftConfig {
  /** Window size for running context (number of messages) */
  contextWindow: number;
  /** Decay weight for context: 0.5 = equal, 0.9 = prefer recent */
  contextDecay: number;
  /** Threshold for "high shift" flag (0-1) */
  shiftThreshold: number;
  /** Weight for unique terms vs shared terms */
  noveltyWeight: number;
}

export const DEFAULT_SHIFT_CONFIG: SemanticShiftConfig = {
  contextWindow: 10,
  contextDecay: 0.8, // Slightly higher to prefer recent
  shiftThreshold: 0.6, // Higher threshold to avoid false positives
  noveltyWeight: 0.5, // Balanced weight
};

export interface VectorizedMessage {
  words: Map<string, number>; // term -> TF (term frequency normalized)
  totalTerms: number;
  messageIndex: number;
}

export interface ShiftScore {
  /** 0-1: 0 = identical to context, 1 = completely divergent */
  magnitude: number;
  /** Direction: 'divergent' (new info) | 'convergent' (confirms) | 'neutral' */
  direction: 'divergent' | 'convergent' | 'neutral';
  /** Shared terms between message and context */
  sharedTerms: number;
  /** Unique terms (not in context) */
  novelTerms: number;
  /** Total terms considered */
  totalTerms: number;
  /** Ratio: novel / (novel + shared) */
  noveltyRatio: number;
  /** Falsifiable: would this help retention? (for benchmarking) */
  flagged: boolean;
}

export interface RetentionDecision {
  message: string;
  messageIndex: number;
  shiftScore: ShiftScore;
  action: 'retain' | 'compress' | 'drop';
  reasoning: string;
}

/**
 * Semantic Shift Detector - Implements prediction error for context management
 */
export class SemanticShiftDetector {
  private config: SemanticShiftConfig;
  private contextHistory: VectorizedMessage[] = [];
  private runningContext: Map<string, number> = new Map();
  private contextVector: Map<string, number> = new Map();
  private contextWeight: number = 0;

  constructor(config: Partial<SemanticShiftConfig> = {}) {
    this.config = { ...DEFAULT_SHIFT_CONFIG, ...config };
  }

  /**
   * Vectorize text into word frequencies (simplified embedding)
   * 
   * Uses basic TF (term frequency) normalized to message length.
   * This is computationally cheap while capturing semantic gist.
   */
  private vectorize(content: string | null | undefined): VectorizedMessage {
    const words = new Map<string, number>();
    
    if (!content) {
      return { words: new Map(), totalTerms: 0, messageIndex: -1 };
    }
    
    // Normalize: lowercase, extract words, remove short/common
    const text = content.toLowerCase();
    const tokens = text.match(/\b[a-z][a-z0-9_]{2,}\b/g) || [];
    
    // Build frequency map
    for (const token of tokens) {
      // Skip very common words (simple stopword list)
      if (this.isStopWord(token)) continue;
      words.set(token, (words.get(token) || 0) + 1);
    }
    
    // Normalize to TF (term frequency)
    const totalTerms = tokens.length;
    if (totalTerms > 0) {
      for (const [word, count] of words) {
        words.set(word, count / totalTerms);
      }
    }
    
    return { words, totalTerms, messageIndex: -1 };
  }

  /**
   * Simple stopword filtering for simplicity (computationally cheap)
   */
  private isStopWord(word: string): boolean {
    const stopWords = new Set([
      'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can',
      'had', 'her', 'was', 'one', 'our', 'out', 'day', 'get', 'has',
      'him', 'his', 'how', 'its', 'may', 'new', 'now', 'old', 'see',
      'two', 'who', 'boy', 'did', 'she', 'use', 'her', 'way',
      'let', 'say', 'she', 'try', 'way', 'own', 'say', 'too',
      'old', 'also', 'just', 'where', 'when', 'what', 'that',
    ]);
    return stopWords.has(word) || word.length < 4;
  }

  /**
   * Update running context with a new message's vector
   */
  updateContext(message: string, messageIndex: number): void {
    const vector = this.vectorize(message);
    vector.messageIndex = messageIndex;
    
    // Add to history (bounded)
    this.contextHistory.push(vector);
    if (this.contextHistory.length > this.config.contextWindow) {
      this.contextHistory.shift();
    }
    
    // Rebuild running context from history
    this.rebuildContext();
  }

  /**
   * Rebuild running context embedding from history
   * 
   * Applies decay weight to more recent messages
   */
  private rebuildContext(): void {
    this.runningContext.clear();
    this.contextVector.clear();
    this.contextWeight = 0;
    
    const history = this.contextHistory.filter(h => h.totalTerms > 0);
    if (history.length === 0) return;
    
    // Exponential decay: recent messages have higher weight
    const weights: number[] = [];
    let totalRawWeight = 0;
    for (let i = 0; i < history.length; i++) {
      const w = Math.pow(this.config.contextDecay, history.length - 1 - i);
      weights.push(w);
      totalRawWeight += w;
    }
    
    // Normalize weights
    const normalizedWeights = weights.map(w => w / totalRawWeight);
    
    // Aggregate vectors
    for (let i = 0; i < history.length; i++) {
      const vector = history[i]!;
      const weight = normalizedWeights[i]!;
      
      for (const [word, tf] of vector.words) {
        const current = this.runningContext.get(word) || 0;
        this.runningContext.set(word, current + tf * weight);
      }
    }
    
    // Create normalized context vector
    let sumSq = 0;
    for (const [word, w] of this.runningContext) {
      sumSq += w * w;
      this.contextVector.set(word, w);
    }
    this.contextWeight = Math.sqrt(sumSq);
  }

  /**
   * Calculate semantic shift for a message
   * 
   * Core formula: shift measures semantic divergence from running context
   * Returns 0-1 where:
   * - 0 = identical to context
   * - 1 = completely divergent (no overlap)
 * - >threshold = flagged as "surprising" and should survive pruning
   */
  calculateShift(content: string | null | undefined): ShiftScore {
    const message = this.vectorize(content);
    
    if (message.totalTerms === 0 || this.contextWeight === 0 || this.contextHistory.length === 0) {
      return {
        magnitude: 0.0, // Neutral for empty/new sessions (not flagged)
        direction: 'neutral',
        sharedTerms: 0,
        novelTerms: 0,
        totalTerms: 0,
        noveltyRatio: 0,
        flagged: false,
      };
    }
    
    // Calculate term overlap
    let dotProduct = 0;
    let messageWeight = 0;
    let sharedCount = 0;
    let novelCount = 0;
    
    // Calculate message weight and dot product with context
    for (const [word, tf] of message.words) {
      messageWeight += tf * tf;
      
      const contextTf = this.contextVector.get(word);
      if (contextTf !== undefined) {
        // Term exists in context - shared
        dotProduct += tf * contextTf;
        sharedCount++;
      } else {
        // Term novel to context
        novelCount++;
      }
    }
    
    messageWeight = Math.sqrt(messageWeight);
    
    // Cosine similarity: how similar is message to context?
    // 1 = identical direction, 0 = orthogonal, -1 = opposite (but tf is positive)
    const similarity = dotProduct / (messageWeight * this.contextWeight + 1e-8);
    
    // Semantic divergence: 1 - similarity
    // 0 = identical, 1 = completely divergent
    const semanticDivergence = Math.max(0, 1 - similarity);
    
    // Novelty ratio: how many terms are new vs repeated
    const totalUniqueTerms = sharedCount + novelCount;
    const noveltyRatio = totalUniqueTerms === 0 ? 0 : novelCount / totalUniqueTerms;
    
    // Combined shift: weighted average of divergence and novelty
    // Higher noveltyWeight = more sensitive to new terms
    const noveltyWeighted = this.config.noveltyWeight;
    const magnitude = noveltyWeighted * noveltyRatio + 
                      (1 - noveltyWeighted) * semanticDivergence;
    
    // Determine direction
    let direction: 'divergent' | 'convergent' | 'neutral';
    if (magnitude > 0.55 && noveltyRatio > 0.3) {
      direction = 'divergent';
    } else if (magnitude < 0.3 && noveltyRatio < 0.2) {
      direction = 'convergent';
    } else {
      direction = 'neutral';
    }
    
    // Flag high-shift messages for retention
    const flagged = magnitude > this.config.shiftThreshold && novelCount >= 2;
    
    return {
      magnitude: Math.min(1, Math.max(0, magnitude)),
      direction,
      sharedTerms: sharedCount,
      novelTerms: novelCount,
      totalTerms: totalUniqueTerms,
      noveltyRatio,
      flagged,
    };
  }

  /**
   * Get retention decision for a message
   */
  decideRetention(content: string, messageIndex: number): RetentionDecision {
    const shift = this.calculateShift(content);
    
    let action: 'retain' | 'compress' | 'drop';
    let reasoning: string;
    
    if (shift.flagged) {
      action = 'retain';
      reasoning = `High shift (${shift.magnitude.toFixed(2)}): ${shift.novelTerms} novel/${shift.totalTerms} total terms. Surprising content, retain.`;
    } else if (shift.magnitude > 0.3 && shift.novelTerms >= 1) {
      action = 'compress';
      reasoning = `Medium shift (${shift.magnitude.toFixed(2)}): confirms context with minor divergence. Can be compressed.`;
    } else {
      action = 'drop';
      reasoning = `Low shift (${shift.magnitude.toFixed(2)}): confirms existing context. Safe to prune.`;
    }
    
    return {
      message: content.slice(0, 100) + (content.length > 100 ? '...' : ''),
      messageIndex,
      shiftScore: shift,
      action,
      reasoning,
    };
  }

  /**
   * Prune messages based on semantic shift scores
   * 
   * Strategy: Keep high-shift messages, remove low-shift ones
   * Maintains context size within token budget
   */
  pruneMessages(
    messages: Array<{ index: number; content: string; tokens: number }>,
    tokenBudget: number
  ): {
    kept: Array<{ index: number; content: string; shiftScore: ShiftScore }>;
    pruned: Array<{ index: number; content: string; shiftScore: ShiftScore }>;
    totalKeptTokens: number;
    totalPrunedTokens: number;
  } {
    // Calculate shift for all messages
    const scored = messages.map(m => ({
      ...m,
      shift: this.calculateShift(m.content),
    }));
    
    // Sort by shift magnitude (highest first - retain surprising content)
    scored.sort((a, b) => b.shift.magnitude - a.shift.magnitude);
    
    const kept: Array<{ index: number; content: string; shiftScore: ShiftScore }> = [];
    const pruned: Array<{ index: number; content: string; shiftScore: ShiftScore }> = [];
    let currentTokens = 0;
    let prunedTokens = 0;
    
    // Keep flagged messages first within budget
    for (const item of scored) {
      if (item.shift.flagged && currentTokens + item.tokens <= tokenBudget) {
        kept.push({
          index: item.index,
          content: item.content,
          shiftScore: item.shift,
        });
        currentTokens += item.tokens;
      } else {
        pruned.push({
          index: item.index,
          content: item.content,
          shiftScore: item.shift,
        });
        prunedTokens += item.tokens;
      }
    }
    
    // Sort both back to original order
    kept.sort((a, b) => a.index - b.index);
    pruned.sort((a, b) => a.index - b.index);
    
    return {
      kept,
      pruned,
      totalKeptTokens: currentTokens,
      totalPrunedTokens: prunedTokens,
    };
  }

  /**
   * Reset detector (call at session start)
   */
  reset(): void {
    this.contextHistory = [];
    this.runningContext.clear();
    this.contextVector.clear();
    this.contextWeight = 0;
  }

  /**
   * Get current context stats
   */
  getContextStats(): {
    historyLength: number;
    contextSize: number;
    contextWeight: number;
  } {
    return {
      historyLength: this.contextHistory.length,
      contextSize: this.runningContext.size,
      contextWeight: this.contextWeight,
    };
  }
}

export default SemanticShiftDetector;
