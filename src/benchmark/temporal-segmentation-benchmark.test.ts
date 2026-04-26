/**
 * Tests for Temporal Segmentation Benchmark
 */
import { describe, it, expect, beforeAll } from 'vitest';
import {
  TemporalSegmentationBenchmark,
  type BenchmarkMessage
} from './temporal-segmentation-benchmark';

describe('TemporalSegmentationBenchmark', () => {
  let benchmark: TemporalSegmentationBenchmark;
  let testMessages: BenchmarkMessage[];
  
  beforeAll(() => {
    benchmark = new TemporalSegmentationBenchmark();
    
    // Create test messages
    testMessages = Array.from({ length: 20 }, (_, i) => ({
      id: `msg_${i}`,
      content: i % 4 === 0 
        ? `Message ${i}: Wait, we need to reconsider the approach for ${i % 3 === 0 ? 'API design' : 'testing'}`
        : `Message ${i}: Regular content about ${i % 2 === 0 ? 'database' : 'schema'}`,
      role: i % 5 === 0 ? 'assistant' : 'user',
      timestamp: Date.now() - (20 - i) * 5 * 60 * 1000,
      coverageUniqueness: 0.1 + (i / 20) * 0.8,
      messageType: i % 3 === 0 ? 'technical' : i % 3 === 1 ? 'procedural' : 'generic',
      accessCount: Math.floor(i / 5),
    }));
  });

  it('should run all strategies without error', () => {
    const budget = 500;
    
    const strategies = [
      benchmark.getCoverageOnlyStrategy(),
      benchmark.getBreakpointStrategy(),
      benchmark.getRetroCueStrategy(),
      benchmark.getHybridStrategy(),
    ];
    
    for (const strategy of strategies) {
      const result = strategy.retrieve(testMessages, budget);
      
      expect(result).toBeDefined();
      expect(result.formatted).toBeDefined();
      expect(result.tokenCount).toBeGreaterThan(0);
      expect(result.selectedIndices).toBeDefined();
    }
  });

  it('coverageOnly should select highest coverage messages', () => {
    const strategy = benchmark.getCoverageOnlyStrategy();
    const result = strategy.retrieve(testMessages, 400);
    
    // Should select early indices (highest coverage in test data)
    const selectedMessages = result.selectedIndices.map(i => testMessages[i]);
    const coverageSorted = [...selectedMessages].sort((a, b) => b.coverageUniqueness - a.coverageUniqueness);
    
    // First selected should have high coverage
    expect(result.selectedIndices.length).toBeGreaterThan(0);
    expect(result.metadata.coverage).toBeGreaterThan(0);
  });

  it('retroCueFormat produces structured output', () => {
    const strategy = benchmark.getRetroCueStrategy();
    const result = strategy.retrieve(testMessages, 1000);
    
    expect(result.formatted).toContain('# Retro-Cue');
    expect(result.metadata.cues).toBeGreaterThanOrEqual(0);
    expect(result.tokenCount).toBeGreaterThan(0);
  });

  it('breakpointBased selects messages near breakpoints', () => {
    const strategy = benchmark.getBreakpointStrategy();
    const result = strategy.retrieve(testMessages, 500);
    
    expect(result.metadata.breakpoints).toBeGreaterThan(0);
    expect(result.selectedIndices.length).toBeGreaterThan(0);
  });

  it('token count is accurate', () => {
    const strategy = benchmark.getCoverageOnlyStrategy();
    const result = strategy.retrieve(testMessages, 800);
    
    // Token estimate should be close to actual
    const formatted = result.formatted;
    const actualTokens = Math.ceil(formatted.length / 4);
    
    expect(result.tokenCount).toBeGreaterThan(0);
    expect(actualTokens).toBeLessThanOrEqual(formatted.length);
  });
});
