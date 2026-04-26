/**
 * Gradient Action Mapper
 * 
 * Session 70: Consumes v24d's UnifiedRetentionScorer output and maps
 * to gradient retention actions.
 * 
 * This module complements v24d S61's unified retention scorer:
 * - v24d: Signal fusion + trade-off logging
 * - v24a: Action mapping + token-aware selection
 * 
 * Key innovation: Gradient retention enables nuanced preservation:
 * - keep_full: Preserve at full length (critical items)
 * - compress: Preserve at reduced length (important but not critical)
 * - summarize: Generate summary (some value, but not full retention)
 * - discard: Remove entirely (low value)
 */

// From v24d S61 - consumed interface
export interface TradeOff {
  type: 'age_vs_saliency' | 'variance_vs_convergence' | 
         'fresh_vs_consolidated' | 'timing_vs_content' | 
         'structural_vs_episode' | string;
  winnerId: string;
  loserId: string;
  justification: string;
}

export interface UnifiedPriority {
  candidateId: string;
  priority: number;           // 0-1 unified score
  primarySignal: string;
  signalContributions: Record<string, number>;
  tradeOffs: TradeOff[];
  confidence: number;
}

// Gradient action types
export type RetentionAction = 
  | 'keep_full' 
  | 'compress' 
  | 'summarize' 
  | 'discard';

export interface ActionDecision {
  candidateId: string;
  action: RetentionAction;
  originalTokens: number;
  actionTokens: number;       // Tokens post-action
  priority: number;
  confidence: number;
  reason: string;
  tradeOffs: TradeOff[];
  signalBreakdown: Record<string, number>;
}

export interface BudgetInfo {
  totalBudget: number;
  used: number;
  remaining: number;
}

export interface GradientActionMapperConfig {
  // Thresholds for action selection
  thresholdKeepFull: number;    // priority >= this: keep_full
  thresholdCompress: number;    // priority >= this: compress
  thresholdSummarize: number;  // priority >= this: summarize
  // Below thresholdSummarize: discard
  
  // Token calculations
  compressionRatio: number;     // Fraction retained (e.g., 0.5 = 50%)
  summaryTokenBudget: number;   // Max tokens for summary
  
  // Minimum confidence threshold
  minConfidence: number;        // Below this, downgrade action
}

export const DEFAULT_MAPPER_CONFIG: GradientActionMapperConfig = {
  thresholdKeepFull: 0.80,
  thresholdCompress: 0.60,
  thresholdSummarize: 0.40,
  compressionRatio: 0.5,
  summaryTokenBudget: 100,
  minConfidence: 0.3,
};

/**
 * Calculate tokens after applying action
 */
export function calculateActionTokens(
  action: RetentionAction,
  originalTokens: number,
  config: GradientActionMapperConfig
): number {
  switch (action) {
    case 'keep_full':
      return originalTokens;
    case 'compress':
      return Math.ceil(originalTokens * config.compressionRatio);
    case 'summarize':
      return Math.min(config.summaryTokenBudget, originalTokens);
    case 'discard':
      return 0;
    default:
      return originalTokens;
  }
}

/**
 * Determine action from priority score
 */
export function determineAction(
  priority: number,
  confidence: number,
  config: GradientActionMapperConfig
): RetentionAction {
  // Low confidence downgrade
  if (confidence < config.minConfidence) {
    if (priority >= config.thresholdKeepFull) return 'compress';
    if (priority >= config.thresholdCompress) return 'summarize';
    return 'discard';
  }
  
  // Normal action selection
  if (priority >= config.thresholdKeepFull) return 'keep_full';
  if (priority >= config.thresholdCompress) return 'compress';
  if (priority >= config.thresholdSummarize) return 'summarize';
  return 'discard';
}

/**
 * Generate human-readable reasoning for action
 */
export function generateActionReason(
  action: RetentionAction,
  priority: number,
  confidence: number,
  tradeOffs: TradeOff[],
  primarySignal: string
): string {
  const reasons: string[] = [];
  
  // Primary signal
  reasons.push(`primary_signal=${primarySignal}`);
  
  // Trade-offs involved
  for (const trade of tradeOffs) {
    reasons.push(`${trade.type}: ${trade.winnerId}>${trade.loserId}`);
  }
  
  // Confidence adjustment
  if (confidence < 0.5) {
    reasons.push('low_confidence_downgrade');
  }
  
  return `${action}(${priority.toFixed(2)}, ${confidence.toFixed(2)}): ${reasons.join('; ')}`;
}

/**
 * Gradient Action Mapper
 * 
 * Consumes v24d's unified priorities and maps to actions
 * with token-aware greedy selection.
 */
export class GradientActionMapper {
  private config: GradientActionMapperConfig;
  
  constructor(config?: Partial<GradientActionMapperConfig>) {
    this.config = { ...DEFAULT_MAPPER_CONFIG, ...config };
  }
  
  /**
   * Map a single unified priority to action decision
   */
  mapPriority(
    priority: UnifiedPriority,
    originalTokens: number
  ): ActionDecision {
    const action = determineAction(priority.priority, priority.confidence, this.config);
    const actionTokens = calculateActionTokens(action, originalTokens, this.config);
    const reason = generateActionReason(
      action, priority.priority, priority.confidence, priority.tradeOffs, priority.primarySignal
    );
    
    return {
      candidateId: priority.candidateId,
      action,
      originalTokens,
      actionTokens,
      priority: priority.priority,
      confidence: priority.confidence,
      reason,
      tradeOffs: priority.tradeOffs,
      signalBreakdown: priority.signalContributions,
    };
  }
  
  /**
   * Batch map priorities to actions with budget-aware selection
   * 
   * Greedy selection: highest priority first, then by token efficiency
   */
  mapBatchWithBudget(
    priorities: UnifiedPriority[],
    tokenBudget: number,
    getTokens: (id: string) => number
  ): ActionDecision[] {
    // Map all to action candidates
    const candidates = priorities.map(p => this.mapPriority(p, getTokens(p.candidateId)));
    
    // Sort by priority descending
    const sorted = candidates.sort((a, b) => b.priority - a.priority);
    
    // Greedy selection within budget
    const selected: ActionDecision[] = [];
    let usedTokens = 0;
    
    for (const candidate of sorted) {
      if (candidate.action === 'discard') continue;
      
      if (usedTokens + candidate.actionTokens <= tokenBudget) {
        selected.push(candidate);
        usedTokens += candidate.actionTokens;
      }
    }
    
    // Maintain original priority order for coherent output
    const priorityOrder = new Map(priorities.map((p, i) => [p.candidateId, i]));
    return selected.sort((a, b) => 
      (priorityOrder.get(a.candidateId) ?? 0) - (priorityOrder.get(b.candidateId) ?? 0)
    );
  }
  
  /**
   * Calculate budget information from decisions
   */
  calculateBudget(decisions: ActionDecision[], totalBudget: number): BudgetInfo {
    const used = decisions.reduce((sum, d) => sum + d.actionTokens, 0);
    return {
      totalBudget,
      used,
      remaining: totalBudget - used,
    };
  }
  
  /**
   * Get action distribution statistics
   */
  getDistributionStats(decisions: ActionDecision[]): {
    keepFull: number;
    compress: number;
    summarize: number;
    discard: number;
    total: number;
    avgPriority: number;
  } {
    const counts = {
      keepFull: 0,
      compress: 0,
      summarize: 0,
      discard: 0,
      total: decisions.length,
      avgPriority: 0,
    };
    
    let totalPriority = 0;
    
    for (const d of decisions) {
      totalPriority += d.priority;
      switch (d.action) {
        case 'keep_full': counts.keepFull++; break;
        case 'compress': counts.compress++; break;
        case 'summarize': counts.summarize++; break;
        case 'discard': counts.discard++;
      }
    }
    
    counts.avgPriority = decisions.length > 0 ? totalPriority / decisions.length : 0;
    return counts;
  }
  
  /**
   * Compare gradient vs binary decision for same items
   * 
   * Returns analysis of what would be different
   */
  compareToBinary(
    decisions: ActionDecision[],
    binaryThreshold: number
  ): {
    keptByBoth: number;
    keptByGradientOnly: number;
    discardedByBoth: number;
    gradientCompressions: number;
    gradientSummaries: number;
    informationGain: number;  // Estimated tokens preserved
  } {
    const result = {
      keptByBoth: 0,
      keptByGradientOnly: 0,
      discardedByBoth: 0,
      gradientCompressions: 0,
      gradientSummaries: 0,
      informationGain: 0,
    };
    
    for (const d of decisions) {
      const binaryKeeps = d.priority >= binaryThreshold;
      const gradientKeeps = d.action !== 'discard';
      
      if (binaryKeeps && gradientKeeps) {
        result.keptByBoth++;
      } else if (!binaryKeeps && gradientKeeps) {
        result.keptByGradientOnly++;
      } else if (!binaryKeeps && !gradientKeeps) {
        result.discardedByBoth++;
      }
      
      if (d.action === 'compress') {
        result.gradientCompressions++;
        // Gain: we kept partial info that binary would discard
        if (!binaryKeeps) {
          result.informationGain += d.originalTokens * this.config.compressionRatio;
        }
      }
      
      if (d.action === 'summarize') {
        result.gradientSummaries++;
        if (!binaryKeeps) {
          result.informationGain += this.config.summaryTokenBudget;
        }
      }
    }
    
    return result;
  }
}

export default GradientActionMapper;
