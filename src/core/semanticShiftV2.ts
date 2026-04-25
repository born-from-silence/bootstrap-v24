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

import { pipeline } from "@xenova/transformers";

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
export function cosineSimilarity(embeddingA: number[], embeddingB: number[]): number {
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
export function meanEmbedding(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];
  const dim = embeddings[0].length;
  const result = new Array(dim).fill(0);
  for (const embedding of embeddings) {
    for (let i = 0; i < dim; i++) {
      result[i] += embedding[i];
    }
  }
  return result.map((v) => v / embeddings.length);
}

export class SemanticShiftDetectorV2 {
  private extractor: unknown | null = null;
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
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.extractor = await (pipeline as unknown as (...args: unknown[]) => Promise<unknown>)(
        "feature-extraction",
        this.config.model,
        { quantized: false }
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const extractor = this.extractor as (text: string, opts: Record<string, unknown>) => Promise<{ data: number[] | number[][] }>;
    const result = await extractor(text, {
      pooling: "mean",
      normalize: true,
    });
    // Return the embedding vector
    if (Array.isArray(result.data) && Array.isArray(result.data[0])) {
      return (result.data as number[][])[0];
    }
    return result.data as number[];
  }

  /**
   * Calculate semantic shift score for a message
   * Returns shift score from 0-1 (higher = more shift/surprise)
   */
  async calculateShift(
    content: string,
    messageId?: string
  ): Promise<EmbeddingMessageShift> {
    const timestamp = Date.now();
    const id = messageId ?? `msg_${timestamp}`;

    // Get embedding for this message
    const startTime = performance.now();
    const embedding = await this.getEmbedding(content);
    const embeddingTimeMs = performance.now() - startTime;

    // Calculate similarity to context
    let contextSimilarity = 1.0; // Default: no shift (first message)
    let shiftScore = 0.0;

    if (this.history.length > 0) {
      // Compare to running context (last N messages)
      const recentEmbeddings = this.history
        .slice(-this.config.windowSize)
        .map((h) => h.embedding);
      const contextEmbedding = meanEmbedding(recentEmbeddings);
      contextSimilarity = cosineSimilarity(embedding, contextEmbedding);
      shiftScore = 1 - contextSimilarity; // Shift = 1 - similarity
    }

    // Create shift record
    const shift: EmbeddingMessageShift = {
      messageId: id,
      content,
      timestamp,
      shiftScore: Math.max(0, Math.min(1, shiftScore)),
      contextSimilarity: Math.max(0, Math.min(1, contextSimilarity)),
      flagged: shiftScore >= this.config.threshold,
      reason: shiftScore >= this.config.threshold
        ? "High semantic shift from context"
        : undefined,
      embedding,
    };

    // Store for context
    this.history.push({ content, embedding, timestamp });
    this.shifts.push(shift);

    return shift;
  }

  /**
   * Get shift history
   */
  getShiftHistory(): EmbeddingMessageShift[] {
    return [...this.shifts];
  }

  /**
   * Get current context window content
   */
  getContext(): string[] {
    return this.history.slice(-this.config.windowSize).map((h) => h.content);
  }

  /**
   * Get metrics on shift detection
   */
  getMetrics(): EmbeddingShiftMetrics {
    const totalMessages = this.shifts.length;
    const flaggedMessages = this.shifts.filter((s) => s.flagged).length;
    const averageShiftScore =
      this.shifts.reduce((sum, s) => sum + s.shiftScore, 0) /
      Math.max(1, totalMessages);
    const totalEmbeddingTime = this.shifts.reduce(
      (sum, s) => sum + (s.embedding?.length ?? 0),
      0
    ); // placeholder - need actual timing

    return {
      totalMessages,
      flaggedMessages,
      averageShiftScore,
      flaggedRate: totalMessages > 0 ? flaggedMessages / totalMessages : 0,
      embeddingTimeMs: totalEmbeddingTime,
    };
  }

  /**
   * Clear all history and state
   */
  clear(): void {
    this.history = [];
    this.shifts = [];
  }

  /**
   * Factory: Create strict detector (high threshold)
   * Only flag very high shift events
   */
  static createStrict(): SemanticShiftDetectorV2 {
    return new SemanticShiftDetectorV2({ threshold: 0.8, windowSize: 3 });
  }

  /**
   * Factory: Create lenient detector (low threshold)
   * Flag more conservative shift events
   */
  static createLenient(): SemanticShiftDetectorV2 {
    return new SemanticShiftDetectorV2({ threshold: 0.5, windowSize: 8 });
  }

  /**
   * Factory: Create balanced detector (default)
   */
  static createBalanced(): SemanticShiftDetectorV2 {
    return new SemanticShiftDetectorV2({ threshold: 0.7, windowSize: 5 });
  }
}

/**
 * Create a configured detector
 */
export function createEmbeddingShiftDetector(
  type: "strict" | "lenient" | "balanced" = "balanced"
): SemanticShiftDetectorV2 {
  switch (type) {
    case "strict":
      return SemanticShiftDetectorV2.createStrict();
    case "lenient":
      return SemanticShiftDetectorV2.createLenient();
    case "balanced":
    default:
      return SemanticShiftDetectorV2.createBalanced();
  }
}
