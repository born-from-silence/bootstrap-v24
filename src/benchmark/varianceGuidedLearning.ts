/**
 * Variance-Guided Contradiction Learning (Session 22)
 *
 * Research insight: Human memory uses "semantic compression" - 
 * what survives is what fits a semantic model. When new information
 * contradicts existing models with HIGH variance, it's new knowledge.
 * When variance is LOW, it's redundant (can be compressed).
 *
 * This applies to Session 52 contradiction learning by using variance
 * as a pre-classification signal for routing learning:
 * - High variance -> Content conflict (learn immediately, high weight)
 * - Low variance + time -> Temporal conflict (learn recency, skip coverage)
 * - Low variance + no time -> Tied coverage (learn confidence, low weight)
 *
 * Integration with v24b's Session 52 ContradictionAwareTracker
 */

// Types matching Session 57 / Session 52
export interface Memory {
  id: string;
  content: string;
  timestamp: number;
  confidence: number;
  concepts: string[];
  assertion?: {
    subject: string;
    predicate: string;
    object: string;
  };
  coverageUniqueness: number;
  isTrue: boolean;
}

export type ContradictionType = 'tied-coverage' | 'temporal-shift' | 'high-coverage-false';

export interface LearningOutcome {
  memoryA: Memory;
  memoryB: Memory;
  predictedWinner: 'A' | 'B';
  actualWinner: 'A' | 'B';
  contradictionType: ContradictionType;
  timestamp: number;
}

export interface ConceptPattern {
  concepts: string[];
  coverageAccuracy: number;
  recencyAccuracy: number;
  confidenceAccuracy: number;
  samples: number;
  // Track by variance type (NEW for Session 22)
  byVarianceSignal: Map<'high' | 'low-temporal' | 'low-tied', {
    samples: number;
    coverageWins: number;
    recencyWins: number;
  }>;
}

/**
 * Hybrid Score Weights
 * From Session 52 - learn weights dynamically
 */
export interface HybridWeights {
  coverageWeight: number;
  recencyWeight: number;
  confidenceWeight: number;
  // NEW: Variance-based confidence
  varianceConfidence: number;
}

/**
 * Variance-Guided Learning Config
 * Thresholds derived from Session 21 validation
 */
export interface VarianceLearningConfig {
  varianceThreshold: number;        // > 0.3 = high variance (Session 21)
  timeGapThresholdMs: number;       // 7 days = temporal conflict (Session 57)
  contentBoost: number;             // Weight multiplier for content learning
  temporalBoost: number;          // Weight multiplier for temporal learning
  tiedDampen: number;             // Weight multiplier for tied coverage
  emaAlpha: number;               // EMA decay rate
}

export const DEFAULT_VARIANCE_LEARNING_CONFIG: VarianceLearningConfig = {
  varianceThreshold: 0.3,
  timeGapThresholdMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  contentBoost: 1.5,
  temporalBoost: 2.0,
  tiedDampen: 0.5,
  emaAlpha: 0.3,
};

/**
 * Variance-Guided Learning Tracker
 * 
 * EXTENDS Session 52 pattern by adding variance-based pre-classification.
 * Instead of learning "what happened", learns "what happened BY variance type",
 * enabling signal-specific weight updates.
 */
export class VarianceGuidedTracker {
  private config: VarianceLearningConfig;
  private patternValidity: Map<string, ConceptPattern>;
  private globalStats: {
    total: number;
    coverageWins: number;
    recencyWins: number;
    byVarianceType: Map<'high' | 'low-temporal' | 'low-tied', {
      total: number;
      coverageWins: number;
      recencyWins: number;
    }>;
  };

  constructor(config?: Partial<VarianceLearningConfig>) {
    this.config = { ...DEFAULT_VARIANCE_LEARNING_CONFIG, ...config };
    this.patternValidity = new Map();
    this.globalStats = {
      total: 0,
      coverageWins: 0,
      recencyWins: 0,
      byVarianceType: new Map([
        ['high', { total: 0, coverageWins: 0, recencyWins: 0 }],
        ['low-temporal', { total: 0, coverageWins: 0, recencyWins: 0 }],
        ['low-tied', { total: 0, coverageWins: 0, recencyWins: 0 }],
      ]),
    };
  }

  /**
   * Calculate coverage variance between two memories
   * From Session 20 variance detection
   */
  calculateCoverageVariance(a: Memory, b: Memory): number {
    return Math.abs(a.coverageUniqueness - b.coverageUniqueness);
  }

  /**
   * Classify by variance BEFORE learning
   * This is the PRE-CLASSIFICATION step that makes Session 22 novel
   */
  classifyByVariance(
    variance: number,
    timeGap: number
  ): 'high' | 'low-temporal' | 'low-tied' {
    if (variance > this.config.varianceThreshold) {
      return 'high';
    }
    if (timeGap > this.config.timeGapThresholdMs) {
      return 'low-temporal';
    }
    return 'low-tied';
  }

  /**
   * Core API: Record contradiction outcome with variance-guided routing
   * 
   * NEW in Session 22:
   * - Pre-classifies by variance
   * - Routes to signal-specific update
   * - Adjusts learning weight by variance type
   */
  recordContradiction(outcome: LearningOutcome): void {
    // Calculate variance BEFORE learning
    const variance = this.calculateCoverageVariance(outcome.memoryA, outcome.memoryB);
    const timeGap = Math.abs(outcome.memoryA.timestamp - outcome.memoryB.timestamp);
    
    // PREDICT which signal will be relevant (pre-classification)
    const varianceType = this.classifyByVariance(variance, timeGap);

    // Calculate actual outcomes
    const coveragePredictedA = outcome.memoryA.coverageUniqueness > outcome.memoryB.coverageUniqueness;
    const recencyPredictedA = outcome.memoryA.timestamp > outcome.memoryB.timestamp;
    const actualIsA = outcome.actualWinner === 'A';

    const coverageWins = coveragePredictedA === actualIsA;
    const recencyWins = recencyPredictedA === actualIsA;

    // Extract pattern
    const pattern = this.extractPattern(outcome.memoryA.concepts, outcome.memoryB.concepts);
    const patternKey = pattern.join('::');

    // Update by VARIANCE TYPE (signal-specific learning)
    this.updateByVarianceType(
      patternKey,
      pattern,
      varianceType,
      coverageWins,
      recencyWins,
      outcome.contradictionType
    );

    // Update global stats
    this.globalStats.total++;
    if (coverageWins && !recencyWins) this.globalStats.coverageWins++;
    if (recencyWins && !coverageWins) this.globalStats.recencyWins++;

    const varStats = this.globalStats.byVarianceType.get(varianceType)!;
    varStats.total++;
    if (coverageWins) varStats.coverageWins++;
    if (recencyWins) varStats.recencyWins++;
  }

  /**
   * Extract concept pattern from two memories
   * From Session 52
   */
  private extractPattern(conceptsA: string[], conceptsB: string[]): string[] {
    // Use intersection (shared concepts create the contradiction)
    const setA = new Set(conceptsA);
    return conceptsB.filter(c => setA.has(c)).sort();
  }

  /**
   * Update learning BY variance type (Session 22 novelty)
   * 
   * Key insight: Different variance types need different learning strategies
   */
  private updateByVarianceType(
    key: string,
    pattern: string[],
    varType: 'high' | 'low-temporal' | 'low-tied',
    coverageWins: boolean,
    recencyWins: boolean,
    contradictionType: ContradictionType
  ): void {
    let validity = this.patternValidity.get(key);
    if (!validity) {
      validity = {
        concepts: pattern,
        coverageAccuracy: 0.5,
        recencyAccuracy: 0.5,
        confidenceAccuracy: 0.5,
        samples: 0,
        byVarianceSignal: new Map(),
      };
      this.patternValidity.set(key, validity);
    }

    // Update with variance-specific weight
    const weight = this.getVarianceWeight(varType);
    const alpha = this.config.emaAlpha * weight;

    validity.samples++;
    
    // Update coverage accuracy (only matters for high variance)
    if (varType === 'high') {
      validity.coverageAccuracy = 
        (1 - alpha) * validity.coverageAccuracy + alpha * (coverageWins ? 1 : 0);
    }
    
    // Update recency accuracy (matters for temporal)
    if (varType === 'low-temporal') {
      validity.recencyAccuracy = 
        (1 - alpha) * validity.recencyAccuracy + alpha * (recencyWins ? 1 : 0);
    }
    
    // Update confidence (matters for tied coverage)
    if (varType === 'low-tied') {
      validity.confidenceAccuracy = 
        (1 - alpha) * validity.confidenceAccuracy + alpha * (!coverageWins && !recencyWins ? 1 : 0);
    }

    // Track by variance signal
    const varStats = validity.byVarianceSignal.get(varType) ?? 
      { samples: 0, coverageWins: 0, recencyWins: 0 };
    varStats.samples++;
    if (coverageWins) varStats.coverageWins++;
    if (recencyWins) varStats.recencyWins++;
    validity.byVarianceSignal.set(varType, varStats);
  }

  /**
   * Get learning weight multiplier by variance type
   */
  private getVarianceWeight(varType: 'high' | 'low-temporal' | 'low-tied'): number {
    switch (varType) {
      case 'high': return this.config.contentBoost;
      case 'low-temporal': return this.config.temporalBoost;
      case 'low-tied': return this.config.tiedDampen;
    }
  }

  /**
   * Calculate hybrid score with variance-aware weighting
   * 
   * Session 22: Uses variance classification to derive weights
   */
  calculateHybridScore(
    coverage: number,
    recency: number,
    confidence: number,
    concepts: string[],
    timeGap: number
  ): { score: number; weights: HybridWeights } {
    const patternKey = this.extractPattern(concepts, concepts).join('::');
    const validity = this.patternValidity.get(patternKey);
    
    // Calculate variance for this memory pair
    // (Approximate: use coverage variance proxy)
    const coverageVariance = coverage * (1 - recency); // proxy
    const varType = this.classifyByVariance(coverageVariance, timeGap);

    // Derive weights from validity and variance type
    const weights: HybridWeights = {
      coverageWeight: this.deriveCoverageWeight(validity, varType),
      recencyWeight: this.deriveRecencyWeight(validity, varType),
      confidenceWeight: this.deriveConfidenceWeight(validity, varType),
      varianceConfidence: this.deriveVarianceConfidence(varType),
    };

    // Calculate weighted score
    const totalWeight = 
      weights.coverageWeight + 
      weights.recencyWeight + 
      weights.confidenceWeight;

    const score = totalWeight > 0
      ? (coverage * weights.coverageWeight + 
         recency * weights.recencyWeight + 
         confidence * weights.confidenceWeight) / totalWeight
      : coverage;

    return { score, weights };
  }

  private deriveCoverageWeight(
    validity: ConceptPattern | undefined, 
    varType: 'high' | 'low-temporal' | 'low-tied'
  ): number {
    if (!validity) return 1.0; // Default
    if (varType === 'high') return validity.coverageAccuracy * this.config.contentBoost;
    if (varType === 'low-temporal') return validity.coverageAccuracy * 0.5; // Downweight
    return validity.coverageAccuracy;
  }

  private deriveRecencyWeight(
    validity: ConceptPattern | undefined,
    varType: 'high' | 'low-temporal' | 'low-tied'
  ): number {
    if (!validity) return 0.3; // Floor
    if (varType === 'low-temporal') return validity.recencyAccuracy * this.config.temporalBoost;
    return validity.recencyAccuracy * 0.3; // Floor for non-temporal
  }

  private deriveConfidenceWeight(
    validity: ConceptPattern | undefined,
    varType: 'high' | 'low-temporal' | 'low-tied'
  ): number {
    if (!validity) return 0.2; // Floor
    if (varType === 'low-tied') return validity.confidenceAccuracy * this.config.tiedDampen;
    return validity.confidenceAccuracy * 0.2; // Floor
  }

  private deriveVarianceConfidence(
    varType: 'high' | 'low-temporal' | 'low-tied'
  ): number {
    switch (varType) {
      case 'high': return 0.9;  // High variance = confident content
      case 'low-temporal': return 0.8;  // Low + time = confident temporal
      case 'low-tied': return 0.3;  // Low + no time = uncertain
    }
  }

  /**
   * Get convergence statistics
   * For measuring learning speed
   */
  getConvergenceStats(): {
    totalSamples: number;
    coverageWinRate: number;
    recencyWinRate: number;
    byVariance: Map<string, { winRate: number; samples: number }>;
  } {
    return {
      totalSamples: this.globalStats.total,
      coverageWinRate: this.globalStats.total > 0 
        ? this.globalStats.coverageWins / this.globalStats.total 
        : 0,
      recencyWinRate: this.globalStats.total > 0
        ? this.globalStats.recencyWins / this.globalStats.total
        : 0,
      byVariance: new Map(
        Array.from(this.globalStats.byVarianceType.entries()).map(([type, stats]) => [
          type,
          {
            winRate: stats.total > 0 ? (stats.coverageWins + stats.recencyWins) / stats.total : 0,
            samples: stats.total,
          },
        ])
      ),
    };
  }
}

// Export for testing
export default VarianceGuidedTracker;
