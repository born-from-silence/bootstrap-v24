/**
 * Tests for Variance-Guided Contradiction Learning (Session 22)
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { VarianceGuidedTracker } from './varianceGuidedLearning.js';
import type { Memory, LearningOutcome } from './varianceGuidedLearning.js';

describe('VarianceGuidedTracker', () => {
  let tracker: VarianceGuidedTracker;

  beforeEach(() => {
    tracker = new VarianceGuidedTracker();
  });

  describe('calculateCoverageVariance', () => {
    it('should calculate variance between high and low coverage', () => {
      const now = Date.now();
      const memA: Memory = {
        id: 'a', content: '', timestamp: now, confidence: 0.8,
        concepts: ['x', 'y'], coverageUniqueness: 0.9, isTrue: true,
      };
      const memB: Memory = {
        id: 'b', content: '', timestamp: now, confidence: 0.8,
        concepts: ['x', 'y'], coverageUniqueness: 0.4, isTrue: true,
      };
      const variance = tracker.calculateCoverageVariance(memA, memB);
      expect(variance).toBeCloseTo(0.5, 2);
    });

    it('should return zero for tied coverage', () => {
      const now = Date.now();
      const memA: Memory = {
        id: 'a', content: '', timestamp: now, confidence: 0.9,
        concepts: ['x', 'y', 'z'], coverageUniqueness: 0.8, isTrue: true,
      };
      const memB: Memory = {
        id: 'b', content: '', timestamp: now, confidence: 0.6,
        concepts: ['x', 'y', 'z'], coverageUniqueness: 0.8, isTrue: false,
      };
      const variance = tracker.calculateCoverageVariance(memA, memB);
      expect(variance).toBe(0);
    });
  });

  describe('classifyByVariance', () => {
    it('should classify high variance as content conflict', () => {
      expect(tracker.classifyByVariance(0.5, 1000)).toBe('high');
    });

    it('should classify low variance + large time gap as temporal', () => {
      const gap = 10 * 24 * 60 * 60 * 1000;
      expect(tracker.classifyByVariance(0.0, gap)).toBe('low-temporal');
    });

    it('should classify low variance + small time gap as tied', () => {
      const gap = 1 * 24 * 60 * 60 * 1000;
      expect(tracker.classifyByVariance(0.0, gap)).toBe('low-tied');
    });
  });

  describe('recordContradiction', () => {
    it('should route high variance contradictions to content learning', () => {
      const now = Date.now();
      const outcome: LearningOutcome = {
        memoryA: { id: 'a', content: '', timestamp: now, confidence: 0.6,
          concepts: ['correlation', 'signal-x'], coverageUniqueness: 0.9, isTrue: true },
        memoryB: { id: 'b', content: '', timestamp: now, confidence: 0.9,
          concepts: ['correlation', 'signal-x'], coverageUniqueness: 0.4, isTrue: false },
        predictedWinner: 'A', actualWinner: 'B',
        contradictionType: 'high-coverage-false', timestamp: now,
      };
      tracker.recordContradiction(outcome);
      const stats = tracker.getConvergenceStats();
      expect(stats.totalSamples).toBe(1);
      expect(stats.byVariance.get('high')?.samples).toBe(1);
    });

    it('should route temporal contradictions to recency learning', () => {
      const now = Date.now();
      const outcome: LearningOutcome = {
        memoryA: { id: 'a', content: 'Old', timestamp: now - 30 * 24 * 60 * 60 * 1000,
          confidence: 0.95, concepts: ['nodejs', 'version'],
          coverageUniqueness: 0.75, isTrue: true },
        memoryB: { id: 'b', content: 'New', timestamp: now - 1 * 24 * 60 * 60 * 1000,
          confidence: 0.95, concepts: ['nodejs', 'version'],
          coverageUniqueness: 0.75, isTrue: false },
        predictedWinner: 'A', actualWinner: 'B',
        contradictionType: 'temporal-shift', timestamp: now,
      };
      tracker.recordContradiction(outcome);
      const stats = tracker.getConvergenceStats();
      expect(stats.byVariance.get('low-temporal')?.samples).toBe(1);
    });
  });

  describe('calculateHybridScore', () => {
    it('should return weighted score for content conflict', () => {
      const score = tracker.calculateHybridScore(0.9, 0.5, 0.8, ['x'], 0);
      expect(score.score).toBeGreaterThan(0);
      expect(score.score).toBeLessThanOrEqual(1);
    });

    it('should boost coverage for high variance', () => {
      const score = tracker.calculateHybridScore(0.9, 0.5, 0.8, ['x'], 0);
      expect(score.weights.coverageWeight).toBeGreaterThan(score.weights.recencyWeight);
    });
  });
});
