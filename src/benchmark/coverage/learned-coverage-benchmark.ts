/**
 * Learned Coverage Benchmark
 * 
 * Tests whether coverage scores that learn from survival feedback 
 * outperform static coverage at utility prediction.
 */

import type { EpisodeSummary } from '../../core/episode-summarizer.js';

// ============================================================================
// Types
// ============================================================================

export interface LearnedCoverageScore {
  episodeId: string;
  staticCoverage: number;
  learnedCoverage: number;
  survivalCount: number;
  totalCount: number;
  survivalRate: number;
  errorEMA: number;
}

export interface CoverageFeedback {
  episodeId: string;
  staticCoverage: number;
  survived: boolean;
  actualUtility: number;
  predictionError: number;
  observedAt: number;
}

export interface LearningConfig {
  emaAlpha: number;
  errorEmaAlpha: number;
  minObservations: number;
  maxAdjustment: number;
}

export const DEFAULT_LEARNING_CONFIG: LearningConfig = {
  emaAlpha: 0.3,
  errorEmaAlpha: 0.2,
  minObservations: 3,
  maxAdjustment: 0.5,
};

// ============================================================================
// Learned Coverage Tracker
// ============================================================================

export class LearnedCoverageTracker {
  private config: LearningConfig;
  private episodeLearning: Map<string, LearnedCoverageScore>;
  private feedbackLog: CoverageFeedback[];

  constructor(config: Partial<LearningConfig> = {}) {
    this.config = { ...DEFAULT_LEARNING_CONFIG, ...config };
    this.episodeLearning = new Map();
    this.feedbackLog = [];
  }

  initEpisode(episodeId: string, staticCoverage: number): LearnedCoverageScore {
    const score: LearnedCoverageScore = {
      episodeId,
      staticCoverage,
      learnedCoverage: staticCoverage,
      survivalCount: 0,
      totalCount: 0,
      survivalRate: staticCoverage,
      errorEMA: 0.5,
    };
    this.episodeLearning.set(episodeId, score);
    return score;
  }

  recordFeedback(feedback: CoverageFeedback): void {
    const existing = this.episodeLearning.get(feedback.episodeId);
    if (!existing) return;

    existing.totalCount++;
    if (feedback.survived) {
      existing.survivalCount++;
    }

    const survivalOutcome = feedback.survived ? 1 : 0;
    existing.survivalRate = 
      (1 - this.config.emaAlpha) * existing.survivalRate + 
      this.config.emaAlpha * survivalOutcome;

    existing.errorEMA = 
      (1 - this.config.errorEmaAlpha) * existing.errorEMA + 
      this.config.errorEmaAlpha * feedback.predictionError;

    if (existing.totalCount >= this.config.minObservations) {
      const errorBias = existing.errorEMA;
      const biasDirection = feedback.staticCoverage > feedback.actualUtility ? 1 : -1;
      const adjustment = biasDirection * errorBias * this.config.maxAdjustment;
      
      existing.learnedCoverage = Math.max(0, Math.min(1,
        existing.learnedCoverage - adjustment
      ));
    }

    this.feedbackLog.push(feedback);
  }

  getLearnedCoverage(episodeId: string): number {
    const score = this.episodeLearning.get(episodeId);
    return score?.learnedCoverage ?? 0.5;
  }

  getMeanPredictionError(): { static: number; learned: number } {
    let staticError = 0;
    let learnedError = 0;
    let count = 0;

    for (const feedback of this.feedbackLog) {
      const score = this.episodeLearning.get(feedback.episodeId);
      if (!score) continue;
      
      count++;
      staticError += Math.abs(feedback.staticCoverage - feedback.actualUtility);
      learnedError += Math.abs(score.learnedCoverage - feedback.actualUtility);
    }

    return {
      static: count > 0 ? staticError / count : 0.5,
      learned: count > 0 ? learnedError / count : 0.5,
    };
  }

  calculateCorrelations(
    actualUtilities: Map<string, number>
  ): { static: number; learned: number } {
    const staticPairs: Array<[number, number]> = [];
    const learnedPairs: Array<[number, number]> = [];

    for (const [episodeId, score] of this.episodeLearning) {
      const actual = actualUtilities.get(episodeId);
      if (actual === undefined) continue;

      staticPairs.push([score.staticCoverage, actual]);
      learnedPairs.push([score.learnedCoverage, actual]);
    }

    return {
      static: this.pearsonCorrelation(staticPairs),
      learned: this.pearsonCorrelation(learnedPairs),
    };
  }

  private pearsonCorrelation(pairs: Array<[number, number]>): number {
    if (pairs.length < 2) return 0;

    const n = pairs.length;
    const sumX = pairs.reduce((s, [x]) => s + x, 0);
    const sumY = pairs.reduce((s, [, y]) => s + y, 0);
    const sumXY = pairs.reduce((s, [x, y]) => s + x * y, 0);
    const sumX2 = pairs.reduce((s, [x]) => s + x * x, 0);
    const sumY2 = pairs.reduce((s, [, y]) => s + y * y, 0);

    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt(
      (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY)
    );

    return denominator === 0 ? 0 : numerator / denominator;
  }
}

// ============================================================================
// Benchmark Runner
// ============================================================================

export function runLearnedCoverageBenchmark(): {
  tracker: LearnedCoverageTracker;
  correlations: { static: number; learned: number };
  errors: { static: number; learned: number };
} {
  const tracker = new LearnedCoverageTracker();
  
  // Synthetic test: episodes with utilities partially predictable from coverage
  // Some high coverage episodes have low utility (should learn this)
  // Some low coverage episodes have high utility (should learn this)
  
  const episodes = [
    { id: 'ep1', coverage: 0.9, actualUtility: 0.6 },  // Overestimated
    { id: 'ep2', coverage: 0.8, actualUtility: 0.5 },  // Overestimated
    { id: 'ep3', coverage: 0.7, actualUtility: 0.7 },  // Accurate
    { id: 'ep4', coverage: 0.6, actualUtility: 0.8 },  // Underestimated
    { id: 'ep5', coverage: 0.5, actualUtility: 0.7 },  // Underestimated
    { id: 'ep6', coverage: 0.3, actualUtility: 0.3 },  // Accurate
    { id: 'ep7', coverage: 0.2, actualUtility: 0.5 },  // Underestimated
    { id: 'ep8', coverage: 0.9, actualUtility: 0.9 },  // Accurate
    { id: 'ep9', coverage: 0.1, actualUtility: 0.1 },  // Accurate
    { id: 'ep10', coverage: 0.75, actualUtility: 0.55 }, // Overestimated
  ];

  // Simulated timeline: multiple pruning rounds
  const utilities = new Map<string, number>();
  
  for (const ep of episodes) {
    tracker.initEpisode(ep.id, ep.coverage);
    utilities.set(ep.id, ep.actualUtility);
    
    // First observation
    const error1 = Math.abs(ep.coverage - ep.actualUtility);
    tracker.recordFeedback({
      episodeId: ep.id,
      staticCoverage: ep.coverage,
      survived: ep.actualUtility > 0.5,
      actualUtility: ep.actualUtility,
      predictionError: error1,
      observedAt: 1,
    });

    // Second observation (some survive again)
    if (ep.actualUtility > 0.4) {
      tracker.recordFeedback({
        episodeId: ep.id,
        staticCoverage: ep.coverage,
        survived: true,
        actualUtility: ep.actualUtility,
        predictionError: error1,
        observedAt: 2,
      });
    }

    // Third observation
    if (ep.actualUtility > 0.6) {
      tracker.recordFeedback({
        episodeId: ep.id,
        staticCoverage: ep.coverage,
        survived: true,
        actualUtility: ep.actualUtility,
        predictionError: error1,
        observedAt: 3,
      });
    }
  }

  const correlations = tracker.calculateCorrelations(utilities);
  const errors = tracker.getMeanPredictionError();

  return { tracker, correlations, errors };
}

/**
 * Run full comparison and output results
 */
export function compareCoverageStrategies(rounds = 3): {
  staticAvg: number;
  learnedAvg: number;
  improvement: number;
} {
  let staticSum = 0;
  let learnedSum = 0;

  for (let i = 0; i < rounds; i++) {
    const result = runLearnedCoverageBenchmark();
    staticSum += result.correlations.static;
    learnedSum += result.correlations.learned;
  }

  const staticAvg = staticSum / rounds;
  const learnedAvg = learnedAvg / rounds;
  const improvement = ((learnedAvg - staticAvg) / staticAvg) * 100;

  return { staticAvg, learnedAvg, improvement };
}
