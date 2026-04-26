/**
 * Memory-Manager Unified Retention Integration
 * 
 * Integrates UnifiedRetentionScorer into runtime MemoryManager pruning.
 * Session 71: Runtime pruning with unified signal fusion.
 * 
 * Replaces naive "keep N newest" with signal-aware retention decisions.
 */

import type { MemoryManager } from "./memory.js";
import { UnifiedRetentionScorer, type RetentionCandidate } from "./unified-retention-scorer.js";
import { extractSignals, estimateTokens, type RawMessage } from "./message-signal-extractor.js";
import { WeightOptimizer, type TaskType } from "./weight-optimizer.js";

export interface UnifiedPruningConfig {
  tokenBudget: number;
  taskType?: TaskType;
  useUnifiedScorer?: boolean;
  enableTradeOffs?: boolean;
}

const DEFAULT_UNIFIED_CONFIG: UnifiedPruningConfig = {
  tokenBudget: 6000,  // ~30 standard messages
  taskType: 'default',
  useUnifiedScorer: true,
  enableTradeOffs: true,
};

/**
 * Unified retention wrapper for MemoryManager
 * 
 * Purpose: Enable MemoryManager to use unified retention for pruning decisions.
 */
export class MemoryUnifiedPruner {
  private scorer: UnifiedRetentionScorer;
  private optimizer: WeightOptimizer;
  private config: UnifiedPruningConfig;

  constructor(config: Partial<UnifiedPruningConfig> = {}) {
    this.config = { ...DEFAULT_UNIFIED_CONFIG, ...config };
    this.optimizer = new WeightOptimizer();
    this.scorer = this.optimizer.createScorerForTask(this.config.taskType || 'default');
  }

  /**
   * Select messages for retention using unified scorer
   * 
   * Replacement for naive "keep N newest".
   */
  selectMessagesForRetention(
    messages: RawMessage[],
    tokenBudget?: number
  ): {
    retained: RawMessage[];
    discarded: RawMessage[];
    tradeOffs: any[];
    stats: {
      totalTokens: number;
      retainedTokens: number;
      retentionRatio: number;
      primarySignals: Record<string, number>;
    };
  } {
    const budget = tokenBudget ?? this.config.tokenBudget;
    
    // Convert to retention candidates
    const candidates: RetentionCandidate[] = messages.map(msg => ({
      id: msg.id,
      content: msg.content,
      timestamp: msg.timestamp || Date.now(),
      estimatedTokens: estimateTokens(msg),
      signals: extractSignals(msg),
    }));

    // Run unified decision
    const avgTokens = Math.floor(
      candidates.reduce((sum, c) => sum + c.estimatedTokens, 0) / candidates.length
    ) || 200;

    const result = this.scorer.decideRetention(candidates, budget, avgTokens);

    // Map back to messages
    const keptSet = new Set(result.keep.map(k => k.candidateId));
    const retained = messages.filter(m => keptSet.has(m.id));
    const discarded = messages.filter(m => !keptSet.has(m.id));

    // Calculate stats
    const totalTokens = candidates.reduce((sum, c) => sum + c.estimatedTokens, 0);
    const retainedTokens = retained.reduce((sum, m) => sum + estimateTokens(m), 0);

    // Signal distribution
    const primarySignals: Record<string, number> = {};
    for (const kept of result.keep) {
      const signal = kept.primarySignal;
      primarySignals[signal] = (primarySignals[signal] || 0) + 1;
    }

    return {
      retained,
      discarded,
      tradeOffs: this.config.enableTradeOffs ? result.tradeOffs : [],
      stats: {
        totalTokens,
        retainedTokens,
        retentionRatio: retained.length / messages.length,
        primarySignals,
      },
    };
  }

  /**
   * Get pruning recommendation for MemoryManager
   * 
   * Returns count of messages to keep (vs actual selection).
   * Used for compatibility with existing MemoryManager interface.
   */
  recommendKeepCount(
    messageCount: number,
    currentTokens: number,
    tokenBudget: number
  ): number {
    // If under budget, keep all
    if (currentTokens <= tokenBudget) {
      return messageCount;
    }

    // Estimate how many standard messages fit
    const avgTokens = Math.floor(currentTokens / messageCount);
    return Math.floor(tokenBudget / avgTokens);
  }

  /**
   * Get unified scorer instance for custom operations
   */
  getScorer(): UnifiedRetentionScorer {
    return this.scorer;
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<UnifiedPruningConfig>): void {
    this.config = { ...this.config, ...config };
    
    // Re-create scorer if task type changed
    if (config.taskType) {
      this.scorer = this.optimizer.createScorerForTask(config.taskType);
    }
  }

  /**
   * Get current configuration
   */
  getConfig(): UnifiedPruningConfig {
    return { ...this.config };
  }
}

export default MemoryUnifiedPruner;
