/**
 * Tests for Episode Comparison Benchmark
 */

import { describe, it, expect } from 'vitest';
import {
  generateTestCorpus,
  evaluateBoundaries,
  detectLinguisticBreakpoints,
  runEpisodeComparisonBenchmark
} from './episodeComparisonBenchmark';

describe('Episode Comparison Benchmark', () => {
  it('should generate test corpus with known structure', () => {
    const { memories, groundTruthBoundaries } = generateTestCorpus(3, 4);
    
    expect(memories.length).toBe(12);  // 3 episodes * 4 memories
    expect(groundTruthBoundaries.length).toBe(2);  // After episodes 1 and 2
    expect(groundTruthBoundaries).toContain(4);  // Between ep1 (0-3) and ep2 (4-7)
    expect(groundTruthBoundaries).toContain(8);  // Between ep2 (4-7) and ep3 (8-11)
  });

  it('should evaluate boundary detection correctly', () => {
    const groundTruth = [4, 8];
    
    // Perfect detection
    const perfect = evaluateBoundaries([4, 8], groundTruth);
    expect(perfect.accuracy).toBe(1);
    expect(perfect.falsePositiveRate).toBe(0);
    
    // Partial detection (tolerance of 1)
    const partial = evaluateBoundaries([5, 7], groundTruth, 1);
    expect(partial.accuracy).toBe(1);  // Both within tolerance
    
    // False positive
    const fp = evaluateBoundaries([4, 8, 12, 15], groundTruth);
    expect(fp.accuracy).toBe(1);
    expect(fp.falsePositiveRate).toBeGreaterThan(0);
  });

  it('should detect linguistic breakpoints in content', () => {
    const memories = [
      { id: 'm1', content: 'Starting work', timestamp: 1, concepts: ['A'] },
      { id: 'm2', content: 'Now moving to next part', timestamp: 2, concepts: ['B'] },
      { id: 'm3', content: 'Continue working', timestamp: 3, concepts: ['C'] },
      { id: 'm4', content: 'Done with this', timestamp: 4, concepts: ['D'] },
    ];
    
    const breakpoints = detectLinguisticBreakpoints(memories);
    
    // Should find breakpoints at m2 ("Now") and m4 ("Done")
    expect(breakpoints.length).toBeGreaterThanOrEqual(1);
    expect(breakpoints.some(b => b.position === 1)).toBe(true);  // m2 - "Now"
    expect(breakpoints.some(b => b.position === 3)).toBe(true);  // m4 - "Done"
  });

  it('should run benchmark without errors', () => {
    const results = runEpisodeComparisonBenchmark();
    
    expect(results).toBeDefined();
    expect(results.length).toBeGreaterThanOrEqual(3);
    
    const strategyNames = results.map(r => r.strategy);
    expect(strategyNames).toContain('coverage-only');
    expect(strategyNames).toContain('linguistic-breakpoints');
    expect(strategyNames).toContain('score-driven');
  });

  it('should produce valid results', () => {
    const results = runEpisodeComparisonBenchmark();
    
    for (const result of results) {
      // Check required fields exist and are numbers
      expect(result).toHaveProperty('strategy');
      expect(result).toHaveProperty('accuracy');
      expect(result).toHaveProperty('fp');
      expect(result).toHaveProperty('variance');
      
      // Values should be numbers within expected ranges
      expect(typeof result.accuracy).toBe('number');
      expect(typeof result.fp).toBe('number');
      expect(typeof result.variance).toBe('number');
      
      // Accuracy 0-1
      expect(result.accuracy).toBeGreaterThanOrEqual(0);
      expect(result.accuracy).toBeLessThanOrEqual(1);
      
      // FP rate 0-1
      expect(result.fp).toBeGreaterThanOrEqual(0);
      expect(result.fp).toBeLessThanOrEqual(1);
      
      // Variance non-negative
      expect(result.variance).toBeGreaterThanOrEqual(0);
    }
  });
});
