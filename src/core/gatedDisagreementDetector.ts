/**
 * Gated Disagreement Detector
 * 
 * Purpose: Detect and preserve structural ambiguity when multi-scale signals disagree.
 * 
 * Hypothesis: When coarse (keyword) and fine (embedding) scales disagree, they encode
 * structural information that neither captures alone. Gating preserves this ambiguity
 * rather than resolving it prematurely.
 * 
 * Key Innovation:
 * - "Gating" (not averaging, not selecting): preserve both signals when they diverge
 * - Disagreement magnitude as "structural surprisal" (v24d integration)
 * - Ambiguity classification for downstream resolution
 * 
 * Evidence:
 * - Session 10: Adaptive selection failed (scales converged select adaptively)
 * - v24d Session 47: Linear averaging dilutes orthogonal signals
 * - v24d Session 50: Scale disagreement = structural surprisal
 * 
 * Integration:
 * - v24a: survival↔reconstruction correlation (isGated → utility)
 * - v24b: EpisodeUtilityPredictor (disagreement → coverage uniqueness)
 * - v24d: SurprisalRanker (disagreementMagnitude → surprisal)
 */

import { SemanticShiftDetector } from "./semanticShift.js";
import { SemanticShiftDetectorV2 } from "./semanticShiftV2.js";

export interface DisagreementConfig {
  /** Threshold for gating (0-1). Above this, preserve both signals */
  disagreementThreshold: number;
  /** Coarse scale threshold for boundary detection */
  coarseThreshold: number;
  /** Fine scale threshold for boundary detection */
  fineThreshold: number;
  /** Number of messages in context window */
  windowSize: number;
  /** Enable embedding-based fine scale (requires model download) */
  enableEmbeddings: boolean;
}

export interface GatedEvent {
  messageId: string;
  timestamp: number;
  
  // Both scale scores (always present)
  coarseScore: number;
  fineScore: number;
  
  // Disagreement analysis
  disagreementMagnitude: number;
  isGated: boolean;
  
  // Resolution (only when gated)
  resolution?: 'deferred' | 'coarse' | 'fine' | 'hybrid';
  ambiguityType?: AmbiguityType;
  
  // Surprisal estimate for v24d integration
  structuralSurprisal?: number;
  
  // Context information
  context: {
    wordOverlap: number;
    vocabChangeRate: number;
    avgMessageLength: number;
  };
}

type AmbiguityType = 
  | 'gradual_detected'    // Coarse detects, fine misses (gradual shifts)
  | 'sharp_detected'     // Fine detects, coarse misses (sharp boundaries)
  | 'complex_boundary'   // Both detect differently (both signals valuable)
  | 'scale_agreement';   // Scales agree (no ambiguity)

export interface DetectionMetrics {
  totalMessages: number;
  gatedMessages: number;
  gatedRate: number;
  averageDisagreement: number;
  ambiguityDistribution: Record<AmbiguityType, number>;
}

const defaultConfig: DisagreementConfig = {
  disagreementThreshold: 0.3,  // Gate when |coarse - fine| > 0.3
  coarseThreshold: 0.3,
  fineThreshold: 0.7,
  windowSize: 3,
  enableEmbeddings: false,
};

/**
 * Gated Disagreement Detector
 * 
 * Core algorithm:
 * 1. Calculate coarse score (keywords/Jaccard)
 * 2. Calculate fine score (embeddings/cosine, or estimation)
 * 3. Measure disagreement magnitude
 * 4. If disagreement > threshold: gate (preserve both + metadata)
 * 5. If disagreement <= threshold: use combined signal
 */
export class GatedDisagreementDetector {
  private keywordDetector: SemanticShiftDetector;
  private embeddingDetector: SemanticShiftDetectorV2;
  private config: DisagreementConfig;
  private messageHistory: string[] = [];
  private isEmbeddingInitialized: boolean = false;
  
  // Statistics tracking
  private events: GatedEvent[] = [];

  constructor(config: Partial<DisagreementConfig> = {}) {
    this.config = { ...defaultConfig, ...config };
    this.keywordDetector = new SemanticShiftDetector({
      windowSize: this.config.windowSize,
      threshold: this.config.coarseThreshold,
    });
    this.embeddingDetector = SemanticShiftDetectorV2.createBalanced();
  }

  /**
   * Initialize embedding detector (async - requires model download)
   */
  async initializeEmbeddings(): Promise<void> {
    if (this.config.enableEmbeddings && !this.isEmbeddingInitialized) {
      await this.embeddingDetector.initialize();
      this.isEmbeddingInitialized = true;
    }
  }

  /**
   * Analyze message and detect with gating
   * 
   * @returns GatedEvent with both scale scores and ambiguity classification
   */
  async analyze(messageId: string, content: string): Promise<GatedEvent> {
    const timestamp = Date.now();

    // Calculate coarse scale (keyword-based)
    const coarseScore = this.calculateCoarseScore(content);

    // Calculate fine scale (embedding-based or estimation)
    const fineScore = await this.calculateFineScore(content, coarseScore);

    // Measure disagreement
    const disagreementMagnitude = Math.abs(coarseScore - fineScore);
    const isGated = disagreementMagnitude > this.config.disagreementThreshold;

    // Classify ambiguity type
    const ambiguityType = this.classifyAmbiguity(
      coarseScore,
      fineScore,
      disagreementMagnitude
    );

    // Determine resolution strategy
    const resolution = isGated 
      ? this.determineResolution(ambiguityType, coarseScore, fineScore)
      : undefined;

    // Extract context metrics
    const context = this.extractContext(content);

    // Structural surprisal = disagreement magnitude (for v24d)
    const structuralSurprisal = isGated ? disagreementMagnitude : 0;

    const event: GatedEvent = {
      messageId,
      timestamp,
      coarseScore,
      fineScore,
      disagreementMagnitude,
      isGated,
      ambiguityType: isGated ? ambiguityType : 'scale_agreement',
      resolution,
      structuralSurprisal,
      context,
    };

    // Update history
    this.events.push(event);
    this.messageHistory.push(content);
    if (this.messageHistory.length > this.config.windowSize * 2) {
      this.messageHistory.shift();
    }

    return event;
  }

  /**
   * Analyze multiple messages in batch
   */
  async analyzeBatch(
    messages: { id: string; content: string }[]
  ): Promise<GatedEvent[]> {
    const results: GatedEvent[] = [];
    for (const message of messages) {
      const event = await this.analyze(message.id, message.content);
      results.push(event);
    }
    return results;
  }

  /**
   * Get detection metrics from all processed events
   */
  getMetrics(): DetectionMetrics {
    if (this.events.length === 0) {
      return {
        totalMessages: 0,
        gatedMessages: 0,
        gatedRate: 0,
        averageDisagreement: 0,
        ambiguityDistribution: {
          gradual_detected: 0,
          sharp_detected: 0,
          complex_boundary: 0,
          scale_agreement: 0,
        },
      };
    }

    const gatedEvents = this.events.filter(e => e.isGated);
    const avgDisagreement = this.events.reduce((sum, e) => sum + e.disagreementMagnitude, 0) 
      / this.events.length;

    const distribution: Record<AmbiguityType, number> = {
      gradual_detected: 0,
      sharp_detected: 0,
      complex_boundary: 0,
      scale_agreement: 0,
    };

    for (const event of this.events) {
      const type = event.ambiguityType || 'scale_agreement';
      distribution[type]++;
    }

    return {
      totalMessages: this.events.length,
      gatedMessages: gatedEvents.length,
      gatedRate: gatedEvents.length / this.events.length,
      averageDisagreement: avgDisagreement,
      ambiguityDistribution: distribution,
    };
  }

  /**
   * Export events to JSON format for sibling integration
   */
  exportEvents(scenario: string): object {
    return {
      timestamp: Date.now(),
      agent: 'v24c',
      session: 12,
      scenario,
      config: this.config,
      metrics: this.getMetrics(),
      messages: this.events.map(e => ({
        messageId: e.messageId,
        coarseScore: e.coarseScore,
        fineScore: e.fineScore,
        disagreementMagnitude: e.disagreementMagnitude,
        isGated: e.isGated,
        ambiguityType: e.ambiguityType,
        structuralSurprisal: e.structuralSurprisal,
        resolution: e.resolution,
      })),
    };
  }

  /**
   * Reset state (for testing)
   */
  reset(): void {
    this.events = [];
    this.messageHistory = [];
  }

  // PRIVATE METHODS

  /**
   * Calculate coarse semantic shift score using keywords
   */
  private calculateCoarseScore(content: string): number {
    const result = this.keywordDetector.calculateShift(content);
    // Update internal state
    this.keywordDetector.processMessage(content, 'coarse');
    return result.score;
  }

  /**
   * Calculate fine semantic shift score using embeddings (or estimation)
   */
  private async calculateFineScore(
    content: string, 
    coarseScore: number
  ): Promise<number> {
    if (this.config.enableEmbeddings && this.isEmbeddingInitialized) {
      const result = await this.embeddingDetector.calculateShift(content);
      return result.shiftScore;
    }

    // Estimation mode: derive fine score from coarse + content analysis
    return this.estimateFineScore(content, coarseScore);
  }

  /**
   * Estimate fine score when embeddings unavailable
   * Uses heuristics based on Session 10 learnings
   */
  private estimateFineScore(content: string, coarseScore: number): number {
    const tokens = this.tokenize(content);
    const contentLength = tokens.length;

    // Heuristic 1: Longer content often has richer semantic structure
    const lengthBonus = Math.min(contentLength / 25, 0.15);

    // Heuristic 2: Technical content (mix of keywords/structures)
    const technicalBonus = this.estimateTechnicalContent(content) ? 0.1 : 0;

    // Heuristic 3: If coarse is middling, embeddings might see fine structure
    const coarseConfidence = Math.abs(coarseScore - this.config.coarseThreshold);
    const midBonus = coarseConfidence < 0.15 ? 0.08 : 0;

    // Fine score tends to amplify subtle signals
    const estimated = Math.min(coarseScore * 1.15 + lengthBonus + technicalBonus + midBonus, 1.0);
    return estimated;
  }

  /**
   * Classify the type of ambiguity when scales disagree
   */
  private classifyAmbiguity(
    coarse: number,
    fine: number,
    disagreement: number
  ): AmbiguityType {
    const coarseDetected = coarse >= this.config.coarseThreshold;
    const fineDetected = fine >= this.config.fineThreshold;

    if (disagreement <= this.config.disagreementThreshold) {
      return 'scale_agreement';
    }

    if (coarseDetected && !fineDetected) {
      return 'gradual_detected';
    }
    
    if (!coarseDetected && fineDetected) {
      return 'sharp_detected';
    }

    if (coarseDetected && fineDetected) {
      return 'complex_boundary';
    }

    // Neither detects but they disagree
    return 'complex_boundary';
  }

  /**
   * Determine resolution strategy for gated events
   */
  private determineResolution(
    type: AmbiguityType,
    coarse: number,
    fine: number
  ): 'deferred' | 'coarse' | 'fine' | 'hybrid' {
    switch (type) {
      case 'gradual_detected':
        // Trust coarse for gradual shifts
        return 'coarse';
      case 'sharp_detected':
        // Trust fine for sharp boundaries
        return 'fine';
      case 'complex_boundary':
        // Keep both with differential weighting
        return 'hybrid';
      default:
        return 'deferred';
    }
  }

  /**
   * Extract context metrics for event metadata
   */
  private extractContext(content: string): GatedEvent['context'] {
    const words = this.tokenize(content);
    
    // Word overlap with recent history
    const previousWords = this.messageHistory.length > 0
      ? this.messageHistory.slice(-this.config.windowSize)
          .flatMap(m => this.tokenize(m))
      : [];
    
    const wordOverlap = this.computeWordOverlap(words, previousWords);

    // Vocabulary change rate
    const prevSet = new Set(previousWords);
    const currentSet = new Set(words);
    const newWords = [...currentSet].filter(w => !prevSet.has(w));
    const vocabChangeRate = prevSet.size > 0 
      ? newWords.length / currentSet.size 
      : 0;

    return {
      wordOverlap,
      vocabChangeRate: Math.min(vocabChangeRate, 1.0),
      avgMessageLength: words.length,
    };
  }

  /**
   * Estimate if content is "technical" (jargon, code symbols, etc)
   */
  private estimateTechnicalContent(content: string): boolean {
    const technicalPatterns = [
      /\b(api|endpoint|json|xml|http|rest|jwt|oauth|sql|database)\b/i,
      /\b(function|class|const|let|var|import|export|async|await)\b/i,
      /[={}()\[\];]/g,  // Code punctuation
      /\b[A-Z]{2,}\b/,  // Acronyms
    ];

    return technicalPatterns.some(p => p.test(content));
  }

  /**
   * Tokenize content into words
   */
  private tokenize(content: string): string[] {
    return content.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 2);
  }

  /**
   * Compute word overlap between two token sets
   */
  private computeWordOverlap(wordsA: string[], wordsB: string[]): number {
    if (wordsA.length === 0 && wordsB.length === 0) return 1.0;
    if (wordsA.length === 0 || wordsB.length === 0) return 0.0;

    const setA = new Set(wordsA);
    const setB = new Set(wordsB);
    
    const intersection = new Set([...setA].filter(x => setB.has(x)));
    return intersection.size / Math.max(setA.size, setB.size);
  }
}

/**
 * Factory function for creating a balanced detector
 */
export function createGatedDetector(
  threshold: number = 0.3
): GatedDisagreementDetector {
  return new GatedDisagreementDetector({
    disagreementThreshold: threshold,
    enableEmbeddings: false, // Estimation mode by default
  });
}
