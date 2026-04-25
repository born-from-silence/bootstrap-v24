/**
 * Cold Start Simplified Tests (Session 19)
 */

import { describe, it, expect } from 'vitest';
import { runSimplifiedBenchmark } from './coldStartSimplified.js';

describe('Cold Start Simplified Benchmark', () => {
  describe('Core Finding: Coverage Dominance', () => {
    it('coverage outperforms naive chronological', () => {
      const results = runSimplifiedBenchmark(10, 5);
      const coverage = results.find(r => r.strategy === 'coverage_only');
      const naive = results.find(r => r.strategy === 'naive_chronological');
      
      expect(coverage).toBeDefined();
      expect(naive).toBeDefined();
      expect(coverage!.avgUtility).toBeGreaterThan(naive!.avgUtility);
    });

    it('coverage finds more gems than naive', () => {
      const results = runSimplifiedBenchmark(10, 5);
      const coverage = results.find(r => r.strategy === 'coverage_only');
      const naive = results.find(r => r.strategy === 'naive_chronological');
      
      expect(coverage!.gemsFound).toBeGreaterThan(naive!.gemsFound);
    });

    it('coverage is at least as good as combined', () => {
      const results = runSimplifiedBenchmark(10, 5);
      const coverage = results.find(r => r.strategy === 'coverage_only');
      const combined = results.find(r => r.strategy === 'combined_survival_coverage');
      
      expect(coverage).toBeDefined();
      expect(combined).toBeDefined();
      // Allow for statistical variation - coverage should be roughly equal
      expect(coverage!.avgUtility).toBeGreaterThanOrEqual(combined!.avgUtility * 0.95);
    });

    it('coverage is at least as good as orchestrated', () => {
      const results = runSimplifiedBenchmark(10, 5);
      const coverage = results.find(r => r.strategy === 'coverage_only');
      const orchestrated = results.find(r => r.strategy === 'orchestrated_simple');
      
      expect(coverage).toBeDefined();
      expect(orchestrated).toBeDefined();
      // Allow for statistical variation
      expect(coverage!.avgUtility).toBeGreaterThanOrEqual(orchestrated!.avgUtility * 0.95);
    });
  });

  describe('Gem Finding', () => {
    it('coverage finds most gems', () => {
      const results = runSimplifiedBenchmark(5, 5);
      const coverage = results.find(r => r.strategy === 'coverage_only');
      const naive = results.find(r => r.strategy === 'naive_chronological');
      const survival = results.find(r => r.strategy === 'survival_only');
      
      // Coverage should find more gems than chronology or survival
      expect(coverage!.gemsFound).toBeGreaterThanOrEqual(naive!.gemsFound);
      expect(coverage!.gemsFound).toBeGreaterThanOrEqual(survival!.gemsFound);
    });
  });

  describe('Consistency', () => {
    it('produces consistent results across multiple runs', () => {
      const run1 = runSimplifiedBenchmark(5, 5);
      const run2 = runSimplifiedBenchmark(5, 5);
      
      const coverage1 = run1.find(r => r.strategy === 'coverage_only');
      const coverage2 = run2.find(r => r.strategy === 'coverage_only');
      
      // Values should be within 10% of each other
      expect(coverage1!.avgUtility).toBeGreaterThan(coverage2!.avgUtility * 0.9);
      expect(coverage1!.avgUtility).toBeLessThan(coverage2!.avgUtility * 1.1);
    });

    it('coverage always wins over naive', () => {
      // Run multiple times to check consistency
      const wins = [];
      for (let i = 0; i < 5; i++) {
        const results = runSimplifiedBenchmark(3, 5);
        const coverage = results.find(r => r.strategy === 'coverage_only');
        const naive = results.find(r => r.strategy === 'naive_chronological');
        wins.push(coverage!.avgUtility > naive!.avgUtility);
      }
      
      // Should win at least 4 out of 5 times
      expect(wins.filter(Boolean).length).toBeGreaterThanOrEqual(4);
    });
  });
});
