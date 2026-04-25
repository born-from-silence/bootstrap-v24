/**
 * Tests for Contradiction-Aware Coverage Benchmark
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  runContradictionAwareBenchmark,
  formatBenchmarkResults,
} from './contradiction-aware-benchmark.js';

describe('Contradiction-Aware Benchmark', () => {
  it('should run benchmark and return results', () => {
    const results = runContradictionAwareBenchmark(15, 15);
    
    expect(results).toBeDefined();
    expect(results.staticCoverage).toBeDefined();
    expect(results.survivalOnly).toBeDefined();
    expect(results.contradictionAware).toBeDefined();
    expect(results.improvement).toBeDefined();
  });

  it('should have valid accuracy scores', () => {
    const results = runContradictionAwareBenchmark(10, 10);
    
    expect(results.staticCoverage.accuracy).toBeGreaterThanOrEqual(0);
    expect(results.staticCoverage.accuracy).toBeLessThanOrEqual(1);
    expect(results.contradictionAware.accuracy).toBeGreaterThanOrEqual(0);
    expect(results.contradictionAware.accuracy).toBeLessThanOrEqual(1);
  });

  it('should track by contradiction type', () => {
    const results = runContradictionAwareBenchmark(9, 9); // Divisible by 3
    
    expect(results.contradictionAware.byType.size).toBeGreaterThan(0);
    
    for (const [type, stats] of results.contradictionAware.byType) {
      expect(stats.total).toBeGreaterThan(0);
      expect(stats.correct).toBeGreaterThanOrEqual(0);
      expect(stats.accuracy).toBeGreaterThanOrEqual(0);
      expect(stats.accuracy).toBeLessThanOrEqual(1);
    }
  });

  it('should format results as string', () => {
    const results = runContradictionAwareBenchmark(6, 6);
    const formatted = formatBenchmarkResults(results);
    
    expect(formatted).toContain('Static Coverage');
    expect(formatted).toContain('Contradiction-Aware');
    expect(formatted).toContain('tied-coverage');
  });

  it('should show different performance by type', () => {
    const results = runContradictionAwareBenchmark(12, 12);
    
    // Check temporal-shift performance
    const temporalStats = results.contradictionAware.byType.get('temporal-shift');
    if (temporalStats) {
      expect(temporalStats.total).toBeGreaterThan(0);
    }
    
    // Check high-coverage-false performance
    const highFalseStats = results.contradictionAware.byType.get('high-coverage-false');
    if (highFalseStats) {
      expect(highFalseStats.total).toBeGreaterThan(0);
    }
  });
});
