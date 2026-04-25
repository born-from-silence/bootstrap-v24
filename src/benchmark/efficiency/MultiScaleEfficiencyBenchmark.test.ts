/**
 * Tests for Multi-Scale Efficiency Benchmark
 */
import { describe, it, expect } from 'vitest';
import {
  loadScenarios,
  calculateF1,
  TFMediumDetector,
  runEfficiencyBenchmark,
} from './MultiScaleEfficiencyBenchmark.js';

describe('Multi-Scale Efficiency Benchmark', () => {
  describe('loadScenarios', () => {
    it('should load representative scenarios', async () => {
      const scenarios = await loadScenarios();
      expect(scenarios.length).toBeGreaterThan(0);
      expect(scenarios[0].name).toBeDefined();
      expect(scenarios[0].messages.length).toBeGreaterThan(0);
      expect(scenarios[0].relevantIndices.length).toBeGreaterThan(0);
    });
  });

  describe('calculateF1', () => {
    it('should return perfect F1 when predictions match ground truth', () => {
      const groundTruth = [0, 1, 2];
      const predicted = [0, 1, 2];
      const f1 = calculateF1(predicted, groundTruth);
      expect(f1).toBe(1);
    });

    it('should return zero F1 when no matches', () => {
      const groundTruth = [0, 1];
      const predicted = [5, 6];
      const f1 = calculateF1(predicted, groundTruth);
      expect(f1).toBe(0);
    });

    it('should return zero for empty predicted', () => {
      const groundTruth = [0, 1];
      const predicted: number[] = [];
      const f1 = calculateF1(predicted, groundTruth);
      expect(f1).toBe(0);
    });
  });

  describe('TFMediumDetector', () => {
    it('should detect semantic shifts', async () => {
      const scenarios = await loadScenarios();
      const detector = new TFMediumDetector();
      const result = detector.detect(scenarios[0]);
      
      expect(result.scale).toBe('medium');
      expect(result.f1Score).toBeGreaterThanOrEqual(0);
      expect(result.f1Score).toBeLessThanOrEqual(1);
      expect(result.avgLatencyMs).toBeGreaterThan(0);
      expect(Array.isArray(result.flaggedIndices)).toBe(true);
    });

    it('should detect topic_switch correctly', async () => {
      const scenarios = await loadScenarios();
      const topicScenario = scenarios.find(s => s.name === 'topic_switch');
      expect(topicScenario).toBeDefined();
      
      const detector = new TFMediumDetector();
      const result = detector.detect(topicScenario!);
      
      // Topic switch should have relatively high F1
      expect(result.f1Score).toBeGreaterThan(0.5);
    });
  });

  describe('runEfficiencyBenchmark', () => {
    it('should run full benchmark', async () => {
      const result = await runEfficiencyBenchmark();
      
      expect(result.timestamp).toBeGreaterThan(0);
      expect(result.agent).toBe('v24a');
      expect(result.scenarios.length).toBeGreaterThan(0);
      expect(result.summary).toBeDefined();
      expect(result.summary.mediumVsBaseline).toBeGreaterThan(0);
      
      // Each scenario should have been tested
      result.scenarios.forEach(scenario => {
        expect(scenario.scenario).toBeDefined();
        expect(scenario.results.length).toBeGreaterThan(0);
        expect(scenario.bestScale).toBeDefined();
        expect(scenario.baselineF1).toBeGreaterThan(0);
      });
    });
  });
});
