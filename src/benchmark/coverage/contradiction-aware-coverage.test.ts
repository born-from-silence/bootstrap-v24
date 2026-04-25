/**
 * Tests for Contradiction-Aware Coverage Learning
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  ContradictionAwareTracker,
  type ContradictionOutcome,
  type ContradictionType,
  DEFAULT_CONTRADICTION_CONFIG,
} from './contradiction-aware-coverage.js';

describe('ContradictionAwareTracker', () => {
  let tracker: ContradictionAwareTracker;

  beforeEach(() => {
    tracker = new ContradictionAwareTracker();
  });

  describe('Basic Construction', () => {
    it('should initialize with default config', () => {
      expect(tracker).toBeDefined();
    });

    it('should have empty global stats initially', () => {
      const stats = tracker.getGlobalStats();
      expect(stats.totalContradictions).toBe(0);
      expect(stats.coverageWins).toBe(0);
      expect(stats.recencyWins).toBe(0);
    });

    it('should return 0.5 accuracy when no data', () => {
      expect(tracker.getGlobalCoverageAccuracy()).toBe(0.5);
      expect(tracker.getGlobalRecencyAccuracy()).toBe(0.5);
    });
  });

  describe('Contradiction Recording', () => {
    const createOutcome = (
      coverageA: number,
      coverageB: number,
      recencyA: number,
      recencyB: number,
      actualWinner: 'A' | 'B',
      type: ContradictionType = 'tied-coverage'
    ): ContradictionOutcome => ({
      memoryA: {
        id: 'A',
        coverage: coverageA,
        concepts: ['concept1', 'concept2'],
        recency: recencyA,
        confidence: 0.7,
        timestamp: 1000,
      },
      memoryB: {
        id: 'B',
        coverage: coverageB,
        concepts: ['concept1', 'concept2'],
        recency: recencyB,
        confidence: 0.8,
        timestamp: 2000,
      },
      predictedWinner: coverageA >= coverageB ? 'A' : 'B',
      actualWinner,
      winnerByRecency: recencyA >= recencyB ? 'A' : 'B',
      winnerByConfidence: 'A',
      contradictionType: type,
      timestamp: Date.now(),
    });

    it('should track coverage wins correctly', () => {
      // Coverage predicts A (0.8 > 0.6), A actually wins
      tracker.recordContradiction(createOutcome(0.8, 0.6, 0.5, 0.5, 'A'));
      
      expect(tracker.getGlobalStats().totalContradictions).toBe(1);
      expect(tracker.getGlobalStats().coverageWins).toBe(1);
      expect(tracker.getGlobalCoverageAccuracy()).toBe(1);
    });

    it('should track coverage losses correctly', () => {
      // Coverage predicts A (0.8 > 0.6), but B actually wins
      tracker.recordContradiction(createOutcome(0.8, 0.6, 0.5, 0.9, 'B'));
      
      expect(tracker.getGlobalStats().totalContradictions).toBe(1);
      expect(tracker.getGlobalStats().coverageWins).toBe(0);
      expect(tracker.getGlobalCoverageAccuracy()).toBe(0);
    });

    it('should track by contradiction type', () => {
      tracker.recordContradiction(createOutcome(0.8, 0.6, 0.5, 0.5, 'A', 'tied-coverage'));
      tracker.recordContradiction(createOutcome(0.8, 0.6, 0.5, 0.5, 'B', 'temporal-shift'));
      
      const tiedStats = tracker.getValidityByType('tied-coverage');
      const temporalStats = tracker.getValidityByType('temporal-shift');
      
      expect(tiedStats.total).toBe(1);
      expect(tiedStats.coverageAccuracy).toBe(1); // coverage won
      
      expect(temporalStats.total).toBe(1);
      expect(temporalStats.coverageAccuracy).toBe(0); // coverage lost
    });
  });

  describe('Pattern Validity Learning', () => {
    const createOutcomeWithConcepts = (
      conceptsA: string[],
      conceptsB: string[],
      actualWinner: 'A' | 'B'
    ): ContradictionOutcome => ({
      memoryA: {
        id: 'A',
        coverage: 0.8,
        concepts: conceptsA,
        recency: 0.3,
        confidence: 0.7,
        timestamp: 1000,
      },
      memoryB: {
        id: 'B',
        coverage: 0.6,
        concepts: conceptsB,
        recency: 0.9,
        confidence: 0.8,
        timestamp: 2000,
      },
      predictedWinner: 'A',
      actualWinner,
      winnerByRecency: 'B',
      winnerByConfidence: 'B',
      contradictionType: 'tied-coverage',
      timestamp: Date.now(),
    });

    it('should create pattern validity entries', () => {
      const outcome = createOutcomeWithConcepts(
        ['correlation', 'signal-x'],
        ['correlation', 'signal-x'],
        'A'
      );
      
      tracker.recordContradiction(outcome);
      
      const validities = tracker.getAllPatternValidities();
      expect(validities.length).toBeGreaterThan(0);
    });

    it('should update pattern accuracy with EMA', () => {
      const concepts = ['correlation', 'signal-x'];
      
      // First sample: coverage wins
      tracker.recordContradiction(createOutcomeWithConcepts(concepts, concepts, 'A'));
      let validity = tracker.getAllPatternValidities()[0];
      expect(validity.coverageAccuracy).toBeCloseTo(
        0.5 * (1 - DEFAULT_CONTRADICTION_CONFIG.emaAlpha) + DEFAULT_CONTRADICTION_CONFIG.emaAlpha,
        2
      );
      
      // Second sample: coverage loses
      tracker.recordContradiction(createOutcomeWithConcepts(concepts, concepts, 'B'));
      validity = tracker.getAllPatternValidities()[0];
      // EMA should have decreased from first sample
      expect(validity.coverageAccuracy).toBeLessThan(1);
    });
  });

  describe('Hybrid Scoring', () => {
    it('should return fallback scores for unknown concepts', () => {
      const result = tracker.calculateHybridScore(0.8, 0.9, 0.7, ['unknown-concept']);
      
      expect(result.score).toBeGreaterThan(0);
      expect(result.coverageOnlyScore).toBe(0.8);
      expect(result.weights.coverageWeight).toBeGreaterThan(0);
    });

    it('should weight by learned validity after training', () => {
      const concepts = ['test-pattern'];
      
      // Train coverage to be reliable on this pattern
      const outcome: ContradictionOutcome = {
        memoryA: {
          id: 'A',
          coverage: 0.9,
          concepts,
          recency: 0.3,
          confidence: 0.8,
          timestamp: 1000,
        },
        memoryB: {
          id: 'B',
          coverage: 0.5,
          concepts,
          recency: 0.8,
          confidence: 0.6,
          timestamp: 2000,
        },
        predictedWinner: 'A',
        actualWinner: 'A',
        winnerByRecency: 'B',
        winnerByConfidence: 'A',
        contradictionType: 'tied-coverage',
        timestamp: Date.now(),
      };
      
      // Multiple samples to build up validity
      for (let i = 0; i < 5; i++) {
        tracker.recordContradiction(outcome);
      }
      
      const result = tracker.calculateHybridScore(0.8, 0.9, 0.7, concepts);
      
      // High coverage accuracy should mean high coverage weight
      expect(result.weights.coverageWeight).toBeGreaterThan(0.5);
    });
  });

  describe('Temporal-Shift Scenarios', () => {
    const createTemporalShift = ({
      coverageA,
      coverageB,
      recencyA,
      recencyB,
      actualWinner,
    }: {
      coverageA: number;
      coverageB: number;
      recencyA: number;
      recencyB: number;
      actualWinner: 'A' | 'B';
    }): ContradictionOutcome => ({
      memoryA: {
        id: 'A',
        coverage: coverageA,
        concepts: ['temporal', 'data'],
        recency: recencyA,
        confidence: 0.6,
        timestamp: 1000,
      },
      memoryB: {
        id: 'B',
        coverage: coverageB,
        concepts: ['temporal', 'data'],
        recency: recencyB,
        confidence: 0.9,
        timestamp: 2000,
      },
      predictedWinner: coverageA >= coverageB ? 'A' : 'B',
      actualWinner,
      winnerByRecency: recencyA >= recencyB ? 'A' : 'B',
      winnerByConfidence: 'B',
      contradictionType: 'temporal-shift',
      timestamp: Date.now(),
    });

    it('should detect that coverage fails on temporal-shift scenarios', () => {
      // Simulate temporal-shift scenarios where recency wins over coverage
      // Coverage favors A (0.9 > 0.5), but actual winner is B (more recent)
      
      let coverageWins = 0;
      for (let i = 0; i < 10; i++) {
        // Coverage: A wins; Recency: B wins; Actual: B (recency is right)
        tracker.recordContradiction(createTemporalShift({
          coverageA: 0.9,
          coverageB: 0.5,
          recencyA: 0.2,
          recencyB: 0.9,
          actualWinner: 'B',
        }));
      }
      
      const temporalStats = tracker.getValidityByType('temporal-shift');
      expect(temporalStats.total).toBe(10);
      // Coverage predicted A (higher), but B won (recency was right)
      expect(temporalStats.coverageAccuracy).toBe(0);
      // Recency predicted B, B won
      expect(temporalStats.recencyAccuracy).toBe(1);
    });

    it('should track recency wins separately from coverage wins', () => {
      // First: coverage wins
      tracker.recordContradiction(createTemporalShift({
        coverageA: 0.9,
        coverageB: 0.5,
        recencyA: 0.8,
        recencyB: 0.2,
        actualWinner: 'A', // Coverage wins
      }));
      
      // Second: recency wins, coverage loses
      tracker.recordContradiction(createTemporalShift({
        coverageA: 0.9,
        coverageB: 0.5,
        recencyA: 0.2,
        recencyB: 0.8,
        actualWinner: 'B', // Recency wins
      }));
      
      const comparison = tracker.compareSignalPerformance();
      
      // Coverage won once, recency won once
      expect(comparison.coverage.wins).toBe(1);
      expect(comparison.recency.wins).toBe(1);
    });
  });
});
