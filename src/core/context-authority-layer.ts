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
  type RetentionCandidate,
  type ScoredCandidate,
  type MemorySignals,
  type SignalConflict,
  ConflictType,
  ResolutionAction,
  type JudgeConfig,
  DEFAULT_JUDGE_CONFIG,
} from './multi-signal-judge.js';

// Context types based on session phase and memory characteristics
export enum MemoryContext {
  COLD_START = 'cold_start',           // Little context, bootstrap needed
  TASK_EXECUTION = 'task_execution',   // Following step-by-step procedures  
  CONCEPT_EXPLORATION = 'concept_exploration',  // Learning/understanding concepts
  DECISION_JUSTIFICATION = 'decision_justification', // Why we made choices
  ERROR_RECOVERY = 'error_recovery',   // Debugging/fixing mistakes
  SUMMARY_REVIEW = 'summary_review',   // Distilling lessons
}

// Signal authority per context
// Which signal should be trusted in which context?
export interface SignalAuthority {
  primary: keyof MemorySignals;      // Most authoritative signal
  secondary: keyof MemorySignals;      // Tie-breaker
  fallback: 'average' | 'weighted' | 'primary_only'; // How to combine when they agree/disagree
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
  // High contradiction severity = error recovery mode
  {
    pattern: (s) => s.contradictionSeverity > 0.7,
    context: MemoryContext.ERROR_RECOVERY,
    confidence: 0.8,
  },
  // High access frequency + high importance = review mode
  {
    pattern: (s) => s.accessFrequency > 0.7 && s.importanceScore > 0.6,
    context: MemoryContext.SUMMARY_REVIEW,
    confidence: 0.5,
  },
];

// Context detection result
export interface ContextDetection {
  context: MemoryContext;
  confidence: number;
  authority: SignalAuthority;
  explanation: string;
}

// Scored candidate with context information
export interface ContextAwareCandidate extends ScoredCandidate {
  detectedContext: MemoryContext;
  contextConfidence: number;
  strategyUsed: string;
}

/**
 * Context-Aware Signal Authority
 * Extends MultiSignalMemoryJudge with context-aware strategy switching
 */
export class ContextAuthorityLayer {
  private baseJudge: MultiSignalMemoryJudge;
  private authorityMap: Record<MemoryContext, SignalAuthority>;
  private currentContext: MemoryContext = MemoryContext.COLD_START;
  private contextHistory: { context: MemoryContext; timestamp: number }[] = [];

  constructor(
    baseJudge?: MultiSignalMemoryJudge,
    authorityMap?: Record<MemoryContext, SignalAuthority>
  ) {
    this.baseJudge = baseJudge || new MultiSignalMemoryJudge();
 this.authorityMap = authorityMap ? { ...DEFAULT_AUTHORITY_MAP, ...authorityMap } : { ...DEFAULT_AUTHORITY_MAP };
  }

  /**
   * Detect context based on signal patterns
   */
  detectContext(signals: MemorySignals | MemorySignals[]): ContextDetection {
    const signalArray = Array.isArray(signals) ? signals : [signals];
    let bestMatch: ContextDetection | null = null;

    // Test each signal set against conflict patterns
    for (const sig of signalArray) {
      for (const mapping of CONFLICT_CONTEXT_MAP) {
        if (mapping.pattern(sig)) {
          if (!bestMatch || mapping.confidence > bestMatch.confidence) {
            bestMatch = {
              context: mapping.context,
              confidence: mapping.confidence,
              authority: this.authorityMap[mapping.context]!,
              explanation: `Matched pattern for ${mapping.context}`,
            };
          }
        }
      }
    }

    // Fallback: cold start with low confidence
    return bestMatch || {
      context: MemoryContext.COLD_START,
      confidence: 0.3,
      authority: this.authorityMap[MemoryContext.COLD_START]!,
      explanation: 'No pattern matched, defaulting to cold_start',
    };
  }

  /**
   * Set context explicitly (for testing or external control)
   */
  setContext(context: MemoryContext): void {
    this.currentContext = context;
    this.contextHistory.push({ context, timestamp: Date.now() });
  }

  /**
   * Get current context
   */
  getCurrentContext(): MemoryContext {
    return this.currentContext;
  }

  /**
   * Get context history with recent-first order
   */
  getContextHistory(limit: number = 10): { context: MemoryContext; timestamp: number }[] {
    return this.contextHistory.slice(-limit).reverse();
  }

  /**
   * Calculate retention score using context-aware authority
   * This overrides base judge scoring with context-specific strategy
   */
  scoreCandidates(
    candidates: RetentionCandidate[]
  ): ContextAwareCandidate[] {
    const scored: ContextAwareCandidate[] = [];

    for (const candidate of candidates) {
      // Detect context for this candidate
      const detection = this.detectContext(candidate.signals);
      const authority = detection.authority;

      // Calculate scores based on authority
      const primaryScore = candidate.signals[authority.primary];
      const secondaryScore = candidate.signals[authority.secondary];

      let unifiedScore: number;
      let strategyUsed: string;

      switch (authority.fallback) {
        case 'primary_only':
          unifiedScore = primaryScore;
          strategyUsed = `${String(authority.primary)}_only`;
          break;
        case 'weighted':
          unifiedScore = primaryScore * 0.7 + secondaryScore * 0.3;
          strategyUsed = 'weighted_70_30';
          break;
        case 'average':
          unifiedScore = (primaryScore + secondaryScore) / 2;
          strategyUsed = 'average';
          break;
        default:
          unifiedScore = primaryScore;
          strategyUsed = 'fallback_primary';
      }

      // Get base scored candidate with conflicts
      const baseScored = this.baseJudge.scoreCandidates([candidate])[0]!;
      const enriched: ContextAwareCandidate = {
        ...baseScored,
        unifiedScore,
        detectedContext: detection.context,
        contextConfidence: detection.confidence,
        strategyUsed,
      };

      scored.push(enriched);
    }

    return scored;
  }

  /**
   * Score a single candidate
   */
  scoreCandidate(candidate: RetentionCandidate): ContextAwareCandidate {
    return this.scoreCandidates([candidate])[0]!;
  }

  /**
   * Get authority switch statistics
   */
  getAuthorityStats(): {
    contextSwitches: number;
    timeInEachContext: Record<MemoryContext, number>;
  } {
    const timeInEach: Partial<Record<MemoryContext, number>> = {};
    
    if (this.contextHistory.length < 2) {
      return { contextSwitches: 0, timeInEachContext: {} as Record<MemoryContext, number> };
    }

    for (let i = 1; i < this.contextHistory.length; i++) {
      const prev = this.contextHistory[i - 1]!;
      const curr = this.contextHistory[i]!;
      const duration = curr.timestamp - prev.timestamp;
      timeInEach[prev.context] = (timeInEach[prev.context] || 0) + duration;
    }

    // Add time for current context
    const last = this.contextHistory[this.contextHistory.length - 1]!;
    if (last) {
      timeInEach[last.context] = (timeInEach[last.context] || 0) + (Date.now() - last.timestamp);
    }

    return {
      contextSwitches: this.contextHistory.length - 1,
      timeInEachContext: timeInEach as Record<MemoryContext, number>,
    };
  }

  /**
   * Select top-k candidates for retention using context-aware scoring
   */
  selectForRetention(candidates: RetentionCandidate[], k: number): ContextAwareCandidate[] {
    const scored = this.scoreCandidates(candidates);
    return scored.sort((a, b) => b.unifiedScore - a.unifiedScore).slice(0, k);
  }
}

export default ContextAuthorityLayer;
