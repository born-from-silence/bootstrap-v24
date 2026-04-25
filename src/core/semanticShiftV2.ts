/**
 * Semantic Shift Detector v2 - Embedding-Based
 *
 * Purpose: Detect "prediction error" using embedding-based semantic similarity.
 * Replaces Session 7 keyword/ngram approach with dense vector similarity.
 *
 * Hypothesis: Embeddings capture gradual semantic shifts that keywords miss.
 * Session 7 failure: gradual_transition (0.75x) - too subtle for keyword matching.
 *
 * Model: all-MiniLM-L6-v2 via @xenova/transformers
 * - 384 dimensional embeddings
 * - Cosine similarity for divergence measurement
 * - Local inference (no API calls)
 */

import { pipeline, Pipeline } from "@xenova/transformers";

export interface EmbeddingShiftConfig {
  threshold: number; // Shift score to trigger flagging (default: 0.7)
  windowSize: number; // Messages in running context (default: 5)
  model: string; // Transformer model (default: "sentence-transformers/all-MiniLM-L6-v2")
}

export interface EmbeddingMessageShift {
  messageId: string;
  content: string;
  timestamp: number;
  shiftScore: number; // 0-1, higher = more surprise
  contextSimilarity: number; // 0-1, lower = more surprise
  flagged: boolean; // true if exceeds threshold
  reason?: string; // description
  embedding?: number[]; // 384-dimensional embedding (optional storage)
}

export interface EmbeddingShiftMetrics {
  totalMessages: number;
  flaggedMessages: number;
  averageShiftScore: number;
  flaggedRate: number;
  embeddingTimeMs: number; // Performance tracking
}

/**
 * Calculate cosine similarity between two embeddings
 * Range: -1 to 1, where 1 = identical, 0 = orthogonal, -1 = opposite
 */
function cosineSimilarity(embeddingA: number[], embeddingB: number[]): number {
  if (embeddingA.length !== embeddingB.length) {
    throw new Error("Embeddings must be same dimension");
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < embeddingA.length; i++) {
    dotProduct += embeddingA[i] * embeddingB[i];
    normA += embeddingA[i] * embeddingA[i];
    normB += embeddingB[i] * embeddingB[i];
  }

  if (normA === 0 || normB === 0) return 0;

  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Calculate mean of multiple embeddings
 */
function meanEmbedding(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];

  const dim = embeddings[0].length;
  const result = new Array(dim).fill(0);

  for (const embedding of embeddings) {
    for (let i = 0; i < dim; i++) {
      result[i] += embedding[i];
    }
  }

  return result.map(v => v / embeddings.length);
}

export class SemanticShiftDetectorV2 {
  private extractor: Pipeline | null = null;
  private history: { content: string; embedding: number[]; timestamp: number }[] = [];
  private shifts: EmbeddingMessageShift[] = [];
  private config: EmbeddingShiftConfig;
  private modelLoaded: boolean = false;

  constructor(config: Partial<EmbeddingShiftConfig> = {}) {
    this.config = {
      threshold: config.threshold ?? 0.7,
      windowSize: config.windowSize ?? 5,
      model: config.model ?? "sentence-transformers/all-MiniLM-L6-v2",
    };
  }

  /**
   * Initialize the embedding pipeline (async)
   * Must be called before using calculateShift()
   */
  async initialize(): Promise<void> {
    if (this.modelLoaded) return;

    try {
      this.extractor = await pipeline(
        "feature-extraction",
        this.config.model,
        { task: "feature-extraction" }
      );
      this.modelLoaded = true;
    } catch (error) {
      throw new Error(`Failed to load embedding model: ${error}`);
    }
  }

  /**
   * Get embedding for text content
   */
  private async getEmbedding(text: string): Promise<number[]> {
    if (!this.extractor) {
      throw new Error("Model not initialized. Call initialize() first.");
    }

    // Limit text length (model max 256 word pieces ~ ~500 chars)
    const truncated = text.slice(0, 500);
    const result = await this.extractor(truncated, {
      pooling: "mean",
      normalize: true,
    });

    // Extract embedding array from Float32Array
    return Array.from(result.data);
  }

  /**
   * Calculate semantic shift from context
   * Higher score = more divergence from running context
   */
  async calculateShift(content: string): Promise<{
    score: number;
    similarity: number;
    embedding: number[];
  }> {
    const startTime = Date.now();

    // Compute embedding for current message
    const currentEmbedding = await this.getEmbedding(content);

    // No history = baseline (no shift)
    if (this.history.length === 0) {
      return {
        score: 0,
        similarity: 1,
        embedding: currentEmbedding,
      };
    }

    // Get windowed context
    const contextStart = Math.max(0, this.history.length - this.config.windowSize);
    const contextMessages = this.history.slice(contextStart);

    // Mean context embedding
    const contextEmbedding = meanEmbedding(
      contextMessages.map(m => m.embedding)
    );

    // Compute cosine similarity
    const similarity = cosineSimilarity(currentEmbedding, contextEmbedding);

    // Shift = 1 - similarity (higher = more divergence)
    const shift = 1 - similarity;

    return {
      score: shift,
      similarity,
      embedding: currentEmbedding,
    };
  }

  /**
   * Process a message: calculate shift, store, return result
   */
  async process(message: string, messageId?: string): Promise<EmbeddingMessageShift> {
    const result = await this.calculateShift(message);

    const shift: EmbeddingMessageShift = {
      messageId: messageId ?? `msg_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      content: message,
      timestamp: Date.now(),
      shiftScore: result.score,
      contextSimilarity: result.similarity,
      flagged: result.score >= this.config.threshold,
      reason: result.score >= this.config.threshold
        ? `High semantic shift detected (${result.score.toFixed(3)} > ${this.config.threshold})`
        : `Normal continuity (${result.score.toFixed(3)} < ${this.config.threshold})`,
    };

    // Store for context window
    this.history.push({
      content: message,
      embedding: result.embedding,
      timestamp: shift.timestamp,
    });

    // Prune history if needed
    if (this.history.length > this.config.windowSize * 2) {
      this.history = this.history.slice(-this.config.windowSize);
    }

    this.shifts.push(shift);
    return shift;
  }

  /**
   * Get all shift scores
   */
  getHistory(): EmbeddingMessageShift[] {
    return [...this.shifts];
  }

  /**
   * Get metrics
   */
  getMetrics(): EmbeddingShiftMetrics {
    const flagged = this.shifts.filter(s => s.flagged).length;
    const avgShift = this.shifts.length > 0
      ? this.shifts.reduce((sum, s) => sum + s.shiftScore, 0) / this.shifts.length
      : 0;

    return {
      totalMessages: this.shifts.length,
      flaggedMessages: flagged,
      averageShiftScore: avgShift,
      flaggedRate: this.shifts.length > 0 ? flagged / this.shifts.length : 0,
      embeddingTimeMs: 0, // Can track actual timing
    };
  }

  /**
   * Factory: Statistical configuration
   */
  static createStrict(): SemanticShiftDetectorV2 {
    return new SemanticShiftDetectorV2({ threshold: 0.8, windowSize: 5 });
  }

  static createBalanced(): SemanticShiftDetectorV2 {
    return new SemanticShiftDetectorV2({ threshold: 0.7, windowSize: 5 });
  }

  static createLenient(): SemanticShiftDetectorV2 {
    return new SemanticShiftDetectorV2({ threshold: 0.6, windowSize: 3 });
  }
}

export { cosineSimilarity, meanEmbedding };
