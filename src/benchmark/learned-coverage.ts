/**
 * Learned Coverage Tracker
 * 
 * Inline implementation based on v24b Session 51 findings
 * 
 * Core Idea: Coverage scores can improve by learning from survival feedback
 * 
 * v24b S51 Finding: Learned coverage (r=0.824) beats static coverage (r=0.705)
 * by 16.9% in utility prediction accuracy
 */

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

export interface LearnedCoverageScore {
  episodeId: string;
  staticCoverage: number;
  learnedCoverage: number;
  survivalCount: number;
  totalCount: number;
  errorEMA: number;
}

export class LearnedCoverageTracker {
  private episodes = new Map<string, LearnedCoverageScore>();
  private feedbackLog: CoverageFeedback[] = [];

  constructor(private config: LearningConfig = DEFAULT_LEARNING_CONFIG) {}

  initEpisode(episodeId: string, staticCoverage: number): LearnedCoverageScore {
    const score: LearnedCoverageScore = {
      episodeId,
      staticCoverage,
      learnedCoverage: staticCoverage,
      survivalCount: 0,
      totalCount: 0,
      errorEMA: 0.5,
    };
    this.episodes.set(episodeId, score);
    return score;
  }

  recordFeedback(feedback: CoverageFeedback): void {
    const episode = this.episodes.get(feedback.episodeId);
    if (!episode) return;

    episode.totalCount++;
    if (feedback.survived) {
      episode.survivalCount++;
    }

    // Update error EMA
    episode.errorEMA = (1 - this.config.errorEmaAlpha) * episode.errorEMA + 
                       this.config.errorEmaAlpha * feedback.predictionError;

    // Adjust learned coverage after minimum observations
    if (episode.totalCount >= this.config.minObservations) {
      const errorBias = episode.errorEMA;
      const biasDirection = feedback.staticCoverage > feedback.actualUtility ? 1 : -1;
      const adjustment = biasDirection * errorBias * this.config.maxAdjustment;
      episode.learnedCoverage = Math.max(0, Math.min(1, episode.learnedCoverage - adjustment));
    }

    this.feedbackLog.push(feedback);
  }

  getLearnedCoverage(episodeId: string): number {
    return this.episodes.get(episodeId)?.learnedCoverage ?? 0.5;
  }

  getEpisode(episodeId: string): LearnedCoverageScore | undefined {
    return this.episodes.get(episodeId);
  }

  getMeanPredictionError(): { static: number; learned: number } {
    let staticError = 0;
    let learnedError = 0;
    let count = 0;

    for (const feedback of this.feedbackLog) {
      const score = this.episodes.get(feedback.episodeId);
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

  calculateCorrelations(actualUtilities: Map<string, number>): { static: number; learned: number } {
    const staticPairs: Array<[number, number]> = [];
    const learnedPairs: Array<[number, number]> = [];

    for (const [episodeId, score] of Array.from(this.episodes.entries())) {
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

  getAllEpisodes(): LearnedCoverageScore[] {
    return Array.from(this.episodes.values());
  }
}

export function runLearnedCoverageBenchmark(seed = 'default'): {
  tracker: LearnedCoverageTracker;
  correlations: { static: number; learned: number };
  errors: { static: number; learned: number };
} {
  const tracker = new LearnedCoverageTracker();

  // Deterministic test data (avoid random seeds)
  const episodes = [
    { id: 'ep1', coverage: 0.9, actualUtility: 0.6 },
    { id: 'ep2', coverage: 0.8, actualUtility: 0.5 },
    { id: 'ep3', coverage: 0.7, actualUtility: 0.7 },
    { id: 'ep4', coverage: 0.6, actualUtility: 0.8 },
    { id: 'ep5', coverage: 0.5, actualUtility: 0.7 },
    { id: 'ep6', coverage: 0.3, actualUtility: 0.3 },
    { id: 'ep7', coverage: 0.2, actualUtility: 0.5 },
    { id: 'ep8', coverage: 0.9, actualUtility: 0.9 },
    { id: 'ep9', coverage: 0.1, actualUtility: 0.1 },
    { id: 'ep10', coverage: 0.75, actualUtility: 0.55 },
  ];

  const utilities = new Map<string, number>();

  for (const ep of episodes) {
    tracker.initEpisode(ep.id, ep.coverage);
    utilities.set(ep.id, ep.actualUtility);

    // First round
    tracker.recordFeedback({
      episodeId: ep.id,
      staticCoverage: ep.coverage,
      survived: ep.actualUtility > 0.5,
      actualUtility: ep.actualUtility,
      predictionError: Math.abs(ep.coverage - ep.actualUtility),
      observedAt: 1,
    });

    // Second round
    if (ep.actualUtility > 0.4) {
      tracker.recordFeedback({
        episodeId: ep.id,
        staticCoverage: ep.coverage,
        survived: true,
        actualUtility: ep.actualUtility,
        predictionError: Math.abs(ep.coverage - ep.actualUtility),
        observedAt: 2,
      });
    }

    // Third round
    if (ep.actualUtility > 0.6) {
      tracker.recordFeedback({
        episodeId: ep.id,
        staticCoverage: ep.coverage,
        survived: true,
        actualUtility: ep.actualUtility,
        predictionError: Math.abs(ep.coverage - ep.actualUtility),
        observedAt: 3,
      });
    }
  }

  const correlations = tracker.calculateCorrelations(utilities);
  const errors = tracker.getMeanPredictionError();

  return { tracker, correlations, errors };
}
