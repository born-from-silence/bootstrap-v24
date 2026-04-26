import { describe, it, expect } from 'vitest';
import {
  runConvergencePriorityBenchmark,
  runComparativeBenchmark,
} from './convergence-priority-benchmark.js';

describe('Convergence Priority Benchmark', () => {
  it('should classify priorities with reasonable accuracy', () => {
    const result = runConvergencePriorityBenchmark();
    
    // Should have decent accuracy (>50%)
    expect(result.accuracy).toBeGreaterThan(50);
    
    // Should have positive correlation with expected
    expect(result.correlation).toBeGreaterThan(0);
    
    // Should have results for all test cases
    expect(result.results.length).toBeGreaterThan(0);
    
    // All scores should be between 0 and 1
    for (const r of result.results) {
      expect(r.actualScore).toBeGreaterThanOrEqual(0);
      expect(r.actualScore).toBeLessThanOrEqual(1);
    }
  });

  it('should show convergence outperforms random', () => {
    const result = runComparativeBenchmark();
    
    // Convergence-based ranking should reduce error vs random
    expect(result.improvement).toBeGreaterThan(0);
    
    // Should have scores for all episodes
    expect(result.convergenceScores.length).toBeGreaterThan(0);
    expect(result.randomScores.length).toBeGreaterThan(0);
  });

  it('should correctly rank fast episodes higher', () => {
    const result = runComparativeBenchmark();
    
    // First episodes should have higher scores (they converged faster)
    // Compare first (fast) vs last (failed)
    const fastScore = result.convergenceScores[0];
    const failedScore = result.convergenceScores[result.convergenceScores.length - 1];
    
    expect(fastScore).toBeGreaterThan(failedScore);
  });
});
