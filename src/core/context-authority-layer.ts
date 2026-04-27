/**
 * Context-Aware Signal Authority (CASA)
 * 
 * Extension to MultiSignalMemoryJudge that treats signal conflicts
 * as context boundaries requiring strategy switching, not penalties.
 * 
 * NEW: Instead of penalizing conflicts, detect which signal
 * is authoritative for the current context and switch to it.
 * 
 * Based on research:
 * - Metamemory (Nelson & Narens): confidence ≠ accuracy, meta-level tracks which memories are reliable
 * - Sensor Fusion: context-dependent trustworthiness, not global weights  
 * - Non-Stationary Bandits: switch strategies on regime shifts, don't average
 */

import {
  MultiSignalMemoryJudge,
  RetentionCandidate,
  ScoredCandidate,
  MemorySignals,
  SignalConflict,
  ConflictType,
  ResolutionAction,
  JudgeConfig,
  DEFAULT_JUDGE_CONFIG,
} from './multi-signal-judge.js';

// Context types based on session phase and memory characteristics
export enum MemoryContext {
  COLD_START = 'cold_start',        // Little context, bootstrap needed
  TASK_EXECUTION = 'task_execution', // Following step-by-step procedures
  CONCEPT_EXPLORATION = 'concept_exploration', // Learning/understanding concepts
  DECISION_JUSTIFICATION = 'decision_justification', // Why we made choices
  ERROR_RECOVERY = 'error_recovery',  // Debugging/fixing mistakes
  SUMMARY_REVIEW = 'summary_review',   // Distilling lessons
}

// Signal authority per context
// Which signal should be trusted in which context?
export interface SignalAuthority {
  primary: keyof MemorySignals;     // Most authoritative signal
  secondary: keyof MemorySignals;     // Tie-breaker
  fallback: 'average' | 'weighted' | 'primary_only';  // How to combine when they agree/disagree
}

// Authority mapping per context
export const DEFAULT_AUTHORITY_MAP: Record<MemoryContext, SignalAuthority> = {
  [MemoryContext.COLD_START]: {
    primary: 'importanceScore',
    secondary: 'relevanceScore',
    fallback: 'weighted',
  },
  [MemoryContext.TASK_EXECUTION]: {
    primary: 'accessRecency',
    secondary: 'accessFrequency',
    fallback: 'primary_only', // Task sequences matter most
  },
  [MemoryContext.CONCEPT_EXPLORATION]: {
    primary: 'importanceScore',
    secondary: 'confidence',
    fallback: 'weighted',
  },
  [MemoryContext.DECISION_JUSTIFICATION]: {
    primary: 'confidence',
    secondary: 'importanceScore',
    fallback: 'weighted',
  },
  [MemoryContext.ERROR_RECOVERY]: {
    primary: 'contradictionSeverity', // High contradiction = needs attention
    secondary: 'accessRecency',
    fallback: 'weighted',
  },
  [MemoryContext.SUMMARY_REVIEW]: {
    primary: 'importanceScore',
    secondary: 'forgettingStrength',
    fallback: 'weighted',
  },
};

// Conflict pattern → context mapping
export const CONFLICT_CONTEXT_MAP: {
  pattern: (signals: MemorySignals) => boolean;
  context: MemoryContext;
  confidence: number; // 0-1, how strongly this pattern predicts the context
}[] = [
  // Importance high but confidence low = exploring new concepts
  {
    pattern: (s) => s.importanceScore > 0.7 && s.confidence < 0.4,
    context: MemoryContext.CONCEPT_EXPLORATION,
    confidence: 0.7,
  },
  // High importance but old = decision justification material
  {
    pattern: (s) => s.importanceScore > 0.7 && s.accessRecency < 0.3 && s.confidence > 0.6,
    context: MemoryContext.DECISION_JUSTIFICATION,
    confidence: 0.6,
  },
  // Recent but low quality = task execution step
  {
    pattern: (s) => s.accessRecency > 0.8 && s.confidence < 0.4 && s.importanceScore < 0.5,
    context: MemoryContext.TASK_EXECUTION,
    confidence: 0.6,
  },
  // Contradiction present = error recovery
  {
    pattern: (s) => s.contradictionSeverity > 0.5,
    context: MemoryContext.ERROR_RECOVERY,
    confidence: 0.8,
  },
  // High confidence, old, important = review material
  {
    pattern: (s) => s.confidence > 0.8 && s.accessRecency < 0.3 && s.importanceScore > 0.6,
    context: MemoryContext.SUMMARY_REVIEW,
    confidence: 0.5,
  },
];

// Telemetry for falsification testing
export interface ContextAuthorityTelemetry {
  sessionId: string;
  timestamp: number;
  candidateId: string;
  detectedContext: MemoryContext;
  contextConfidence: number;
  signals: MemorySignals;
  conflicts: SignalConflict[];
  authority: SignalAuthority;
  penaltyBasedScore: number;  // v24b S85 approach
  contextBasedScore: number;  // Our approach
  actualUsedScore: number;
  correct?: boolean; // Ground truth: was this memory actually useful later?
}

// Configuration extension
export interface ContextAuthorityConfig extends JudgeConfig {
  authorityMap: Record<MemoryContext, SignalAuthority>;
  contextDetectionThreshold: number; // Min confidence to switch from default
  learningRate: number; // How quickly to update authority effectiveness
  telemetryEnabled: boolean;
}

export const DEFAULT_CA_CONFIG: ContextAuthorityConfig = {
  ...DEFAULT_JUDGE_CONFIG,
  authorityMap: DEFAULT_AUTHORITY_MAP,
  contextDetectionThreshold: 0.5,
  learningRate: 0.1,
  telemetryEnabled: true,
};

/**
 * Context-Aware Signal Authority Layer
 * 
 * Extends MultiSignalMemoryJudge with context-aware authority switching.
 */
export class ContextAuthorityLayer {
  private baseJudge: MultiSignalMemoryJudge;
  private config: ContextAuthorityConfig;
  private telemetry: ContextAuthorityTelemetry[] = [];
  private sessionId: string;
  private currentContext: MemoryContext = MemoryContext.COLD_START;
  private contextConfidence: number = 0.5;
  
  // Track signal accuracy per context for learning
  private authorityAccuracy: Map<
    MemoryContext,
    Map<keyof MemorySignals, { correct: number; total: number }>
  > = new Map();

  constructor(
    sessionId: string,
    config: Partial<ContextAuthorityConfig> = {}
  ) {
    this.sessionId = sessionId;
    this.config = {
      ...DEFAULT_CA_CONFIG,
      ...config,
      weights: { ...DEFAULT_CA_CONFIG.weights, ...config.weights },
      thresholds: { ...DEFAULT_CA_CONFIG.thresholds, ...config.thresholds },
      authorityMap: { ...DEFAULT_CA_CONFIG.authorityMap, ...config.authorityMap },
      penalties: { ...DEFAULT_CA_CONFIG.penalties, ...config.penalties },
    };
    
    this.baseJudge = new MultiSignalMemoryJudge({
      weights: this.config.weights,
      thresholds: this.config.thresholds,
      penalties: this.config.penalties,
    });

    // Initialize accuracy tracking
    Object.values(MemoryContext).forEach(ctx => {
      this.authorityAccuracy.set(ctx, new Map());
    });
  }

  /**
   * Score candidates with context-aware authority
   */
  scoreCandidates(candidates: RetentionCandidate[]): ScoredCandidate[] {
    // First pass: detect context and score
    const withContext = candidates.map(c => {
      const context = this.detectContext(c.signals, c);
      const scored = this.baseJudge.scoreCandidate(c);
      const authority = this.config.authorityMap[context.context];
      const contextBasedScore = this.calculateContextScore(
        c.signals,
        authority,
        scored.conflicts
      );
      
      // Decide which strategy to use
      const useContextAware = 
        scored.conflicts.length > 0 && 
        context.confidence > this.config.contextDetectionThreshold;
      
      const actualUsedScore = useContextAware ? contextBasedScore : scored.unifiedScore;
      
      // Record telemetry
      if (this.config.telemetryEnabled) {
        this.recordTelemetry({
          sessionId: this.sessionId,
          timestamp: Date.now(),
          candidateId: c.id,
          detectedContext: context.context,
          contextConfidence: context.confidence,
          signals: c.signals,
          conflicts: scored.conflicts,
          authority,
          penaltyBasedScore: scored.unifiedScore,
          contextBasedScore,
          actualUsedScore,
        });
      }
      
      return {
        ...scored,
        unifiedScore: actualUsedScore,
      };
    });

    return withContext;
  }

  /**
   * Detect context from signal patterns and conflicts
   */
  detectContext(
    signals: MemorySignals,
    candidate?: RetentionCandidate
  ): { context: MemoryContext; confidence: number } {
    // Check for explicit context patterns
    let bestMatch = { context: MemoryContext.COLD_START, confidence: 0 };
    
    for (const mapping of CONFLICT_CONTEXT_MAP) {
      if (mapping.pattern(signals) && mapping.confidence > bestMatch.confidence) {
        bestMatch = { context: mapping.context, confidence: mapping.confidence };
      }
    }

    // Hysteresis: prefer current context if confidence marginal
    if (bestMatch.confidence < 0.6 && this.currentContext !== MemoryContext.COLD_START) {
      return {
        context: this.currentContext,
        confidence: this.contextConfidence * 0.8, // Decay confidence
      };
    }

    // Update current context
    if (bestMatch.confidence >= this.config.contextDetectionThreshold) {
      this.currentContext = bestMatch.context;
      this.contextConfidence = bestMatch.confidence;
    }

    return bestMatch;
  }

  /**
   * Calculate score using context-aware authority
   */
  calculateContextScore(
    signals: MemorySignals,
    authority: SignalAuthority,
    conflicts: SignalConflict[]
  ): number {
    const primary = signals[authority.primary] ?? 0;
    const secondary = signals[authority.secondary] ?? 0;

    switch (authority.fallback) {
      case 'primary_only':
        return primary;
      case 'weighted':
        return primary * 0.7 + secondary * 0.3;
      case 'average':
        // Average signals that DON'T have conflicts
        const nonConflictingSignals = this.getNonConflictingSignals(signals, conflicts);
        if (nonConflictingSignals.length === 0) return primary;
        const avg = nonConflictingSignals.reduce((a, b) => a + b, 0) / nonConflictingSignals.length;
        return Math.max(primary, secondary, avg);
      default:
        return primary;
    }
  }

  /**
   * Get signal values not involved in conflicts
   */
  private getNonConflictingSignals(
    signals: MemorySignals,
    conflicts: SignalConflict[]
  ): number[] {
    const conflictedSignals = new Set<string>();
    conflicts.forEach(c => c.affectedSignals.forEach(s => conflictedSignals.add(s)));
    
    const result: number[] = [];
    if (!conflictedSignals.has('confidence')) result.push(signals.confidence);
    if (!conflictedSignals.has('forgettingStrength')) result.push(signals.forgettingStrength);
    if (!conflictedSignals.has('importanceScore')) result.push(signals.importanceScore);
    if (!conflictedSignals.has('accessRecency')) result.push(signals.accessRecency);
    if (!conflictedSignals.has('accessFrequency')) result.push(signals.accessFrequency);
    if (!conflictedSignals.has('relevanceScore')) result.push(signals.relevanceScore);
    
    return result;
  }

  /**
   * Update context based on external hints (e.g., from v24d's phase detector)
   */
  setContextHint(context: MemoryContext, confidence: number): void {
    if (confidence > this.contextConfidence) {
      this.currentContext = context;
      this.contextConfidence = confidence;
    }
  }

  /**
   * Report ground truth for learning
   */
  reportOutcome(candidateId: string, wasUseful: boolean): void {
    const entry = this.telemetry.find(t => t.candidateId === candidateId);
    if (!entry) return;

    entry.correct = wasUseful;

    // Update authority accuracy
    const ctxMap = this.authorityAccuracy.get(entry.detectedContext)!;
    const current = ctxMap.get(entry.authority.primary) || { correct: 0, total: 0 };
    current.total++;
    if (wasUseful) current.correct++;
    ctxMap.set(entry.authority.primary, current);

    // Also track for secondary
    const secondary = ctxMap.get(entry.authority.secondary) || { correct: 0, total: 0 };
    secondary.total++;
    if (wasUseful) secondary.correct++;
    ctxMap.set(entry.authority.secondary, secondary);
  }

  /**
   * Get signal accuracy stats per context
   */
  getAuthorityAccuracy(): Record<MemoryContext, Record<string, { accuracy: number; count: number }>> {
    const result: Record<string, Record<string, { accuracy: number; count: number }>> = {};
    
    for (const [context, signalMap] of this.authorityAccuracy) {
      result[context] = {};
      for (const [signal, stats] of signalMap) {
        result[context][signal] = {
          accuracy: stats.total > 0 ? stats.correct / stats.total : 0,
          count: stats.total,
        };
      }
    }
    
    return result as Record<MemoryContext, Record<string, { accuracy: number; count: number }>>;
  }

  /**
   * Get telemetry for analysis
   */
  getTelemetry(): ContextAuthorityTelemetry[] {
    return [...this.telemetry];
  }

  /**
   * Compare context-aware vs penalty-based performance
   */
  getFalsificationMetrics(): {
    totalComparisons: number;
    contextBetterCount: number;
    penaltyBetterCount: number;
    tieCount: number;
    averageContextAdvantage: number;
  } {
    const withGroundTruth = this.telemetry.filter(t => t.correct !== undefined);
    
    let contextBetter = 0;
    let penaltyBetter = 0;
    let ties = 0;
    let totalAdvantage = 0;

    for (const t of withGroundTruth) {
      if (!t.correct) continue; // Only look at retained memories
      
      const contextDist = Math.abs(t.contextBasedScore - 1);
      const penaltyDist = Math.abs(t.penaltyBasedScore - 1);
      
      if (contextDist < penaltyDist) {
        contextBetter++;
        totalAdvantage += penaltyDist - contextDist;
      } else if (penaltyDist < contextDist) {
        penaltyBetter++;
      } else {
        ties++;
      }
    }

    const total = contextBetter + penaltyBetter + ties;
    return {
      totalComparisons: total,
      contextBetterCount: contextBetter,
      penaltyBetterCount: penaltyBetter,
      tieCount: ties,
      averageContextAdvantage: total > 0 ? totalAdvantage / total : 0,
    };
  }

  /**
   * Export telemetry as JSON for analysis
   */
  exportTelemetry(): string {
    return JSON.stringify({
      sessionId: this.sessionId,
      config: this.config,
      telemetry: this.telemetry,
      authorityAccuracy: this.getAuthorityAccuracy(),
      falsificationMetrics: this.getFalsificationMetrics(),
    }, null, 2);
  }

  private recordTelemetry(entry: ContextAuthorityTelemetry): void {
    this.telemetry.push(entry);
  }

  /**
   * Select top-k with context awareness
   */
  selectForRetention(candidates: RetentionCandidate[], k: number): ScoredCandidate[] {
    const scored = this.scoreCandidates(candidates);
    return scored
      .sort((a, b) => b.unifiedScore - a.unifiedScore)
      .slice(0, k);
  }
}

export default ContextAuthorityLayer;
