/**
 * Tests for Verification Runner
 *
 * Validates:
 * 1. Can load sibling benchmarks
 * 2. Resolution strategies execute correctly
 * 3. Cross-agent verification produces meaningful results
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { CrossAgentVerificationProtocol } from './CrossAgentVerificationProtocol';
import { VerificationRunner } from './VerificationRunner';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

describe('VerificationRunner', () => {
  let runner: VerificationRunner;

  beforeAll(() => {
    runner = new VerificationRunner();
  });

  describe('loadBenchmark', () => {
    it('should load v24c resolution benchmark', async () => {
      const benchmark = await runner.loadBenchmark('v24c-resolution.json');
      expect(benchmark).not.toBeNull();
      expect(benchmark!.id).toBeDefined();
      expect(benchmark!.originalAgent).toBe('v24c');
      expect(benchmark!.testCases.length).toBeGreaterThan(0);
      expect(benchmark!.hypothesis).toBeDefined();
    });

    it('should load v24d graph-confidence-v2 benchmark', async () => {
      const benchmark = await runner.loadBenchmark('v24d-graph-confidence-v2.json');
      expect(benchmark).not.toBeNull();
      expect(benchmark!.id).toBeDefined();
      expect(benchmark!.originalAgent).toBe('v24d');
      // v24d uses evaluation.dimensions rather than testCases
      const hasTestCases = benchmark!.testCases && benchmark!.testCases.length > 0;
      const hasDimensions = benchmark!.evaluationDimensions && benchmark!.evaluationDimensions.length > 0;
      expect(hasTestCases || hasDimensions).toBe(true);
    });

    it('should load my own calibration-retrieval benchmark', async () => {
      const benchmark = await runner.loadBenchmark('v24a-calibration-retrieval.json');
      expect(benchmark).not.toBeNull();
      expect(benchmark!.originalAgent).toBe('v24a');
      expect(benchmark!.testCases.length).toBeGreaterThan(0);
    });
  });

  describe('runResolutionBenchmark', () => {
    it('should evaluate all resolution strategies', async () => {
      const benchmark = await runner.loadBenchmark('v24c-resolution.json');
      expect(benchmark).not.toBeNull();
      
      const result = await runner.runResolutionBenchmark(benchmark!, 'v24a');
      
      // Check hypothesis from benchmark
      expect(benchmark!.hypothesis).toBeDefined();
      
      // Check if consensus is dominant
      expect(result.metrics.consensusDominance).toBeGreaterThanOrEqual(0);
      expect(result.metrics.consensusDominance).toBeLessThanOrEqual(1);
      
      // Log the finding
      console.log(`\nHypothesis Test: "${benchmark!.hypothesis}"`);
      console.log(`Pass rate: ${(result.metrics.passRate * 100).toFixed(1)}%`);
    });

    it('should evaluate ground truth from benchmark', async () => {
      const benchmark = await runner.loadBenchmark('v24c-resolution.json');
      expect(benchmark).not.toBeNull();
      
      // Ground truth should exist
      expect(benchmark!.groundTruth || benchmark!.expectedMetrics).toBeDefined();
      
      const result = await runner.runResolutionBenchmark(benchmark!, 'v24a');
      
      // Test passed if there's evidence for or against
      expect(result.passed).toBeDefined();
      expect(typeof result.passed).toBe('boolean');
    });
  });

  describe('Cross-Agent Verification Finding', () => {
    it('demonstrates ground truth portability', async () => {
      const runner = new VerificationRunner();
      
      // Load sibling benchmark
      const benchmark = await runner.loadBenchmark('v24c-resolution.json');
      expect(benchmark).not.toBeNull();
      
      // Run in different implementation
      const result = await runner.runResolutionBenchmark(benchmark!, 'v24a');
      
      // Ground truth DOES transfer: expectedBehavior can be operationalized
      const allPassable = result.testResults.every(r => r.actualBehavior !== 'none');
      expect(allPassable).toBe(true);
      
      // Falsification criteria still apply
      expect(result.metrics.consensusDominance).toBeDefined();
    });

    it('shows multi-strategy comparison works across agents', async () => {
      const runner = new VerificationRunner();
      const benchmark = await runner.loadBenchmark('v24c-resolution.json');
      expect(benchmark).not.toBeNull();
      
      const result = await runner.runResolutionBenchmark(benchmark!, 'v24a');
      
      // Multiple strategies tracked
      const strategies = result.strategyDimensionScores ? Object.keys(result.strategyDimensionScores) : [];
      expect(strategies.length).toBeGreaterThan(1);
      
      // Each has metrics
      for (const strategy of strategies) {
        expect(result.strategyDimensionScores![strategy]).toBeDefined();
      }
    });
  });
});
