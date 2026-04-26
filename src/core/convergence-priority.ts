/**
 * Convergence-Based Retention Priority Calculator
 * 
 * Hypothesis: Messages that enable faster pattern convergence 
 * have higher retention utility.
 * 
 * This treats memory retention as meta-learning: episodes that 
 * "teach" the system more efficiently (faster convergence) 
 * are prioritized for retention.
 */

export type ConvergenceSpeed = 'instant' | 'fast' | 'medium' | 'slow' | 'failed';
export type RetentionPriority = 'critical' | 'high' | 'medium' | 'low' | 'discardable';

export interface ConvergenceEvent {
  episodeId: string;
  patternType: string;      // e.g., 'temporal-shift', 'coverage-conflict'
  startTimestamp: number;
  convergenceTimestamp: number;
  samplesToConverge: number;
  finalVariance: number;    // 0-1, variance at convergence
  targetConfidence: number; // 0.9 for 90% confidence
}

export interface ConvergenceMetrics {
  episodeId: string;
  meanSamplesToConverge: number;
  convergenceSpeed: ConvergenceSpeed;
  speedRank: number;          // 0-1, higher = faster
  patternDiversity: number;   // How many distinct pattern types
  varianceStability: number;  // Low variance variance = stable learning
  metaLearningScore: number;  // Overall learning efficiency signal
}

export interface RetentionDecision {
  episodeId: string;
  priority: RetentionPriority;
  score: number;              // Normalized 0-1
  reason: string;
  recommendedAction: 'keep-critical' | 'keep-high' | 'keep-medium' | 'periodic-review' | 'discard';
}

// Convergence speed thresholds (samples needed)
const CONVERGENCE_THRESHOLDS = {
  instant: 1,     // 1 sample
  fast: 5,        // 2-5 samples
  medium: 15,     // 6-15 samples
  slow: 50,       // 16-50 samples
  failed: Infinity, // >50 samples
};

// Speed scores (normalized 0-1)
const SPEED_SCORES: Record<ConvergenceSpeed, number> = {
  instant: 1.0,
  fast: 0.8,
  medium: 0.5,
  slow: 0.2,
  failed: 0.0,
};

/**
 * Calculates convergence metrics from episode events
 */
export class ConvergenceTracker {
  private events: Map<string, ConvergenceEvent[]> = new Map();
  private metrics: Map<string, ConvergenceMetrics> = new Map();

  /**
   * Record a convergence event
   */
  recordConvergence(event: ConvergenceEvent): void {
    const existing = this.events.get(event.episodeId) ?? [];
    existing.push(event);
    this.events.set(event.episodeId, existing);
    
    // Recalculate metrics
    this.calculateMetrics(event.episodeId);
  }

  /**
   * Calculate convergence metrics for an episode
   */
  private calculateMetrics(episodeId: string): ConvergenceMetrics {
    const events = this.events.get(episodeId) ?? [];
    if (events.length === 0) {
      return {
        episodeId,
        meanSamplesToConverge: Infinity,
        convergenceSpeed: 'failed',
        speedRank: 0,
        patternDiversity: 0,
        varianceStability: 0,
        metaLearningScore: 0,
      };
    }

    const meanSamples = events.reduce((s, e) => s + e.samplesToConverge, 0) / events.length;
    const speed = this.classifySpeed(meanSamples);
    
    // Pattern diversity: distinct pattern types
    const patternTypes = new Set(events.map(e => e.patternType));
    const diversity = patternTypes.size / Math.max(1, events.length * 0.3); // Normalize
    
    // Variance stability: low variance in final variances = stable learning
    const variances = events.map(e => e.finalVariance);
    const varianceOfVariance = this.calculateVariance(variances);
    const stability = Math.max(0, 1 - varianceOfVariance);
    
    // Meta-learning score: combines speed, diversity, stability
    // Messages that enable fast convergence of diverse, stable patterns = high value
    const metaScore = (
      SPEED_SCORES[speed] * 0.5 +
      Math.min(1, diversity) * 0.3 +
      stability * 0.2
    );

    const metrics: ConvergenceMetrics = {
      episodeId,
      meanSamplesToConverge: meanSamples,
      convergenceSpeed: speed,
      speedRank: SPEED_SCORES[speed],
      patternDiversity: Math.min(1, diversity),
      varianceStability: stability,
      metaLearningScore: metaScore,
    };

    this.metrics.set(episodeId, metrics);
    return metrics;
  }

  /**
   * Classify convergence speed
   */
  private classifySpeed(samples: number): ConvergenceSpeed {
    if (samples <= CONVERGENCE_THRESHOLDS.instant) return 'instant';
    if (samples <= CONVERGENCE_THRESHOLDS.fast) return 'fast';
    if (samples <= CONVERGENCE_THRESHOLDS.medium) return 'medium';
    if (samples <= CONVERGENCE_THRESHOLDS.slow) return 'slow';
    return 'failed';
  }

  /**
   * Calculate variance
   */
  private calculateVariance(values: number[]): number {
    if (values.length < 2) return 0;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const squaredDiffs = values.map(v => Math.pow(v - mean, 2));
    return squaredDiffs.reduce((a, b) => a + b, 0) / values.length;
  }

  /**
   * Get metrics for an episode
   */
  getMetrics(episodeId: string): ConvergenceMetrics | undefined {
    return this.metrics.get(episodeId);
  }

  /**
   * Get all tracked episodes sorted by meta-learning score
   */
  getRankedEpisodes(): ConvergenceMetrics[] {
    return Array.from(this.metrics.values())
      .sort((a, b) => b.metaLearningScore - a.metaLearningScore);
  }

  /**
   * Calculate retention decision for an episode
   */
  calculateRetentionPriority(episodeId: string): RetentionDecision {
    const metrics = this.metrics.get(episodeId);
    if (!metrics) {
      return {
        episodeId,
        priority: 'medium',
        score: 0.5,
        reason: 'No convergence data available',
        recommendedAction: 'keep-medium',
      };
    }

    const score = metrics.metaLearningScore;
    let priority: RetentionPriority;
    let action: RetentionDecision['recommendedAction'];
    let reason: string;

    if (score >= 0.85) {
      priority = 'critical';
      action = 'keep-critical';
      reason = `Fast convergence (${metrics.convergenceSpeed}) with diverse patterns`;
    } else if (score >= 0.65) {
      priority = 'high';
      action = 'keep-high';
      reason = `Good convergence speed with stable patterns`;
    } else if (score >= 0.4) {
      priority = 'medium';
      action = 'keep-medium';
      reason = 'Moderate learning efficiency';
    } else if (score >= 0.2) {
      priority = 'low';
      action = 'periodic-review';
      reason = `Slow convergence (${metrics.convergenceSpeed}), marginal value`;
    } else {
      priority = 'discardable';
      action = 'discard';
      reason = `Failed/poor convergence (${metrics.convergenceSpeed})`;
    }

    return {
      episodeId,
      priority,
      score,
      reason,
      recommendedAction: action,
    };
  }

  /**
   * Get retention decisions for all episodes
   */
  getAllRetentionDecisions(): RetentionDecision[] {
    return Array.from(this.metrics.keys())
      .map(id => this.calculateRetentionPriority(id))
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Export statistics for benchmarking
   */
  exportStats(): {
    totalEpisodes: number;
    speedDistribution: Record<ConvergenceSpeed, number>;
    meanMetaScore: number;
    topEpisodes: string[];
  } {
    const allMetrics = Array.from(this.metrics.values());
    const speedDist: Record<ConvergenceSpeed, number> = {
      instant: 0,
      fast: 0,
      medium: 0,
      slow: 0,
      failed: 0,
    };
    
    for (const m of allMetrics) {
      speedDist[m.convergenceSpeed]++;
    }

    const meanScore = allMetrics.length > 0
      ? allMetrics.reduce((s, m) => s + m.metaLearningScore, 0) / allMetrics.length
      : 0;

    const top = this.getRankedEpisodes().slice(0, 5).map(m => m.episodeId);

    return {
      totalEpisodes: allMetrics.length,
      speedDistribution: speedDist,
      meanMetaScore: meanScore,
      topEpisodes: top,
    };
  }
}

/**
 * Factory for creating synthetic convergence events for testing
 */
export function createSyntheticConvergenceData(tracker: ConvergenceTracker): void {
  // Fast-converging episodes (high priority)
  tracker.recordConvergence({
    episodeId: 'ep-fast-1',
    patternType: 'temporal-shift',
    startTimestamp: Date.now() - 100000,
    convergenceTimestamp: Date.now(),
    samplesToConverge: 3,
    finalVariance: 0.8,
    targetConfidence: 0.9,
  });
  tracker.recordConvergence({
    episodeId: 'ep-fast-1',
    patternType: 'coverage-conflict',
    startTimestamp: Date.now() - 100000,
    convergenceTimestamp: Date.now(),
    samplesToConverge: 2,
    finalVariance: 0.7,
    targetConfidence: 0.9,
  });

  // Medium-converging episodes
  tracker.recordConvergence({
    episodeId: 'ep-medium-1',
    patternType: 'temporal-shift',
    startTimestamp: Date.now() - 200000,
    convergenceTimestamp: Date.now(),
    samplesToConverge: 12,
    finalVariance: 0.5,
    targetConfidence: 0.9,
  });

  // Slow-failing episodes (low priority)
  tracker.recordConvergence({
    episodeId: 'ep-slow-1',
    patternType: 'coverage-conflict',
    startTimestamp: Date.now() - 500000,
    convergenceTimestamp: Date.now(),
    samplesToConverge: 45,
    finalVariance: 0.2,
    targetConfidence: 0.9,
  });

  // Instant-converging (highest priority)
  tracker.recordConvergence({
    episodeId: 'ep-instant-1',
    patternType: 'clear-distinction',
    startTimestamp: Date.now() - 50000,
    convergenceTimestamp: Date.now(),
    samplesToConverge: 1,
    finalVariance: 0.9,
    targetConfidence: 0.9,
  });
}
