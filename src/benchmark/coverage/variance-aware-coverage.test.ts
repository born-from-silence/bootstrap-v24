import { describe, test, expect, beforeEach } from 'vitest';
import {
  VarianceAwareTracker,
  type VarianceAwareConfig,
  DEFAULT_VARIANCE_AWARE_CONFIG,
  type VarianceType,
  createVarianceComparison,
} from './variance-aware-coverage.js';
import type { ContradictionOutcome, ContradictionType } from './contradiction-aware-coverage.js';

describe('VarianceAwareTracker', () => {
  const now = Date.now();
  const sevenDays = 7 * 24 * 60 * 60 * 1000;

  interface ContradictionMemory {
    id: string;
    coverage: number;
    recency: number;
    timestamp: number;
    confidence: number;
    concepts: string[];
  }

  function createMemory(
    id: string,
    coverage: number,
    recency: number,
    timestamp: number,
    concepts: string[]
  ): ContradictionMemory {
    return {
      id,
      coverage,
      recency,
      timestamp,
      confidence: 0.8,
      concepts,
    };
  }

  function createOutcome(
    type: ContradictionType,
    coverageA: number,
    coverageB: number,
    recencyA: number,
    recencyB: number,
    timestampA: number,
    timestampB: number,
    winner: 'A' | 'B',
    concepts: string[] = ['test', 'concept']
  ): ContradictionOutcome {
    const memoryA = createMemory('A', coverageA, recencyA, timestampA, concepts);
    const memoryB = createMemory('B', coverageB, recencyB, timestampB, concepts);
    
    const coveragePredictedA = coverageA > coverageB;
    const recencyPredictedA = recencyA > recencyB;
    
    return {
      memoryA: memoryA as any,
      memoryB: memoryB as any,
      predictedWinner: coveragePredictedA ? 'A' : 'B',
      actualWinner: winner,
      winnerByRecency: recencyPredictedA ? 'A' : 'B',
      winnerByConfidence: memoryA.confidence > memoryB.confidence ? 'A' : 'B',
      contradictionType: type,
      timestamp: Date.now(),
    };
  }

  describe('Variance Calculation', () => {
    test('calculates coverage variance correctly', () => {
      const tracker = new VarianceAwareTracker();
      
      const memA = createMemory('A', 0.8, 0.5, now, ['test']);
      const memB = createMemory('B', 0.5, 0.8, now, ['test']);
      
      const variance = tracker.calculateCoverageVariance(memA as any, memB as any);
      expect(variance).toBeCloseTo(0.3, 5);
    });

    test('classifies high variance as content-conflict', () => {
      const tracker = new VarianceAwareTracker();
      
      const type = tracker.classifyByVariance(0.5, sevenDays); // High variance
      expect(type).toBe('content-conflict');
    });

    test('classifies low variance + large time gap as temporal-shift', () => {
      const tracker = new VarianceAwareTracker();
      
      const type = tracker.classifyByVariance(0.1, sevenDays + 1); // Low variance, big gap
      expect(type).toBe('temporal-shift');
    });

    test('classifies low variance + small time gap as tied-coverage', () => {
      const tracker = new VarianceAwareTracker();
      
      const type = tracker.classifyByVariance(0.0, 1000); // Low variance, small gap
      expect(type).toBe('tied-coverage');
    });
  });

  describe('Learning Weights by Variance Type', () => {
    test('content-conflict boosts coverage weight', () => {
      const tracker = new VarianceAwareTracker({}, { contentConflictCoverageBoost: 1.5 });
      
      const weights = tracker.getVarianceLearningWeights('content-conflict');
      expect(weights.coverageWeight).toBe(1.5);
      expect(weights.recencyWeight).toBe(0.5);
      expect(weights.varianceType).toBe('content-conflict');
    });

    test('temporal-shift boosts recency weight', () => {
      const tracker = new VarianceAwareTracker({}, { temporalConflictRecencyBoost: 2.0 });
      
      const weights = tracker.getVarianceLearningWeights('temporal-shift');
      expect(weights.recencyWeight).toBe(2.0);
      expect(weights.coverageWeight).toBe(0.3);
      expect(weights.varianceType).toBe('temporal-shift');
    });

    test('tied-coverage uses balanced weights', () => {
      const tracker = new VarianceAwareTracker({}, { tiedCoverageDampen: 0.8 });
      
      const weights = tracker.getVarianceLearningWeights('tied-coverage');
      expect(weights.coverageWeight).toBe(0.8);
      expect(weights.recencyWeight).toBe(0.8);
      expect(weights.confidenceWeight).toBe(1.0);
    });
  });

  describe('Variance Stats Tracking', () => {
    test('tracks stats by variance type', () => {
      const tracker = new VarianceAwareTracker();
      
      // Add content conflict (coverage wins)
      tracker.recordContradiction(createOutcome(
        'high-coverage-false', 0.9, 0.4, 0.5, 0.8,
        now - sevenDays, now, 'A', ['test']
      ));
      
      const stats = tracker.getVarianceAwareStats();
      
      expect(stats.byVarianceType.size).toBe(3);
      expect(stats.byVarianceType.get('content-conflict')!.samples).toBeGreaterThanOrEqual(1);
    });

    test('tracks convergence history', () => {
      const tracker = new VarianceAwareTracker();
      
      // Add several contradictions
      for (let i = 0; i < 10; i++) {
        tracker.recordContradiction(createOutcome(
          'high-coverage-false', 0.9, 0.4, 0.5, 0.8,
          now - sevenDays, now, 'A', ['test']
        ));
      }
      
      const stats = tracker.getVarianceAwareStats();
      expect(stats.convergenceHistory.length).toBeGreaterThan(0);
    });
  });

  describe('Session 52 Compatibility', () => {
    test('inherits ContradictionAwareTracker functionality', () => {
      const tracker = new VarianceAwareTracker();
      
      tracker.recordContradiction(createOutcome(
        'high-coverage-false', 0.9, 0.4, 0.5, 0.8,
        now - sevenDays, now, 'A', ['test']
      ));
      
      // Should have global stats from parent
      const globalStats = tracker.getGlobalStats();
      expect(globalStats.totalContradictions).toBe(1);
    });

    test('can calculate hybrid scores', () => {
      const tracker = new VarianceAwareTracker();
      
      const result = tracker.calculateHybridScore(0.8, 0.5, 0.9, ['test']);
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(1);
    });
  });

  describe('Variance Comparison', () => {
    test('s53 classifies contradictions correctly', () => {
      const tracker = new VarianceAwareTracker();
      
      // Scenario from Session 57: high-coverage-false (variance = 0.5)
      const outcome = createOutcome(
        'high-coverage-false',
        0.9, 0.4,  // coverage: 0.9 vs 0.4, variance = 0.5
        0.5, 0.8,
        now - sevenDays, now - 1,
        'A', // Winner is A (true)
        ['correlation', 'signal-x', 'validation']
      );
      
      tracker.recordContradiction(outcome);
      
      const variance = tracker.calculateCoverageVariance(outcome.memoryA, outcome.memoryB);
      expect(variance).toBe(0.5);
      
      const type = tracker.classifyByVariance(variance, Math.abs(outcome.memoryA.timestamp - outcome.memoryB.timestamp));
      expect(type).toBe('content-conflict'); // Because variance >= 0.3
    });

    test('s53 routes learning correctly', () => {
      const tracker = new VarianceAwareTracker();
      
      // Content conflict should route to coverage
      const weights = tracker.getVarianceLearningWeights('content-conflict');
      expect(weights.coverageWeight).toBeGreaterThan(weights.recencyWeight);
      
      // Temporal shift should route to recency
      const temporalWeights = tracker.getVarianceLearningWeights('temporal-shift');
      expect(temporalWeights.recencyWeight).toBeGreaterThan(temporalWeights.coverageWeight);
    });
  });

  describe('Comparative Analysis', () => {
    test('creates comparison between s52 and s53', () => {
      const outcomes = [
        createOutcome('high-coverage-false', 0.9, 0.4, 0.5, 0.8, now - sevenDays, now, 'A', ['test']),
        createOutcome('temporal-shift', 0.75, 0.75, 0.9, 0.1, now - 30 * 24 * 60 * 60 * 1000, now, 'B', ['test']),
        createOutcome('tied-coverage', 0.8, 0.8, 0.1, 0.9, now - sevenDays, now - 1, 'B', ['test']),
      ];
      
      const comparison = createVarianceComparison(outcomes);
      
      expect(comparison.session52).toBeDefined();
      expect(comparison.session53).toBeDefined();
      expect(comparison.comparison).toBeDefined();
    });
  });
});
