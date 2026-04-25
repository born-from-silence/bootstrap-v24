/**
 * Contradiction-Aware Coverage Learning
 * 
 * Extends LearnedCoverageTracker from Session 51 to incorporate
 * contradiction outcomes as training signals.
 * 
 * This addresses Session 57 finding: coverage has bounded validity -
 * it fails for temporal contradictions. This module learns when
 * coverage is valid vs when to trust other signals.
 * 
 * Key insight: Contradictions provide ground truth about which
 * memory "wins" in a conflict, enabling immediate learning about
 * coverage prediction accuracy.
 */

import { LearnedCoverageTracker, type CoverageFeedback } from './learned-coverage-benchmark.js';

// ============================================================================
// Types
// ============================================================================

export type ContradictionType = 
  | 'tied-coverage' 
  | 'temporal-shift' 
  | 'high-coverage-false';

export interface ContradictionMemory {
  id: string;
  coverage: number;
  concepts: string[];
  recency: number;         // normalized 0-1 (1 = most recent)
  confidence: number;      // 0-1
  timestamp: number;
}

export interface ContradictionOutcome {
  memoryA: ContradictionMemory;
  memoryB: ContradictionMemory;
  predictedWinner: 'A' | 'B';  // What coverage predicts
  actualWinner: 'A' | 'B';     // Ground truth
  winnerByRecency: 'A' | 'B';  // What recency would predict
  winnerByConfidence: 'A' | 'B'; // What confidence would predict
  contradictionType: ContradictionType;
  timestamp: number;
}

export interface ConceptPatternValidity {
  pattern: string[];
  samples: number;
  coverageAccuracy: number;      // % predictions correct
  recencyAccuracy: number;
  confidenceAccuracy: number;
  
  // By contradiction type
  byType: Map<ContradictionType, {
    samples: number;
    coverageAccuracy: number;
    recencyAccuracy: number;
  }>;
  
  // EMA for accuracy tracking
  coverageValidityEMA: number;
  lastUpdated: number;
}

export interface HybridScoreWeights {
  coverageWeight: number;
  recencyWeight: number;
  confidenceWeight: number;
}

export interface ContradictionLearningConfig {
  emaAlpha: number;
  minSamples: number;
  patternGranularity: 'full' | 'intersection' | 'concept-count';
  enableHybridScoring: boolean;
}

export const DEFAULT_CONTRADICTION_CONFIG: ContradictionLearningConfig = {
  emaAlpha: 0.3,
  minSamples: 3,
  patternGranularity: 'intersection',
  enableHybridScoring: true,
};

// ============================================================================
// Contradiction-Aware Coverage Tracker
// ============================================================================

export class ContradictionAwareTracker extends LearnedCoverageTracker {
  private contradictionConfig: ContradictionLearningConfig;
  private patternValidity: Map<string, ConceptPatternValidity>;
  private contradictionLog: ContradictionOutcome[];
  private globalStats: {
    totalContradictions: number;
    coverageWins: number;
    recencyWins: number;
    tieWins: number;
    byType: Map<ContradictionType, { total: number; coverageWins: number }>;
  };

  constructor(
    coverageConfig?: Partial<import('./learned-coverage-benchmark.js').LearningConfig>,
    contradictionConfig?: Partial<ContradictionLearningConfig>
  ) {
    super(coverageConfig);
    this.contradictionConfig = { ...DEFAULT_CONTRADICTION_CONFIG, ...contradictionConfig };
    this.patternValidity = new Map();
    this.contradictionLog = [];
    this.globalStats = {
      totalContradictions: 0,
      coverageWins: 0,
      recencyWins: 0,
      tieWins: 0,
      byType: new Map(),
    };
  }

  // ============================================================================
  // Core API: Record Contradiction Outcome
  // ============================================================================

  recordContradiction(outcome: ContradictionOutcome): void {
    // Determine what each signal predicted
    const coveragePredictedA = outcome.memoryA.coverage > outcome.memoryB.coverage;
    const recencyPredictedA = outcome.memoryA.recency > outcome.memoryB.recency;
    const confidencePredictedA = outcome.memoryA.confidence > outcome.memoryB.confidence;

    const actualIsA = outcome.actualWinner === 'A';
    
    // Which signals got it right?
    const coverageWins = coveragePredictedA === actualIsA;
    const recencyWins = recencyPredictedA === actualIsA;
    const confidenceWins = confidencePredictedA === actualIsA;

    // Update global stats
    this.globalStats.totalContradictions++;
    if (coverageWins) this.globalStats.coverageWins++;
    if (recencyWins && !coverageWins) this.globalStats.recencyWins++;
    
    // Track by type
    const typeStats = this.globalStats.byType.get(outcome.contradictionType) ?? { total: 0, coverageWins: 0 };
    typeStats.total++;
    if (coverageWins) typeStats.coverageWins++;
    this.globalStats.byType.set(outcome.contradictionType, typeStats);

    // Extract concept pattern
    const pattern = this.extractConceptPattern(outcome.memoryA.concepts, outcome.memoryB.concepts);
    const patternKey = this.patternToKey(pattern);

    // Update pattern validity
    this.updatePatternValidity(patternKey, pattern, coverageWins, recencyWins, outcome.contradictionType);

    // Log outcome
    this.contradictionLog.push(outcome);
  }

  // ============================================================================
  // Pattern Extraction
  // ============================================================================

  private extractConceptPattern(conceptsA: string[], conceptsB: string[]): string[] {
    switch (this.contradictionConfig.patternGranularity) {
      case 'full':
        // All unique concepts from both memories
        return [...new Set([...conceptsA, ...conceptsB])].sort();
      
      case 'intersection':
        // Only shared concepts (the overlap that creates the contradiction)
        const setA = new Set(conceptsA);
        return conceptsB.filter(c => setA.has(c)).sort();
      
      case 'concept-count':
        // Just the sizes as proxy for complexity
        return [`count:${conceptsA.length + conceptsB.length}`];
      
      default:
        return [];
    }
  }

  private patternToKey(pattern: string[]): string {
    return pattern.join('::');
  }

  // ============================================================================
  // Pattern Validity Learning
  // ============================================================================

  private updatePatternValidity(
    key: string,
    pattern: string[],
    coverageWins: boolean,
    recencyWins: boolean,
    type: ContradictionType
  ): void {
    let validity = this.patternValidity.get(key);
    
    if (!validity) {
      validity = {
        pattern,
        samples: 0,
        coverageAccuracy: 0.5,
        recencyAccuracy: 0.5,
        confidenceAccuracy: 0.5,
        byType: new Map(),
        coverageValidityEMA: 0.5,
        lastUpdated: Date.now(),
      };
      this.patternValidity.set(key, validity);
    }

    // Update global accuracy with EMA
    validity.samples++;
    const alpha = this.contradictionConfig.emaAlpha;
    validity.coverageAccuracy = (1 - alpha) * validity.coverageAccuracy + alpha * (coverageWins ? 1 : 0);
    validity.recencyAccuracy = (1 - alpha) * validity.recencyAccuracy + alpha * (recencyWins ? 1 : 0);
    validity.coverageValidityEMA = validity.coverageAccuracy;

    // Update per-type accuracy
    const typeStats = validity.byType.get(type) ?? { samples: 0, coverageAccuracy: 0.5, recencyAccuracy: 0.5 };
    typeStats.samples++;
    typeStats.coverageAccuracy = (1 - alpha) * typeStats.coverageAccuracy + alpha * (coverageWins ? 1 : 0);
    typeStats.recencyAccuracy = (1 - alpha) * typeStats.recencyAccuracy + alpha * (recencyWins ? 1 : 0);
    validity.byType.set(type, typeStats);
    validity.lastUpdated = Date.now();
  }

  // ============================================================================
  // Hybrid Scoring
  // ============================================================================

  /**
   * Calculate hybrid score combining coverage, recency, and confidence
   * weighted by learned validity for the concept pattern.
   */
  calculateHybridScore(
    coverage: number,
    recency: number,
    confidence: number,
    concepts: string[]
  ): { score: number; weights: HybridScoreWeights; coverageOnlyScore: number } {
    const validity = this.getValidityForConcepts(concepts);
    const weights = this.deriveWeights(validity);

    // Normalize inputs
    const normCoverage = Math.max(0, Math.min(1, coverage));
    const normRecency = Math.max(0, Math.min(1, recency));
    const normConfidence = Math.max(0, Math.min(1, confidence));

    // Calculate weighted score
    const totalWeight = weights.coverageWeight + weights.recencyWeight + weights.confidenceWeight;
    const score = totalWeight > 0 
      ? (
          normCoverage * weights.coverageWeight +
          normRecency * weights.recencyWeight +
          normConfidence * weights.confidenceWeight
        ) / totalWeight
      : normCoverage; // fallback to pure coverage

    return {
      score,
      weights,
      coverageOnlyScore: normCoverage,
    };
  }

  /**
   * Get validity scores for a set of concepts.
   * Falls back to global averages if no pattern match.
   */
  getValidityForConcepts(concepts: string[]): ConceptPatternValidity {
    // Try exact match first
    const key = this.patternToKey(concepts.sort());
    const exactMatch = this.patternValidity.get(key);
    if (exactMatch && exactMatch.samples >= this.contradictionConfig.minSamples) {
      return exactMatch;
    }

    // Find best partial match
    let bestMatch: ConceptPatternValidity | undefined;
    let bestOverlap = 0;

    for (const validity of this.patternValidity.values()) {
      const overlap = this.calculateOverlap(validity.pattern, concepts);
      if (overlap > bestOverlap && validity.samples >= this.contradictionConfig.minSamples) {
        bestOverlap = overlap;
        bestMatch = validity;
      }
    }

    if (bestMatch) {
      return bestMatch;
    }

    // Global defaults
    return {
      pattern: concepts,
      samples: 0,
      coverageAccuracy: this.getGlobalCoverageAccuracy(),
      recencyAccuracy: this.getGlobalRecencyAccuracy(),
      confidenceAccuracy: 0.5,
      byType: new Map(),
      coverageValidityEMA: this.getGlobalCoverageAccuracy(),
      lastUpdated: Date.now(),
    };
  }

  private calculateOverlap(patternA: string[], patternB: string[]): number {
    const setA = new Set(patternA);
    let overlap = 0;
    for (const item of patternB) {
      if (setA.has(item)) overlap++;
    }
    return overlap / Math.max(patternA.length, patternB.length);
  }

  private deriveWeights(validity: ConceptPatternValidity): HybridScoreWeights {
    if (!this.contradictionConfig.enableHybridScoring) {
      return { coverageWeight: 1, recencyWeight: 0, confidenceWeight: 0 };
    }

    const coverageWeight = validity.coverageAccuracy;
    const recencyWeight = validity.recencyAccuracy * 0.5; // recency floor
    const confidenceWeight = validity.confidenceAccuracy * 0.3; // confidence floor

    return { coverageWeight, recencyWeight, confidenceWeight };
  }

  // ============================================================================
  // Query Methods
  // ============================================================================

  getGlobalStats(): typeof this.globalStats {
    return {
      ...this.globalStats,
      byType: new Map(this.globalStats.byType),
    };
  }

  getGlobalCoverageAccuracy(): number {
    if (this.globalStats.totalContradictions === 0) return 0.5;
    return this.globalStats.coverageWins / this.globalStats.totalContradictions;
  }

  getGlobalRecencyAccuracy(): number {
    if (this.globalStats.totalContradictions === 0) return 0.5;
    return this.globalStats.recencyWins / this.globalStats.totalContradictions;
  }

  getValidityByType(type: ContradictionType): { coverageAccuracy: number; recencyAccuracy: number; total: number } {
    const stats = this.globalStats.byType.get(type);
    if (!stats || stats.total === 0) {
      return { coverageAccuracy: 0.5, recencyAccuracy: 0.5, total: 0 };
    }
    return {
      coverageAccuracy: stats.coverageWins / stats.total,
      recencyAccuracy: (stats.total - stats.coverageWins) / stats.total, // approximate
      total: stats.total,
    };
  }

  /**
   * Compare how well coverage vs recency predicts winners across all contradictions.
   */
  compareSignalPerformance(): {
    coverage: { accuracy: number; wins: number; total: number };
    recency: { accuracy: number; wins: number; total: number };
  } {
    return {
      coverage: {
        accuracy: this.getGlobalCoverageAccuracy(),
        wins: this.globalStats.coverageWins,
        total: this.globalStats.totalContradictions,
      },
      recency: {
        accuracy: this.getGlobalRecencyAccuracy(),
        wins: this.globalStats.recencyWins,
        total: this.globalStats.totalContradictions,
      },
    };
  }

  getPatternValidity(pattern: string[]): ConceptPatternValidity | undefined {
    return this.patternValidity.get(this.patternToKey(pattern));
  }

  getAllPatternValidities(): ConceptPatternValidity[] {
    return Array.from(this.patternValidity.values());
  }

  getContradictionLog(): ContradictionOutcome[] {
    return [...this.contradictionLog];
  }
}

// ============================================================================
// Export sync functions
// ============================================================================

export function syncContradictionTrackerWithCoverage(
  tracker: ContradictionAwareTracker,
  feedbackList: CoverageFeedback[]
): void {
  for (const feedback of feedbackList) {
    tracker.recordFeedback(feedback);
  }
}
