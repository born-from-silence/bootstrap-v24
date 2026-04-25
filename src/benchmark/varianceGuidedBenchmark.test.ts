/**
 * Tests for Variance-Guided Benchmark
 */
import { describe, it, expect } from 'vitest';
import {
  runVarianceGuidedBenchmark,
  runComparativeBenchmark,
  generateSession57Contradictions,
} from './varianceGuidedBenchmark.js';

describe('Variance-Guided Benchmark', () => {
  describe('generateSession57Contradictions', () => {
    it('should generate 60 contradictions', () => {
      const contradictions = generateSession57Contradictions();
      expect(contradictions.length).toBe(60);
    });

    it('should have 20 of each type', () => {
      const contradictions = generateSession57Contradictions();
      const counts = { 'high-coverage-false': 0, 'tied-coverage': 0, 'temporal-shift': 0 };
      for (const c of contradictions) counts[c.type]++;
      expect(counts['high-coverage-false']).toBe(20);
      expect(counts['tied-coverage']).toBe(20);
      expect(counts['temporal-shift']).toBe(20);
    });

    it('should have unique IDs', () => {
      const contradictions = generateSession57Contradictions();
      const ids = new Set<string>();
      for (const c of contradictions) {
        expect(ids.has(c.memoryA.id)).toBe(false);
        expect(ids.has(c.memoryB.id)).toBe(false);
        ids.add(c.memoryA.id);
        ids.add(c.memoryB.id);
      }
      expect(ids.size).toBe(120);
    });
  });

  describe('runVarianceGuidedBenchmark', () => {
    it('should return convergence metrics', () => {
      const results = runVarianceGuidedBenchmark();
      expect(results.samplesTo90).toBeGreaterThan(0);
      expect(results.samplesTo90).toBeLessThanOrEqual(60);
      expect(results.finalAccuracy).toBeGreaterThanOrEqual(0);
      expect(results.finalAccuracy).toBeLessThanOrEqual(1);
    });

    it('should classify all samples', () => {
      const results = runVarianceGuidedBenchmark();
      let totalSamples = 0;
      for (const [, data] of results.byVarianceType) {
        totalSamples += data.samples;
      }
      expect(totalSamples).toBe(60);
    });
  });

  describe('runComparativeBenchmark', () => {
    it('should return results', () => {
      const results = runComparativeBenchmark();
      expect(results.varianceGuided.finalAccuracy).toBeGreaterThanOrEqual(0);
      expect(typeof results.hypothesisValid).toBe('boolean');
    });
  });
});
