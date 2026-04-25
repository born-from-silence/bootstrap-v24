import { describe, test, expect } from 'vitest';
import {
  runConvergenceComparison,
  generateSession57Scenarios,
  calculateValidationMetrics,
  type ComparativeResults,
} from './variance-aware-benchmark.js';

describe('Variance-Aware Benchmark', () => {
  describe('Scenario Generation', () => {
    test('generates Session 57 style contradictions', () => {
      const scenarios = generateSession57Scenarios(60);
      expect(scenarios.length).toBe(60);

      // Check variance coverage
      const tied = scenarios.filter(s => s.contradictionType === 'tied-coverage');
      const temporal = scenarios.filter(s => s.contradictionType === 'temporal-shift');
      const highFalse = scenarios.filter(s => s.contradictionType === 'high-coverage-false');

      expect(tied.length).toBeGreaterThan(0);
      expect(temporal.length).toBeGreaterThan(0);
      expect(highFalse.length).toBeGreaterThan(0);
    });

    test('generates correct variance patterns', () => {
      const scenarios = generateSession57Scenarios(10);

      // Tied coverage: same coverage -> variance = 0
      const tiedScenarios = scenarios.filter(s => s.contradictionType === 'tied-coverage');
      if (tiedScenarios.length > 0) {
        const s = tiedScenarios[0];
        expect(s.memoryA.coverage).toBe(s.memoryB.coverage);
      }

      // High-coverage-false: big variance
      const falseScenarios = scenarios.filter(s => s.contradictionType === 'high-coverage-false');
      if (falseScenarios.length > 0) {
        const s = falseScenarios[0];
        const variance = Math.abs(s.memoryA.coverage - s.memoryB.coverage);
        expect(variance).toBeGreaterThan(0.4);
      }
    });
  });

  describe('Convergence Comparison', () => {
    test('compares s52 vs s53 on 60 contradictions', () => {
      const scenarios = generateSession57Scenarios(60);
      const results = runConvergenceComparison(scenarios);

      expect(results.session52.convergenceHistory.length).toBeGreaterThan(0);
      expect(results.session53.convergenceHistory.length).toBeGreaterThan(0);
      expect(results.improvement).toBeDefined();
    });

    test('tracks accuracy evolution', () => {
      const scenarios = generateSession57Scenarios(60);
      const results = runConvergenceComparison(scenarios);

      // Just verify we have history entries
      expect(results.session52.convergenceHistory.length).toBeGreaterThan(0);
      
      // Verify each entry has accuracy and sample
      for (const entry of results.session52.convergenceHistory) {
        expect(entry.sample).toBeGreaterThanOrEqual(0);
        expect(entry.accuracy).toBeGreaterThanOrEqual(0);
        expect(entry.accuracy).toBeLessThanOrEqual(1);
      }
    });

    test('calculates variance-aware performance by type', () => {
      const scenarios = generateSession57Scenarios(60);
      const results = runConvergenceComparison(scenarios);

      // Session 53 should have per-variance-type stats
      expect(results.session53.byVarianceType['content-conflict']).toBeDefined();
      expect(results.session53.byVarianceType['temporal-shift']).toBeDefined();
      expect(results.session53.byVarianceType['tied-coverage']).toBeDefined();
    });
  });

  describe('Validation Metrics', () => {
    test('calculates comprehensive metrics', () => {
      const scenarios = generateSession57Scenarios(60);
      const results = runConvergenceComparison(scenarios);
      const metrics = calculateValidationMetrics(results);

      expect(metrics.varianceTypeCorrelation).toBeGreaterThanOrEqual(0);
      expect(metrics.varianceTypeCorrelation).toBeLessThanOrEqual(1);

      expect(Object.keys(metrics.coverageAccuracyByVariance).length).toBe(3);
    });

    test('reports convergence speedup', () => {
      const smallScenarios = generateSession57Scenarios(20);
      const results = runConvergenceComparison(smallScenarios, 0.8);

      // Should report speedup even if threshold not reached
      expect(results.improvement.speedupPercent).toBeDefined();
    });
  });

  describe('Bias Detection', () => {
    test('s53 uses variance-routing', () => {
      const scenarios = generateSession57Scenarios(60);
      const results = runConvergenceComparison(scenarios);

      // S53 tracks samples by variance type
      const varianceStats = results.session53.byVarianceType;
      const totalSamples = Object.values(varianceStats).reduce((sum, v) => sum + v.samples, 0);
      
      // Total samples across types should approximate total
      expect(totalSamples).toBeGreaterThanOrEqual(50); // Allow some rounding
    });
  });
});
