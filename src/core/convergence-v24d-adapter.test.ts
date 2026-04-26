/**
 * Cross-Module Integration Tests (v24b → v24d)
 * 
 * Falsification hypothesis: Interface compatibility.
 */

import { describe, it, expect } from 'vitest';
import {
  exportConvergenceToV24d,
  batchExportToV24d,
  validateV24dExport,
  compareScoringDivergence,
  type V24dConvergenceSignal,
} from './convergence-v24d-adapter.js';
import type { ConvergenceMetrics, ConvergenceSpeed } from './convergence-priority.js';

describe('Convergence v24d Adapter', () => {
  describe('Export Function', () => {
    it('should export instant convergence correctly', () => {
      const metrics: ConvergenceMetrics = {
        episodeId: 'test-1',
        meanSamplesToConverge: 1,
        convergenceSpeed: 'instant',
        speedRank: 1.0,
        patternDiversity: 0.7,
        varianceStability: 0.9,
        metaLearningScore: 0.95,
      };

      const signal = exportConvergenceToV24d(metrics);

      expect(signal.agent).toBe('v24b');
      expect(signal.signalType).toBe('convergence');
      expect(signal.convergenceSpeed).toBe('instant');
      expect(signal.value).toBe(0.9);
      expect(signal.samplesToConverge).toBe(1);
      expect(signal.metaLearningScore).toBe(0.95);
    });

    it('should export failed convergence correctly', () => {
      const metrics: ConvergenceMetrics = {
        episodeId: 'test-failed',
        meanSamplesToConverge: 55,
        convergenceSpeed: 'failed',
        speedRank: 0.0,
        patternDiversity: 0.3,
        varianceStability: 0.2,
        metaLearningScore: 0.2,
      };

      const signal = exportConvergenceToV24d(metrics);

      expect(signal.convergenceSpeed).toBe('failed');
      expect(signal.value).toBe(0.1);
      expect(signal.confidence).toBeLessThan(0.2);
    });

    it('should apply confidence bonus for fast speeds', () => {
      const baseCase: ConvergenceMetrics = {
        episodeId: 'base',
        meanSamplesToConverge: 10,
        convergenceSpeed: 'medium',
        speedRank: 0.5,
        patternDiversity: 0.5,
        varianceStability: 0.5,
        metaLearningScore: 0.7,
      };

      const fastCase: ConvergenceMetrics = {
        ...baseCase,
        episodeId: 'fast',
        convergenceSpeed: 'fast',
        speedRank: 0.8,
        metaLearningScore: 0.7,
      };

      const baseSignal = exportConvergenceToV24d(baseCase);
      const fastSignal = exportConvergenceToV24d(fastCase);

      expect(fastSignal.confidence).toBeGreaterThan(baseSignal.confidence);
    });

    it('should export all convergence speeds', () => {
      const speeds: ConvergenceSpeed[] = ['instant', 'fast', 'medium', 'slow', 'failed'];
      const expectedValues: Record<ConvergenceSpeed, number> = {
        instant: 0.9,
        fast: 0.7,
        medium: 0.5,
        slow: 0.3,
        failed: 0.1,
      };

      for (const speed of speeds) {
        const metrics: ConvergenceMetrics = {
          episodeId: `test-${speed}`,
          meanSamplesToConverge: 1,
          convergenceSpeed: speed,
          speedRank: 0.5,
          patternDiversity: 0.5,
          varianceStability: 0.5,
          metaLearningScore: 0.5,
        };

        const signal = exportConvergenceToV24d(metrics);
        expect(signal.value).toBe(expectedValues[speed]);
      }
    });
  });

  describe('Validation', () => {
    it('should pass validation for correctly exported signals', () => {
      const metrics: ConvergenceMetrics = {
        episodeId: 'valid-test',
        meanSamplesToConverge: 3,
        convergenceSpeed: 'fast',
        speedRank: 0.8,
        patternDiversity: 0.6,
        varianceStability: 0.7,
        metaLearningScore: 0.75,
      };

      const signal = exportConvergenceToV24d(metrics);
      const errors = validateV24dExport(signal);

      expect(errors).toBeNull();
    });

    it('should detect incorrect agent', () => {
      const wrongAgentSignal: V24dConvergenceSignal = {
        agent: 'v24a',
        signalType: 'convergence',
        value: 0.7,
        confidence: 0.6,
        convergenceSpeed: 'fast',
        samplesToConverge: 3,
        metaLearningScore: 0.7,
      };

      const errors = validateV24dExport(wrongAgentSignal);

      expect(errors).toContain("Expected agent 'v24b', got 'v24a'");
    });

    it('should detect out-of-range values', () => {
      const badSignal: V24dConvergenceSignal = {
        agent: 'v24b',
        signalType: 'convergence',
        value: 1.5,
        confidence: -0.2,
        convergenceSpeed: 'fast',
        samplesToConverge: 3,
        metaLearningScore: 0.7,
      };

      const errors = validateV24dExport(badSignal);

      expect(errors).toContain('value must be 0-1, got 1.5');
      expect(errors).toContain('confidence must be 0-1, got -0.2');
    });
  });

  describe('Batch Export', () => {
    it('should batch export multiple metrics', () => {
      const metrics: ConvergenceMetrics[] = [
        {
          episodeId: 'test-1',
          meanSamplesToConverge: 1,
          convergenceSpeed: 'instant',
          speedRank: 1.0,
          patternDiversity: 0.8,
          varianceStability: 0.9,
          metaLearningScore: 0.95,
        },
        {
          episodeId: 'test-2',
          meanSamplesToConverge: 10,
          convergenceSpeed: 'medium',
          speedRank: 0.5,
          patternDiversity: 0.5,
          varianceStability: 0.6,
          metaLearningScore: 0.5,
        },
      ];

      const signals = batchExportToV24d(metrics);

      expect(signals).toHaveLength(2);
      expect(signals[0].convergenceSpeed).toBe('instant');
      expect(signals[1].convergenceSpeed).toBe('medium');
    });
  });

  describe('Divergence Detection', () => {
    it('should detect low divergence for aligned speeds', () => {
      const metrics: ConvergenceMetrics = {
        episodeId: 'aligned',
        meanSamplesToConverge: 2,
        convergenceSpeed: 'fast',
        speedRank: 0.8,
        patternDiversity: 0.7,
        varianceStability: 0.75,
        metaLearningScore: 0.8,
      };

      const exported = exportConvergenceToV24d(metrics);
      const divergence = compareScoringDivergence(metrics, exported);

      expect(divergence.divergence).toBeLessThan(0.15);
      expect(divergence.notes.length).toBe(0);
    });

    it('should flag HIGH divergence when weights misalign', () => {
      const metrics: ConvergenceMetrics = {
        episodeId: 'test',
        meanSamplesToConverge: 1,
        convergenceSpeed: 'instant',
        speedRank: 1.0,
        patternDiversity: 0.5,
        varianceStability: 0.5,
        metaLearningScore: 0.5,
      };

      const badExport: V24dConvergenceSignal = {
        ...exportConvergenceToV24d(metrics),
        value: 0.1,
      };

      const divergence = compareScoringDivergence(metrics, badExport);

      expect(divergence.divergence).toBeGreaterThan(0.15);
      expect(divergence.notes.some(n => n.includes('HIGH DIVERGENCE'))).toBe(true);
    });
  });

  describe('Trade-Off Compatibility', () => {
    it('should create signals usable for variance vs convergence trade-offs', () => {
      const convergenceMetrics: ConvergenceMetrics = {
        episodeId: 'converged',
        meanSamplesToConverge: 3,
        convergenceSpeed: 'fast',
        speedRank: 0.8,
        patternDiversity: 0.8,
        varianceStability: 0.7,
        metaLearningScore: 0.85,
      };

      const signal = exportConvergenceToV24d(convergenceMetrics);

      expect(signal.value).toBeGreaterThan(0.5);
      expect(signal.confidence).toBeGreaterThan(0.5);
    });

    it('should weight failed convergence lower than high stability', () => {
      const failedMetrics: ConvergenceMetrics = {
        episodeId: 'unstable',
        meanSamplesToConverge: 60,
        convergenceSpeed: 'failed',
        speedRank: 0.0,
        patternDiversity: 0.2,
        varianceStability: 0.3,
        metaLearningScore: 0.15,
      };

      const failedSignal = exportConvergenceToV24d(failedMetrics);

      expect(failedSignal.value).toBe(0.1);
    });
  });
});
