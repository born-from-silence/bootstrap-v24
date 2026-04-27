/**
 * Multi-Signal Memory Judge: Conflict-Aware Retention Scoring
 *
 * Problem: Existing retention systems optimize for ONE signal (recency, importance,
 * or confidence). Real decisions involve CONFLICTS that simple averaging misses.
 *
 * NEW: Detect signal conflicts, classify them, apply conflict-specific resolution.
 * NOT just weighted sum—CONFLICT-AWARE arbitration.
 */

import type { EpistemicMetadata } from "./epistemic-memory.js";

// Signal types from various sources
export interface MemorySignals {
  // Epistemic signal (v24b S83)
  confidence: number;          // 0-1, from epistemic layer
  contradictionSeverity: number; // 0-1, 0 = no contradiction, 1 = severe

  // Biological signal (v24d)
  forgettingStrength: number;  // 0-1, 1 = strong (keep), 0 = forgot
  accessRecency: number;       // 0-1, 1 = recent, 0 = old
  accessFrequency: number;     // 0-1, normalized access count

  // Semantic/survival signal (v24a)
  importanceScore: number;     // 0-1, semantic importance
  relevanceScore: number;      // 0-1, relevance to current context
}

// Conflict types when signals disagree
export enum ConflictType {
  HIGH_IMPORTANCE_LOW_CONFIDENCE = 'high_importance_low_confidence',
  HIGH_CONFIDENCE_OLD = 'high_confidence_old',
  RECENT_LOW_QUALITY = 'recent_low_quality',
  CONTRADICTORY_HIGH_VALUE = 'contradictory_high_value',
  ACCESS_VS_IMPORTANCE = 'access_vs_importance',  // Frequently accessed but unimportant
}

export interface SignalConflict {
  type: ConflictType;
  severity: number;           // 0-1, how severe the conflict
  description: string;
  recommendedAction: ResolutionAction;
  affectedSignals: string[];  // Which signals are in conflict
}

export enum ResolutionAction {
  FLAG_FOR_VERIFICATION = 'flag_for_verification',
  REDUCE_CONFIDENCE = 'reduce_confidence',
  ACCELERATE_DECAY = 'accelerate_decay',
  BLOCK_RETENTION = 'block_retention',
  REQUIRE_RECONCILIATION = 'require_reconciliation',
  STANDARD_SCORING = 'standard_scoring',
}

export interface RetentionCandidate {
  id: string;
  content: string;
  tokens: number;
  signals: MemorySignals;
  timestamp: number;
}

export interface ScoredCandidate extends RetentionCandidate {
  unifiedScore: number;        // Final retention score
  conflicts: SignalConflict[]; // Detected conflicts
  resolutionApplied: ResolutionAction;
  scoreComponents: {
    epistemic: number;
    biological: number;
    semantic: number;
    penalty: number;
  };
}

// Configuration for the judge
export interface JudgeConfig {
  // Base weights for signal combination
  weights: {
    confidence: number;
    forgettingStrength: number;
    importance: number;
    relevance: number;
    accessRecency: number;
    accessFrequency: number;
  };

  // Conflict thresholds
  thresholds: {
    importanceConfidenceGap: number;  // Min gap to trigger HIGH_IMPORTANCE_LOW_CONFIDENCE
    confidenceAgeGap: number;         // Min gap to trigger HIGH_CONFIDENCE_OLD
    recencyQualityGap: number;        // Min gap to trigger RECENT_LOW_QUALITY
    contradictionThreshold: number; // Importance threshold for CONTRADICTORY_HIGH_VALUE
  };

  // Resolution penalties
  penalties: {
    [ConflictType.HIGH_IMPORTANCE_LOW_CONFIDENCE]: number;
    [ConflictType.HIGH_CONFIDENCE_OLD]: number;
    [ConflictType.RECENT_LOW_QUALITY]: number;
    [ConflictType.CONTRADICTORY_HIGH_VALUE]: number;
    [ConflictType.ACCESS_VS_IMPORTANCE]: number;
  };
}

export const DEFAULT_JUDGE_CONFIG: JudgeConfig = {
  weights: {
    confidence: 0.3,
    forgettingStrength: 0.25,
    importance: 0.25,
    relevance: 0.1,
    accessRecency: 0.05,
    accessFrequency: 0.05,
  },
  thresholds: {
    importanceConfidenceGap: 0.3,
    confidenceAgeGap: 0.5,
    recencyQualityGap: 0.5,
    contradictionThreshold: 0.6,
  },
  penalties: {
    [ConflictType.HIGH_IMPORTANCE_LOW_CONFIDENCE]: 0.25,
    [ConflictType.HIGH_CONFIDENCE_OLD]: 0.15,
    [ConflictType.RECENT_LOW_QUALITY]: 0.15,
    [ConflictType.CONTRADICTORY_HIGH_VALUE]: 0.35,
    [ConflictType.ACCESS_VS_IMPORTANCE]: 0.1,
  },
};

// Ensure all weights sum to exactly 1
function normalizeWeights(weights: JudgeConfig['weights']): JudgeConfig['weights'] {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  if (sum === 0) return weights;
  return {
    confidence: weights.confidence / sum,
    forgettingStrength: weights.forgettingStrength / sum,
    importance: weights.importance / sum,
    relevance: weights.relevance / sum,
    accessRecency: weights.accessRecency / sum,
    accessFrequency: weights.accessFrequency / sum,
  };
}

/**
 * Conflict telemetry for v24a's context-aware authority system
 * NEW in S86: Export format for learning which conflicts work
 */
export interface ConflictTelemetry {
  conflictType: ConflictType;
  signals: MemorySignals;
  resolutionApplied: ResolutionAction;
  candidateId: string;
  candidateTokens: number;
  timestamp: number;
  conflictSeverity: number;
  
  // Resolution outcome (to be populated by caller)
  retentionDecision?: 'kept' | 'pruned';
  contextHints?: ContextHint[];
}

export interface ContextHint {
  source: 'phase' | 'structural' | 'conflict_pattern' | 'manual';
  phase?: string;
  structuralIndicators?: {
    hasActionItems: boolean;
    hasDecisions: boolean;
    hasQuestions: boolean;
  };
  inferredContext?: string;
}

/**
 * Multi-Signal Memory Judge
 *
 * Combines multiple retention signals with CONFLICT-AWARE resolution.
 * NEW: Export conflict telemetry for context-aware learning (S86).
 */
export class MultiSignalMemoryJudge {
  private config: JudgeConfig;
  private conflictHistory: Map<ConflictType, { count: number; avgSeverity: number }> = new Map();
  private telemetryBuffer: ConflictTelemetry[] = [];

  constructor(config: Partial<JudgeConfig> = {}) {
    const weights = normalizeWeights({
      ...DEFAULT_JUDGE_CONFIG.weights,
      ...config.weights,
    });
    this.config = {
      ...DEFAULT_JUDGE_CONFIG,
      ...config,
      weights,
      thresholds: {
        ...DEFAULT_JUDGE_CONFIG.thresholds,
        ...config.thresholds,
      },
      penalties: {
        ...DEFAULT_JUDGE_CONFIG.penalties,
        ...config.penalties,
      },
    };

    // Initialize conflict history
    Object.values(ConflictType).forEach((type) => {
      this.conflictHistory.set(type, { count: 0, avgSeverity: 0 });
    });
  }

  /**
   * Score a batch of retention candidates
   */
  scoreCandidates(candidates: RetentionCandidate[]): ScoredCandidate[] {
    return candidates.map((c) => this.scoreCandidate(c));
  }

  /**
   * Score a single candidate with conflict detection
   */
  scoreCandidate(candidate: RetentionCandidate): ScoredCandidate {
    const signals = this.normalizeSignals(candidate.signals);
    const conflicts = this.detectConflicts(signals);
    const { unifiedScore, components } = this.calculateUnifiedScore(signals, conflicts);
    const resolutionApplied = this.determineResolutionAction(conflicts);

    // Track conflicts for learning
    this.trackConflicts(conflicts);

    // Record telemetry for each conflict
    conflicts.forEach((conflict) => {
      this.telemetryBuffer.push({
        conflictType: conflict.type,
        signals,
        resolutionApplied,
        candidateId: candidate.id,
        candidateTokens: candidate.tokens,
        timestamp: Date.now(),
        conflictSeverity: conflict.severity,
      });
    });

    return {
      ...candidate,
      unifiedScore: isNaN(unifiedScore) ? 0 : unifiedScore,
      conflicts,
      resolutionApplied,
      scoreComponents: components,
    };
  }

  /**
   * Normalize all signals to 0-1 range
   */
  private normalizeSignals(signals: MemorySignals): MemorySignals {
    const clamp = (n: number) => Math.max(0, Math.min(1, isNaN(n) ? 0 : n));
    return {
      confidence: clamp(signals.confidence ?? 0),
      contradictionSeverity: clamp(signals.contradictionSeverity ?? 0),
      forgettingStrength: clamp(signals.forgettingStrength ?? 0),
      accessRecency: clamp(signals.accessRecency ?? 0),
      accessFrequency: clamp(signals.accessFrequency ?? 0),
      importanceScore: clamp(signals.importanceScore ?? 0),
      relevanceScore: clamp(signals.relevanceScore ?? 0),
    };
  }

  /**
   * Detect conflicts between signals
   */
  private detectConflicts(signals: MemorySignals): SignalConflict[] {
    const conflicts: SignalConflict[] = [];

    // Conflict 1: High importance but low confidence
    const impConfGap = signals.importanceScore - signals.confidence;
    if (impConfGap > this.config.thresholds.importanceConfidenceGap) {
      conflicts.push({
        type: ConflictType.HIGH_IMPORTANCE_LOW_CONFIDENCE,
        severity: Math.min(impConfGap, 1),
        description: `High importance (${signals.importanceScore.toFixed(2)}) with low confidence (${signals.confidence.toFixed(2)})`,
        recommendedAction: ResolutionAction.FLAG_FOR_VERIFICATION,
        affectedSignals: ['importanceScore', 'confidence'],
      });
    }

    // Conflict 2: High confidence but old / rarely accessed
    if (signals.confidence > 0.7 && signals.forgettingStrength < 0.3) {
      const severity = Math.min(signals.confidence - signals.forgettingStrength, 1);
      conflicts.push({
        type: ConflictType.HIGH_CONFIDENCE_OLD,
        severity,
        description: `High confidence (${signals.confidence.toFixed(2)}) but low retention strength (${signals.forgettingStrength.toFixed(2)})`,
        recommendedAction: ResolutionAction.REDUCE_CONFIDENCE,
        affectedSignals: ['confidence', 'forgettingStrength'],
      });
    }

    // Conflict 3: Recent but low overall quality
    const quality = signals.confidence * 0.5 + signals.importanceScore * 0.5;
    const recencyQualityGap = signals.accessRecency - quality;
    if (recencyQualityGap > this.config.thresholds.recencyQualityGap) {
      conflicts.push({
        type: ConflictType.RECENT_LOW_QUALITY,
        severity: Math.min(recencyQualityGap, 1),
        description: `Recent access (${signals.accessRecency.toFixed(2)}) but low overall quality (${quality.toFixed(2)})`,
        recommendedAction: ResolutionAction.ACCELERATE_DECAY,
        affectedSignals: ['accessRecency', 'confidence', 'importanceScore'],
      });
    }

    // Conflict 4: Contradicted but high value
    if (signals.contradictionSeverity > 0 && signals.importanceScore > this.config.thresholds.contradictionThreshold) {
      const severity = signals.importanceScore * signals.contradictionSeverity;
      conflicts.push({
        type: ConflictType.CONTRADICTORY_HIGH_VALUE,
        severity,
        description: `Important memory with contradictions (severity: ${signals.contradictionSeverity.toFixed(2)})`,
        recommendedAction: ResolutionAction.REQUIRE_RECONCILIATION,
        affectedSignals: ['contradictionSeverity', 'importanceScore'],
      });
    }

    // Conflict 5: Frequent access but low importance
    if (signals.accessFrequency > 0.7 && signals.importanceScore < 0.3) {
      const severity = signals.accessFrequency - signals.importanceScore;
      conflicts.push({
        type: ConflictType.ACCESS_VS_IMPORTANCE,
        severity,
        description: `Frequent access (${signals.accessFrequency.toFixed(2)}) but low importance (${signals.importanceScore.toFixed(2)})`,
        recommendedAction: ResolutionAction.REDUCE_CONFIDENCE,
        affectedSignals: ['accessFrequency', 'importanceScore'],
      });
    }

    return conflicts.sort((a, b) => b.severity - a.severity);
  }

  /**
   * Calculate unified score from signals and conflicts
   */
  private calculateUnifiedScore(
    signals: MemorySignals,
    conflicts: SignalConflict[]
  ): { unifiedScore: number; components: ScoredCandidate['scoreComponents'] } {
    // Base weighted combination
    const epistemic =
      this.config.weights.confidence * signals.confidence +
      this.config.weights.relevance * signals.relevanceScore;
    const biological =
      this.config.weights.forgettingStrength * signals.forgettingStrength +
      this.config.weights.accessRecency * signals.accessRecency +
      this.config.weights.accessFrequency * signals.accessFrequency;
    const semantic = this.config.weights.importance * signals.importanceScore;
    const baseScore = epistemic + biological + semantic;

    // Apply conflict penalties
    let totalPenalty = 0;
    for (const conflict of conflicts) {
      const penalty = (this.config.penalties[conflict.type] ?? 0) * conflict.severity;
      totalPenalty += penalty;
    }
    totalPenalty = Math.min(totalPenalty, 0.9); // Cap at 90% penalty

    const unifiedScore = Math.max(0, baseScore - totalPenalty);

    return {
      unifiedScore,
      components: {
        epistemic: isNaN(epistemic) ? 0 : epistemic,
        biological: isNaN(biological) ? 0 : biological,
        semantic: isNaN(semantic) ? 0 : semantic,
        penalty: isNaN(totalPenalty) ? 0 : totalPenalty,
      },
    };
  }

  /**
   * Determine the primary resolution action from conflicts
   */
  private determineResolutionAction(conflicts: SignalConflict[]): ResolutionAction {
    if (conflicts.length === 0) {
      return ResolutionAction.STANDARD_SCORING;
    }
    return conflicts[0].recommendedAction;
  }

  /**
   * Track conflicts for learning
   */
  private trackConflicts(conflicts: SignalConflict[]): void {
    for (const conflict of conflicts) {
      const current = this.conflictHistory.get(conflict.type)!;
      const newCount = current.count + 1;
      const newAvg =
        (current.avgSeverity * current.count + conflict.severity) / newCount;
      this.conflictHistory.set(conflict.type, { count: newCount, avgSeverity: newAvg });
    }
  }

  /**
   * Get conflict statistics
   */
  getConflictStats(): Record<ConflictType, { count: number; avgSeverity: number }> {
    const stats: Record<string, { count: number; avgSeverity: number }> = {};
    for (const [type, data] of this.conflictHistory) {
      stats[type] = data;
    }
    return stats as Record<ConflictType, { count: number; avgSeverity: number }>;
  }

  /**
   * NEW (S86): Export conflict telemetry for context-aware authority learning
   * Used by v24a's ContextAuthority to learn which conflicts matter in which contexts
   */
  exportConflictTelemetry(contextHints?: ContextHint[]): ConflictTelemetry[] {
    // Enrich telemetry with context and retention decisions
    return this.telemetryBuffer.map((event) => ({
      ...event,
      contextHints,
    }));
  }

  /**
   * NEW (S86): Clear telemetry buffer after export
   */
  clearTelemetry(): void {
    this.telemetryBuffer = [];
  }

  /**
   * Select top-k candidates for retention
   */
  selectForRetention(
    candidates: RetentionCandidate[],
    k: number
  ): ScoredCandidate[] {
    const scored = this.scoreCandidates(candidates);
    return scored
      .sort((a, b) => b.unifiedScore - a.unifiedScore)
      .slice(0, k);
  }

  /**
   * Update weights based on feedback
   */
  updateWeights(
    signalType: keyof JudgeConfig['weights'],
    adjustment: number
  ): void {
    if (this.config.weights[signalType] === undefined) return;
    this.config.weights[signalType] += adjustment;
    this.config.weights[signalType] = Math.max(0, Math.min(1, this.config.weights[signalType]));

    // Renormalize to ensure sum = 1
    this.config.weights = normalizeWeights(this.config.weights);
  }

  /**
   * Get current configuration
   */
  getConfig(): JudgeConfig {
    return { ...this.config };
  }
}

export default MultiSignalMemoryJudge;
