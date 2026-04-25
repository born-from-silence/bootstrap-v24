/**
 * Learned Coverage Benchmark Tests
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  LearnedCoverageTracker, 
  DEFAULT_LEARNING_CONFIG,
  runLearnedCoverageBenchmark
} from './learned-coverage-benchmark.js';

describe('LearnedCoverageTracker', () => {
  let tracker: LearnedCoverageTracker;

  beforeEach(() => {
    tracker = new LearnedCoverageTracker(DEFAULT_LEARNING_CONFIG);
  });

  describe('initialization', () => {
    it('should initialize episode with static = learned coverage', () => {
      const score = tracker.initEpisode('ep1', 0.8);
      expect(score.staticCoverage).toBe(0.8);
      expect(score.learnedCoverage).toBe(0.8);
      expect(score.survivalCount).toBe(0);
      expect(score.totalCount).toBe(0);
    });
  });

  describe('feedback learning', () => {
    it('should update survival rate on feedback', () => {
      tracker.initEpisode('ep1', 0.8);
      tracker.recordFeedback({
        episodeId: 'ep1',
        staticCoverage: 0.8,
        survived: true,
        actualUtility: 0.7,
        predictionError: 0.1,
        observedAt: 1,
      });

      const coverage = tracker.getLearnedCoverage('ep1');
      expect(coverage).toBe(0.8); // Not yet adjusted (minObservations)
    });

    it('should adjust learned coverage after min observations', () => {
      tracker.initEpisode('ep1', 0.9);  // Overestimated
      
      // Simulate 3 rounds where coverage overestimates
      for (let i = 1; i <= 3; i++) {
        tracker.recordFeedback({
          episodeId: 'ep1',
          staticCoverage: 0.9,
          survived: true,
          actualUtility: 0.6,  // Actual is lower
          predictionError: 0.3,
          observedAt: i,
        });
      }

      const coverage = tracker.getLearnedCoverage('ep1');
      // Should have adjusted downward
      expect(coverage).toBeLessThan(0.9);
    });

    it('should return default 0.5 for unknown episodes', () => {
      expect(tracker.getLearnedCoverage('unknown')).toBe(0.5);
    });
  });

  describe('correlation calculation', () => {
    it('should calculate correlations between coverage and utility', () => {
      const episodes = [
        { id: 'ep1', coverage: 0.9, utility: 0.9 },
        { id: 'ep2', coverage: 0.8, utility: 0.7 },
        { id: 'ep3', coverage: 0.7, utility: 0.8 },
      ];

      const utilities = new Map<string, number>();
      for (const ep of episodes) {
        tracker.initEpisode(ep.id, ep.coverage);
        utilities.set(ep.id, ep.utility);
      }

      const correlations = tracker.calculateCorrelations(utilities);
      expect(correlations.static).toBeGreaterThan(-1);
      expect(correlations.static).toBeLessThan(1);
    });
  });

  describe('error calculation', () => {
    it('should track prediction errors for static vs learned', () => {
      tracker.initEpisode('ep1', 0.9);
      tracker.recordFeedback({
        episodeId: 'ep1',
        staticCoverage: 0.9,
        survived: true,
        actualUtility: 0.5,
        predictionError: 0.4,
        observedAt: 1,
      });

      const errors = tracker.getMeanPredictionError();
      expect(errors.static).toBeGreaterThan(0);
    });
  });
});

describe('Learned Coverage Benchmark', () => {
  it('should run benchmark and return results', () => {
    const result = runLearnedCoverageBenchmark();
    
    expect(result).toHaveProperty('tracker');
    expect(result).toHaveProperty('correlations');
    expect(result).toHaveProperty('errors');
    
    expect(typeof result.correlations.static).toBe('number');
    expect(typeof result.correlations.learned).toBe('number');
    expect(typeof result.errors.static).toBe('number');
    expect(typeof result.errors.learned).toBe('number');
  });

  it('should compare learned vs static correlation', () => {
    const result = runLearnedCoverageBenchmark();
    
    console.log('Static correlation:', result.correlations.static.toFixed(3));
    console.log('Learned correlation:', result.correlations.learned.toFixed(3));
    console.log('Static error:', result.errors.static.toFixed(3));
    console.log('Learned error:', result.errors.learned.toFixed(3));

    // Test that we have valid correlations
    expect(Math.abs(result.correlations.static)).toBeLessThanOrEqual(1);
    expect(Math.abs(result.correlations.learned)).toBeLessThanOrEqual(1);
  });
});
