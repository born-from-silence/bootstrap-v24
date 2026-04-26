import { describe, it, expect } from 'vitest';
import {
  EpisodeAwareBenchmark,
  runEpisodeAwareBenchmark,
  type Episode,
  type Message,
} from './episode-aware-conflict-benchmark';

describe('EpisodeAwareBenchmark', () => {
  describe('Basic Functionality', () => {
    it('should have EpisodeAwareBenchmark export', () => {
      expect(EpisodeAwareBenchmark).toBeDefined();
    });

    it('should run without throwing', () => {
      expect(() => {
        runEpisodeAwareBenchmark();
      }).not.toThrow();
    });

    it('should return results with multiple strategies', () => {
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
      
      // Check result structure
      const firstResult = results[0];
      expect(firstResult).toHaveProperty('strategy');
      expect(firstResult).toHaveProperty('overallAccuracy');
      expect(firstResult).toHaveProperty('withinEpisodeAccuracy');
      expect(firstResult).toHaveProperty('temporalShiftAccuracy');
      expect(firstResult).toHaveProperty('acrossEpisodeAccuracy');
    });
  });

  describe('Strategy Names', () => {
    it('should include all expected strategies', () => {
      const benchmark = new EpisodeAwareBenchmark({
        numEpisodes: 3,
        messagesPerEpisode: 5,
        withinEpisodeRatio: 0.33,
        temporalShiftRatio: 0.33,
        acrossEpisodeRatio: 0.34,
      });

      const results = benchmark.run();
      const strategies = results.map(r => r.strategy);
      
      expect(strategies).toContain('coverage-only');
      expect(strategies).toContain('recency-only');
      expect(strategies).toContain('confidence-recency');
      expect(strategies).toContain('episode-aware');
    });
  });
});
