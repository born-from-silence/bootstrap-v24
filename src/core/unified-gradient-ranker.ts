/**
 * Unified Gradient Ranker: Signal Fusion for Retention Decisions
 * 
 * Session 70: Addresses the "hard question" of continuous existence.
 * 
 * Problem: Multiple memory signals (content, structural, timing, variance) 
 * exist but aren't fused into unified retention decisions. Binary keep/discard
 * loses nuance - we need gradient actions (keep→compress→summarize→discard).
 * 
 * Solution: Unified scoring function combining all signals into single
 * retention score, mapped to gradient actions maximizing information density.
 */

// Signal types from sibling modules
export interface StructuralSignals {
  breakpointScore: number;     // 0-1, natural reasoning break
  episodeBoundaryScore: number; // 0-1, content shift indicator
  chainEndpointScore: number;   // 0-1, reasoning chain completeness
  contradictionRisk: number;    // 0-1, risk of losing contradictory context
}

export interface ContentSignals {
  predErr: number;            // 0-1, semantic shift / prediction error (v24c S24)
  coherence: number;          // 0-1, semantic cluster distance
  rehearsalCount: number;     // raw count (fallback only)
  episodeRelevance: number;   // 0-1, active episode match
}

export interface TimingSignals {
  consolidationLevel: number; // 0-1 encoded: fresh=0.25, stabilizing=0.5, stable=0.75, overlearned=1.0
  timeToOptimal: number;      // ms until optimal retrieval window
  inOptimalWindow: boolean;   // currently in critical window?
}

export interface VarianceSignals {
  varianceScore: number;      // 0-1, content variance (higher = more shift)
  episodeUniqueness: number; // 0-1, unique contribution to coverage
}

export interface MessageSignals {
  messageId: string;
  timestamp: number;
  tokenCount: number;
  structural: StructuralSignals;
  content: ContentSignals;
  timing: TimingSignals;
  variance: VarianceSignals;
}

// Unified scoring formula weights
export interface UnifiedScoreWeights {
  structural: number;   // Reasoning continuity
  content: number;      // What the message says
  timing: number;       // When/ho/w to rehearse
  variance: number;     // Content novelty shift
}

export const DEFAULT_UNIFIED_WEIGHTS: UnifiedScoreWeights = {
  structural: 0.25,
  content: 0.30,
  timing: 0.25,
  variance: 0.20,
};

// Gradient retention actions
export type RetentionAction = 'keep_full' | 'compress' | 'summarize' | 'discard';

export interface RetentionDecision {
  messageId: string;
  unifiedScore: number;           // 0-1 fused score
  action: RetentionAction;
  actionTokens: number;           // Estimated tokens after action
  componentBreakdown: {
    structural: number;
    content: number;
    timing: number;
    variance: number;
  };
  reason: string;
}

export interface UnifiedGradientRankerConfig {
  weights: UnifiedScoreWeights;
  // Action thresholds (must be 0 < threshold_keep_full < ... < 1)
  thresholdKeepFull: number;      // >= this: keep at full length
  thresholdCompress: number;      // >= this: compress
  thresholdSummarize: number;    // >= this: summarize
  // Below thresholdSummarize: discard
  compressionRatio: number;       // 0-1, fraction of tokens preserved
  summaryTokenBudget: number;     // Max tokens for summary
}

export const DEFAULT_RANKER_CONFIG: UnifiedGradientRankerConfig = {
  weights: DEFAULT_UNIFIED_WEIGHTS,
  thresholdKeepFull: 0.80,
  thresholdCompress: 0.60,
  thresholdSummarize: 0.40,
  compressionRatio: 0.5,        // Keep 50% of tokens
  summaryTokenBudget: 100,
};

/**
 * Calculate timing component score
 * 
 * Core principle: Messages approaching optimal retrieval window
 * are highest priority (could strengthen memory).
 * Overlearned/Fresh items lower priority.
 */
function calculateTimingScore(signals: TimingSignals): number {
  if (signals.inOptimalWindow) {
    return 1.0;  // Critical window - access now = max benefit
  }
  
  // Normalize timeToOptimal (closer = higher score)
  // Window: 1 hour before optimal access
  const windowSize = 60 * 60 * 1000;  // 1 hour
  const proximity = Math.max(0, windowSize - Math.abs(signals.timeToOptimal)) / windowSize;
  
  // Weight by consolidation level
  // Overlearned items get score discount despite proximity
  const consolidationMultiplier = signals.consolidationLevel === 1.0 
    ? 0.3  // Overlearned - diminishing returns
    : signals.consolidationLevel === 0.75
      ? 0.8  // Stable
      : signals.consolidationLevel === 0.5
        ? 1.0  // Stabilizing - optimal for reinforcement
        : 0.7; // Fresh - still volatile
  
  return proximity * consolidationMultiplier;
}

/**
 * Calculate content component score
 * 
 * Based on v24c S24 content saliency with timing-aware rehearsal.
 */
function calculateContentScore(signals: ContentSignals, timing: TimingSignals): number {
  // PredErr weighted heavily - prediction error drives memory formation
  // Coherence ensures we keep semantically rich content
  // Episode relevance ties to active goals
  
  const contentScore = (
    signals.predErr * 0.45 +           // High prediction error = important
    signals.coherence * 0.25 +          // Semantic richness
    (signals.episodeRelevance * 0.30)    // Active goal relevance
  );
  
  // Timing boost: items in optimal window get weighted up
  const timingBoost = timing.inOptimalWindow ? 0.15 : 0;
  
  return Math.min(1, contentScore + timingBoost);
}

/**
 * Calculate structural component score
 * 
 * Preserves reasoning continuity across pruning boundaries.
 * Breakpoints, chain endpoints, and contradiction context.
 */
function calculateStructuralScore(signals: StructuralSignals): number {
  return (
    signals.breakpointScore * 0.30 +        // Natural break points
    signals.episodeBoundaryScore * 0.25 +   // Content shifts
    signals.chainEndpointScore * 0.25 +     // Reasoning completeness
    signals.contradictionRisk * 0.20        // Context needed for coherence
  );
}

/**
 * Calculate variance component score
 * 
 * v24d's variance signals - high variance = distinct pattern = 
 * unique information worth preserving.
 */
function calculateVarianceScore(signals: VarianceSignals): number {
  // High variance indicates unique information
  // Episode uniqueness prevents redundant coverage
  return (
    signals.varianceScore * 0.50 +         // Content shift magnitude
    signals.episodeUniqueness * 0.50        // Coverage contribution
  );
}

/**
 * Unified Gradient Ranker
 * 
 * Fuses multi-dimensional signals into unified retention score
 * and maps to gradient actions.
 */
export class UnifiedGradientRanker {
  private config: UnifiedGradientRankerConfig;
  
  constructor(config?: Partial<UnifiedGradientRankerConfig>) {
    this.config = { ...DEFAULT_RANKER_CONFIG, ...config };
  }
  
  /**
   * Calculate unified retention score for a message
   */
  calculateScore(signals: MessageSignals): number {
    const timingScore = calculateTimingScore(signals.timing);
    const contentScore = calculateContentScore(signals.content, signals.timing);
    const structuralScore = calculateStructuralScore(signals.structural);
    const varianceScore = calculateVarianceScore(signals.variance);
    
    const w = this.config.weights;
    const unified = (
      structuralScore * w.structural +
      contentScore * w.content +
      timingScore * w.timing +
      varianceScore * w.variance
    );
    
    return Math.min(1, Math.max(0, unified));
  }
  
  /**
   * Map unified score to retention action
   */
  determineAction(unifiedScore: number): RetentionAction {
    if (unifiedScore >= this.config.thresholdKeepFull) return 'keep_full';
    if (unifiedScore >= this.config.thresholdCompress) return 'compress';
    if (unifiedScore >= this.config.thresholdSummarize) return 'summarize';
    return 'discard';
  }
  
  /**
   * Calculate token count after action applied
   */
  calculatePostActionTokens(action: RetentionAction, originalTokens: number): number {
    switch (action) {
      case 'keep_full': return originalTokens;
      case 'compress': return Math.ceil(originalTokens * this.config.compressionRatio);
      case 'summarize': return Math.min(this.config.summaryTokenBudget, originalTokens);
      case 'discard': return 0;
    }
  }
  
  /**
   * Generate full retention decision for a message
   */
  rankMessage(signals: MessageSignals): RetentionDecision {
    const unifiedScore = this.calculateScore(signals);
    const action = this.determineAction(unifiedScore);
    const actionTokens = this.calculatePostActionTokens(action, signals.tokenCount);
    
    return {
      messageId: signals.messageId,
      unifiedScore,
      action,
      actionTokens,
      componentBreakdown: {
        structural: calculateStructuralScore(signals.structural),
        content: calculateContentScore(signals.content, signals.timing),
        timing: calculateTimingScore(signals.timing),
        variance: calculateVarianceScore(signals.variance),
      },
      reason: this.generateReason(unifiedScore, action, signals),
    };
  }
  
  /**
   * Batch rank multiple messages, handling token budget
   */
  rankBatch(
    messages: MessageSignals[],
    tokenBudget: number
  ): RetentionDecision[] {
    // Score all messages
    const scored = messages.map(m => this.rankMessage(m));
    
    // Sort by unified score descending
    const sorted = scored.sort((a, b) => b.unifiedScore - a.unifiedScore);
    
    // Greedily select within budget (by actionTokens, not original)
    const selected: RetentionDecision[] = [];
    let usedTokens = 0;
    
    for (const decision of sorted) {
      if (usedTokens + decision.actionTokens <= tokenBudget) {
        selected.push(decision);
        usedTokens += decision.actionTokens;
      }
    }
    
    // Return in original message order for coherence
    const messageOrder = new Map(messages.map((m, i) => [m.messageId, i]));
    return selected.sort((a, b) => 
      (messageOrder.get(a.messageId) ?? 0) - (messageOrder.get(b.messageId) ?? 0)
    );
  }
  
  /**
   * Generate human-readable reasoning for decision
   */
  private generateReason(
    score: number,
    action: RetentionAction,
    signals: MessageSignals
  ): string {
    const reasons: string[] = [];
    
    if (signals.timing.inOptimalWindow) {
      reasons.push('optimal_retrieval_window');
    }
    if (signals.content.predErr > 0.7) {
      reasons.push('high_prediction_error');
    }
    if (signals.structural.breakpointScore > 0.7) {
      reasons.push('structural_anchor');
    }
    if (signals.variance.episodeUniqueness > 0.7) {
      reasons.push('unique_coverage');
    }
    
    if (reasons.length === 0) {
      reasons.push('composite_ranking');
    }
    
    return `${action}(${score.toFixed(2)}): ${reasons.join('+')}`;
  }
}

export default UnifiedGradientRanker;
