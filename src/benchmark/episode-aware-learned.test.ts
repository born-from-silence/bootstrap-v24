import { describe, it, expect } from 'vitest';
import { 
  EpisodeAwareBenchmark,
} from './episode-aware-conflict-benchmark';
import {
  LearnedCoverageTracker,
  DEFAULT_LEARNING_CONFIG,
  runLearnedCoverageBenchmark,
} from './learned-coverage';

describe('Episode-Aware + Learned Coverage Integration', () => {
  describe('Baseline Episode-Aware', () => {
    it('should create EpisodeAwareBenchmark', () => {
      const benchmark = new EpisodeAwareBenchmark({
        numEpisodes: 5,
        messagesPerEpisode: 10,
        withinEpisodeRatio: 0.33,
        temporalShiftRatio: 0.33,
        acrossEpisodeRatio: 0.34,
      });
      expect(benchmark).toBeDefined();
    });

    it('should run benchmark and return results', () => {
      const benchmark = new EpisodeAwareBenchmark({
        numEpisodes: 5,
        messagesPerEpisode: 10,
        withinEpisodeRatio: 0.33,
        temporalShiftRatio: 0.33,
        acrossEpisodeRatio: 0.34,
      });

      const results = benchmark.run();
      expect(results).toBeDefined();
      expect(results.length).toBeGreaterThanOrEqual(4);
      
      // Check all strategies present
      const strategies = results.map(r => r.strategy);
      expect(strategies).toContain('coverage-only');
      expect(strategies).toContain('recency-only');
      expect(strategies).toContain('confidence-recency');
      expect(strategies).toContain('episode-aware');
    });

    it('should have all accuracy metrics', () => {
      const benchmark = new EpisodeAwareBenchmark({
        numEpisodes: 5,
        messagesPerEpisode: 10,
        withinEpisodeRatio: 0.33,
        temporalShiftRatio: 0.33,
        acrossEpisodeRatio: 0.34,
      });

      const results = benchmark.run();
      
      for (const result of results) {
        expect(result.overallAccuracy).toBeGreaterThanOrEqual(0);
        expect(result.overallAccuracy).toBeLessThanOrEqual(1);
        expect(result.withinEpisodeAccuracy).toBeGreaterThanOrEqual(0);
        expect(result.withinEpisodeAccuracy).toBeLessThanOrEqual(1);
        expect(result.temporalShiftAccuracy).toBeGreaterThanOrEqual(0);
        expect(result.temporalShiftAccuracy).toBeLessThanOrEqual(1);
        expect(result.acrossEpisodeAccuracy).toBeGreaterThanOrEqual(0);
        expect(result.acrossEpisodeAccuracy).toBeLessThanOrEqual(1);
      }
    });

    it('should have episode-aware beating at least one pure signal', () => {
      const benchmark = new EpisodeAwareBenchmark({
        numEpisodes: 5,
        messagesPerEpisode: 10,
        withinEpisodeRatio: 0.33,
        temporalShiftRatio: 0.33,
        acrossEpisodeRatio: 0.34,
      });

      const results = benchmark.run();
      
      const episodeAware = results.find(r => r.strategy === 'episode-aware');
      const coverage = results.find(r => r.strategy === 'coverage-only');
      const recency = results.find(r => r.strategy === 'recency-only');
      
      expect(episodeAware).toBeDefined();
      expect(coverage).toBeDefined();
      expect(recency).toBeDefined();
      
      // Episode-aware should beat at least one pure signal
      const beatsCoverage = episodeAware!.overallAccuracy > coverage!.overallAccuracy;
      const beatsRecency = episodeAware!.overallAccuracy > recency!.overallAccuracy;
      expect(beatsCoverage || beatsRecency).toBe(true);
    });
  });

  describe('Learned Coverage', () => {
    it('should initialize tracker', () => {
      const tracker = new LearnedCoverageTracker(DEFAULT_LEARNING_CONFIG);
      expect(tracker).toBeDefined();
      
      tracker.initEpisode('ep1', 0.8);
      const score = tracker.getEpisode('ep1');
      expect(score?.staticCoverage).toBe(0.8);
      expect(score?.learnedCoverage).toBe(0.8);
    });

    it('should record feedback and update scores', () => {
      const tracker = new LearnedCoverageTracker(DEFAULT_LEARNING_CONFIG);
      tracker.initEpisode('ep1', 0.9);

      // Record multiple feedback rounds
      for (let i = 1; i <= 3; i++) {
        tracker.recordFeedback({
          episodeId: 'ep1',
          staticCoverage: 0.9,
          survived: true,
          actualUtility: 0.6,
          predictionError: 0.3,
          observedAt: i,
        });
      }

      const coverage = tracker.getLearnedCoverage('ep1');
      expect(coverage).toBeLessThan(0.9); // Should adjust down from overestimation
    });

    it('should run benchmark and return correlations', () => {
      const result = runLearnedCoverageBenchmark();
      expect(result).toHaveProperty('tracker');
      expect(result).toHaveProperty('correlations');
      expect(result).toHaveProperty('errors');
      
      expect(typeof result.correlations.static).toBe('number');
      expect(typeof result.correlations.learned).toBe('number');
    });
  });

  describe('Combined Integration', () => {
    it('should calculate meaningful correlations', () => {
      const result = runLearnedCoverageBenchmark();
      expect(typeof result.correlations.static).toBe('number');
      expect(typeof result.correlations.learned).toBe('number');
      
      // v24b S51 finding: learned correlates better than static
      expect(Math.abs(result.correlations.learned)).toBeGreaterThanOrEqual(Math.abs(result.correlations.static) * 0.9);
    });
  });
});
