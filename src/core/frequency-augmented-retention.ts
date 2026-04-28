/**
 * Frequency-Augmented Retention: Hypothesis 1 Testing
 * 
 * Hypothesis: Messages with high "access frequency in recent window" 
 * predict future utility better than recency alone.
 * 
 * Based on cache eviction research: LFU (Least Frequently Used) and 
 * ARC (Adaptive Replacement Cache) algorithms outperform pure LRU.
 * 
 * This module extends MultiSignalMemoryJudge with frequency-aware scoring
 * and provides comparative testing against baseline.
 */

import type { RetentionCandidate } from "./multi-signal-judge.js";

export interface AccessEvent {
  messageId: string;
  timestamp: number;
  context?: string; // What triggered the access (retrieval, summary, etc.)
}

export interface FrequencyMetrics {
  totalAccesses: number;
  recentWindowAccesses: number; // Within last N messages
  uniqueContexts: Set<string>;
  lastAccessTime: number;
  accessVelocity: number; // accesses per minute (rate of change)
}

export interface FrequencyScoredCandidate extends RetentionCandidate {
  frequencyMetrics: FrequencyMetrics;
  frequencyScore: number; // 0-1 incorporating recency + frequency
  scoreBreakdown: {
    recency: number;
    frequency: number;
    velocity: number; // rate of change in access
    combined: number;
  };
}

// Configuration for frequency scoring
export interface FrequencyConfig {
  // Window for "recent" frequency counting
  recentWindowSize: number; // number of messages
  
  // Recency half-life in ms
  recencyHalflife: number;
  
  // Weights for combined score
  weights: {
    recency: number;
    frequency: number;
    velocity: number;
  };
}

export const DEFAULT_FREQUENCY_CONFIG: FrequencyConfig = {
  recentWindowSize: 50,
  recencyHalflife: 5 * 60 * 1000, // 5 minutes
  weights: {
    recency: 0.4,
    frequency: 0.4,
    velocity: 0.2,
  },
};

/**
 * Frequency-Augmented Retention Scorer
 * 
 * Tracks message access patterns and scores retention candidates
 * using recency + frequency, not just recency.
 */
export class FrequencyAugmentedScorer {
  private config: FrequencyConfig;
  private accessHistory: AccessEvent[] = [];
  private messageAccessCounts: Map<string, number> = new Map();
  private currentTime: number = Date.now();
  
  // Track which messages would have been kept under different strategies
  private retentionDecisions: Array<{
    timestamp: number;
    messageId: string;
    pureRecencyScore: number;
    frequencyScore: number;
    actuallyKept: boolean;
  }> = [];

  constructor(config: Partial<FrequencyConfig> = {}) {
    this.config = { ...DEFAULT_FREQUENCY_CONFIG, ...config };
    this.normalizeWeights();
  }

  private normalizeWeights(): void {
    const sum = Object.values(this.config.weights).reduce((a, b) => a + b, 0);
    if (sum === 0) return;
    this.config.weights = {
      recency: this.config.weights.recency / sum,
      frequency: this.config.weights.frequency / sum,
      velocity: this.config.weights.velocity / sum,
    };
  }

  /**
   * Record that a message was accessed
   */
  recordAccess(event: AccessEvent): void {
    this.accessHistory.push(event);
    
    const currentCount = this.messageAccessCounts.get(event.messageId) || 0;
    this.messageAccessCounts.set(event.messageId, currentCount + 1);
    
    // Prune old access history to manage memory
    const cutoff = this.currentTime - (this.config.recentWindowSize * 60000); // approximate
    this.accessHistory = this.accessHistory.filter(e => e.timestamp > cutoff);
  }

  /**
   * Calculate frequency metrics for a message
   */
  calculateFrequencyMetrics(messageId: string, messageTimestamp: number): FrequencyMetrics {
    const totalAccesses = this.messageAccessCounts.get(messageId) || 0;
    
    // Count accesses in recent window
    const windowStart = this.currentTime - this.config.recentWindowSize * 60000;
    const recentWindowAccesses = this.accessHistory.filter(
      e => e.messageId === messageId && e.timestamp > windowStart
    ).length;
    
    // Unique contexts this message was accessed in
    const uniqueContexts = new Set(
      this.accessHistory
        .filter(e => e.messageId === messageId)
        .map(e => e.context || 'unknown')
    );
    
    // Last access time
    const accesses = this.accessHistory.filter(e => e.messageId === messageId);
    const lastAccessTime = accesses.length > 0 
      ? accesses[accesses.length - 1]!.timestamp 
      : messageTimestamp;
    
    // Access velocity: accesses per minute
    const timeSpan = Math.max(1, this.currentTime - messageTimestamp);
    const accessVelocity = (totalAccesses / timeSpan) * 60000;

    return {
      totalAccesses,
      recentWindowAccesses,
      uniqueContexts,
      lastAccessTime,
      accessVelocity,
    };
  }

  /**
   * Score a single candidate using frequency-augmented formula
   */
  scoreCandidate(candidate: RetentionCandidate): FrequencyScoredCandidate {
    const metrics = this.calculateFrequencyMetrics(candidate.id, candidate.timestamp);
    
    // Pure recency score (exponential decay)
    const age = this.currentTime - candidate.timestamp;
    const rawRecency = Math.exp(-age / this.config.recencyHalflife);
    
    // Frequency score: logarithmic scale diminishing returns
    const rawFrequency = Math.min(1.0, Math.log(metrics.totalAccesses + 1) / Math.log(10));
    
    // Velocity score: is access rate accelerating?
    // Compare recent window to total - if higher, we're accelerating
    const totalExpectedPerWindow = metrics.totalAccesses * 
      (this.config.recentWindowSize / Math.max(1, this.accessHistory.length));
    const velocityRatio = metrics.recentWindowAccesses / Math.max(0.1, totalExpectedPerWindow);
    const rawVelocity = Math.min(1.0, velocityRatio);
    
    // Combined score
    const combined = 
      rawRecency * this.config.weights.recency +
      rawFrequency * this.config.weights.frequency +
      rawVelocity * this.config.weights.velocity;

    return {
      ...candidate,
      frequencyMetrics: metrics,
      frequencyScore: combined,
      scoreBreakdown: {
        recency: rawRecency,
        frequency: rawFrequency,
        velocity: rawVelocity,
        combined,
      },
    };
  }

  /**
   * Compare pure recency vs frequency-augmented scoring
   * Returns both scores for analysis
   */
  compareStrategies(candidates: RetentionCandidate[]): {
    pureRecencyRanking: Array<{ id: string; score: number }>;
    frequencyRanking: Array<{ id: string; score: number }>;
    differences: Array<{
      id: string;
      recencyRank: number;
      frequencyRank: number;
      rankChange: number;
      metrics: FrequencyMetrics;
    }>;
  } {
    // Score all candidates
    const scored = candidates.map(c => this.scoreCandidate(c));
    
    // Sort by pure recency
    const pureRecencyRanking = [...scored]
      .sort((a, b) => b.scoreBreakdown.recency - a.scoreBreakdown.recency)
      .map((s, idx) => ({ id: s.id, score: s.scoreBreakdown.recency, rank: idx }));
    
    // Sort by frequency-augmented
    const frequencyRanking = [...scored]
      .sort((a, b) => b.frequencyScore - a.frequencyScore)
      .map((s, idx) => ({ id: s.id, score: s.frequencyScore, rank: idx }));
    
    // Calculate rank changes
    const recencyRankMap = new Map(pureRecencyRanking.map(r => [r.id, r.rank]));
    const frequencyRankMap = new Map(frequencyRanking.map(r => [r.id, r.rank]));
    
    const differences = scored.map(s => {
      const recencyRank = recencyRankMap.get(s.id)!;
      const frequencyRank = frequencyRankMap.get(s.id)!;
      return {
        id: s.id,
        recencyRank,
        frequencyRank,
        rankChange: recencyRank - frequencyRank, // positive = improved rank with frequency
        metrics: s.frequencyMetrics,
      };
    });

    return {
      pureRecencyRanking: pureRecencyRanking.map(r => ({ id: r.id, score: r.score })),
      frequencyRanking: frequencyRanking.map(r => ({ id: r.id, score: r.score })),
      differences: differences.sort((a, b) => Math.abs(b.rankChange) - Math.abs(a.rankChange)),
    };
  }

  /**
   * Select survivors using frequency-augmented scoring
   */
  selectSurvivors(
    candidates: RetentionCandidate[],
    tokenBudget: number
  ): {
    survivors: string[]; // message IDs
    analysis: {
      totalCandidates: number;
      selectedByFrequency: number;
      wouldMissByRecency: number; // good candidates frequency would save
      metrics: ReturnType<typeof this.compareStrategies>;
    };
  } {
    const scored = candidates.map(c => this.scoreCandidate(c));
    
    // Sort by frequency score
    const sorted = scored.sort((a, b) => b.frequencyScore - a.frequencyScore);
    
    // Greedily select within budget
    const survivors: string[] = [];
    let tokensUsed = 0;
    
    for (const candidate of sorted) {
      if (tokensUsed + candidate.tokens <= tokenBudget) {
        survivors.push(candidate.id);
        tokensUsed += candidate.tokens;
      }
    }

    // Compare with what pure recency would select
    const recencySorted = scored.sort((a, b) => b.scoreBreakdown.recency - a.scoreBreakdown.recency);
    const recencySurvivors = new Set<string>();
    let recencyTokens = 0;
    for (const candidate of recencySorted) {
      if (recencyTokens + candidate.tokens <= tokenBudget) {
        recencySurvivors.add(candidate.id);
        recencyTokens += candidate.tokens;
      }
    }

    const frequencySurvivors = new Set(survivors);
    const wouldMissByRecency = [...frequencySurvivors].filter(id => !recencySurvivors.has(id));

    return {
      survivors,
      analysis: {
        totalCandidates: candidates.length,
        selectedByFrequency: survivors.length,
        wouldMissByRecency: wouldMissByRecency.length,
        metrics: this.compareStrategies(candidates),
      },
    };
  }

  /**
   * Export experiment results for analysis
   */
  exportTelemetry(): {
    config: FrequencyConfig;
    accessHistorySummary: {
      totalEvents: number;
      uniqueMessages: number;
      eventsPerMessage: number;
    };
    weightConfiguration: FrequencyConfig['weights'];
  } {
    return {
      config: this.config,
      accessHistorySummary: {
        totalEvents: this.accessHistory.length,
        uniqueMessages: this.messageAccessCounts.size,
        eventsPerMessage: this.accessHistory.length / Math.max(1, this.messageAccessCounts.size),
      },
      weightConfiguration: this.config.weights,
    };
  }
}

export default FrequencyAugmentedScorer;
