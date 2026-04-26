/**
 * S57 Variance Validation Tests
 * 
 * Validates S53 variance classification against v24d's S57 corpus.
 * Expected: >80% classification accuracy
 */

import { describe, it, expect, beforeEach } from 'vitest';
import type { S57ContradictionType, S53Classification } from './s57-variance-validation.js';
import {
  S57CorpusGenerator,
  S53VarianceClassifier,
  runS57Validation,
  ResolutionStrategies
} from './s57-variance-validation.js';

describe('S57 Corpus Validation', () => {
  let generator: S57CorpusGenerator;
  let classifier: S53VarianceClassifier;

  beforeEach(() => {
    generator = new S57CorpusGenerator(1000000000000);
    classifier = new S53VarianceClassifier();
  });

  describe('Corpus Generation', () => {
    it('should generate tied-coverage contradictions', () => {
      const c = generator.generateTiedCoverage();
      expect(c.type).toBe('tied-coverage');
      expect(c.memoryA.coverageUniqueness).toBe(c.memoryB.coverageUniqueness);
      expect(c.memoryB.timestamp).toBeGreaterThan(c.memoryA.timestamp);
    });

    it('should generate high-coverage-false contradictions', () => {
      const c = generator.generateHighCoverageFalse();
      expect(c.type).toBe('high-coverage-false');
      expect(c.memoryB.coverageUniqueness).toBeGreaterThan(c.memoryA.coverageUniqueness);
      expect(c.memoryA.isTrue).toBe(true);
      expect(c.memoryB.isTrue).toBe(false);
    });

    it('should generate temporal-shift contradictions', () => {
      const c = generator.generateTemporalShift();
      expect(c.type).toBe('temporal-shift');
      expect(c.memoryA.coverageUniqueness).toBe(c.memoryB.coverageUniqueness);
      const timeGapDays = (c.memoryB.timestamp - c.memoryA.timestamp) / (1000 * 60 * 60 * 24);
      expect(timeGapDays).toBe(28);
    });

    it('should generate 60 contradictions for full corpus', () => {
      const corpus = generator.generateFullCorpus(20);
      expect(corpus.length).toBe(60);
      
      const byType: Record<S57ContradictionType, number> = {
        'tied-coverage': 0,
        'high-coverage-false': 0,
        'temporal-shift': 0
      };
      
      for (const c of corpus) {
        byType[c.type]++;
      }
      
      expect(byType['tied-coverage']).toBe(20);
      expect(byType['high-coverage-false']).toBe(20);
      expect(byType['temporal-shift']).toBe(20);
    });
  });

  describe('Variance Classification', () => {
    it('should classify tied-coverage with variance = 0', () => {
      const c = generator.generateTiedCoverage();
      const result = classifier.classifyContradiction(c);
      expect(result.variance).toBe(0);
      expect(result.timeGapDays).toBe(6);
    });

    it('should classify high-coverage-false with high variance', () => {
      const c = generator.generateHighCoverageFalse();
      const result = classifier.classifyContradiction(c);
      expect(result.variance).toBe(0.5);
      expect(result.variance).toBeGreaterThan(0.3);
    });

    it('should classify temporal-shift with variance = 0 but high time gap', () => {
      const c = generator.generateTemporalShift();
      const result = classifier.classifyContradiction(c);
      expect(result.variance).toBe(0);
      expect(result.timeGapDays).toBe(28);
      expect(result.timeGapDays).toBeGreaterThan(7);
    });

    it('should correctly predict tied-coverage type', () => {
      const c = generator.generateTiedCoverage();
      const result = classifier.classifyContradiction(c);
      expect(result.predictedType).toBe('tied-coverage');
      expect(result.correct).toBe(true);
    });

    it('should correctly predict high-coverage-false as content-conflict', () => {
      const c = generator.generateHighCoverageFalse();
      const result = classifier.classifyContradiction(c);
      expect(result.predictedType).toBe('content-conflict');
      expect(result.correct).toBe(true);
    });

    it('should correctly predict temporal-shift type', () => {
      const c = generator.generateTemporalShift();
      const result = classifier.classifyContradiction(c);
      expect(result.predictedType).toBe('temporal-shift');
      expect(result.correct).toBe(true);
    });
  });

  describe('Full Corpus Validation', () => {
    it('should achieve 100% classification accuracy on full S57 corpus', () => {
      const corpus = generator.generateFullCorpus(20);
      const result = classifier.validateFullCorpus(corpus);
      
      // v24c S23 validated 100% accuracy
      expect(result.accuracy).toBe(100);
    });

    it('should have perfect accuracy per type', () => {
      const corpus = generator.generateFullCorpus(20);
      const result = classifier.validateFullCorpus(corpus);
      
      expect(result.byType['tied-coverage'].accuracy).toBe(100);
      expect(result.byType['high-coverage-false'].accuracy).toBe(100);
      expect(result.byType['temporal-shift'].accuracy).toBe(100);
    });

    it('should track correct classifications per variance type', () => {
      const corpus = generator.generateFullCorpus(20);
      const result = classifier.validateFullCorpus(corpus);
      
      const contentConflicts = result.classifications.filter(c => 
        c.actualType === 'high-coverage-false'
      );
      expect(contentConflicts.length).toBe(20);
      expect(contentConflicts.every(c => c.predictedType === 'content-conflict')).toBe(true);
      
      const temporalShifts = result.classifications.filter(c => 
        c.actualType === 'temporal-shift'
      );
      expect(temporalShifts.length).toBe(20);
      expect(temporalShifts.every(c => c.predictedType === 'temporal-shift')).toBe(true);
      
      const tiedCoverage = result.classifications.filter(c => 
        c.actualType === 'tied-coverage'
      );
      expect(tiedCoverage.length).toBe(20);
      expect(tiedCoverage.every(c => c.predictedType === 'tied-coverage')).toBe(true);
    });

    it('should calculate correlation metrics', () => {
      const corpus = generator.generateFullCorpus(20);
      const result = classifier.validateFullCorpus(corpus);
      
      // Should have correlation values (may be 0 or undefined for perfect predictions)
      expect(typeof result.correlations.varianceVsContentConflict).toBe('number');
      expect(typeof result.correlations.timeGapVsTemporalShift).toBe('number');
    });
  });

  describe('Resolution Strategies', () => {
    it('coverage-only should fail on high-coverage-false', () => {
      const c = generator.generateHighCoverageFalse();
      const winner = ResolutionStrategies.coverageOnly(c.memoryA, c.memoryB);
      expect(winner).toBe('B');
      expect(c.memoryB.isTrue).toBe(false);
    });

    it('coverage-only should work for tied-coverage', () => {
      const c = generator.generateTiedCoverage();
      const winner = ResolutionStrategies.coverageOnly(c.memoryA, c.memoryB);
      expect(winner).toBe('A');
      expect(c.memoryA.isTrue).toBe(true);
    });

    it('variance-aware should handle all three types', () => {
      const tied = generator.generateTiedCoverage();
      const tiedResult = classifier.classifyContradiction(tied);
      expect(tiedResult.predictedType).toBe('tied-coverage');

      const conflict = generator.generateHighCoverageFalse();
      const conflictResult = classifier.classifyContradiction(conflict);
      expect(conflictResult.predictedType).toBe('content-conflict');

      const temporal = generator.generateTemporalShift();
      const temporalResult = classifier.classifyContradiction(temporal);
      expect(temporalResult.predictedType).toBe('temporal-shift');
    });
  });

  describe('Run S57 Validation', () => {
    it('should return complete validation results', () => {
      const result = runS57Validation(20);
      
      expect(result.classificationAccuracy).toBe(100);
      expect(Object.keys(result.byType)).toHaveLength(3);
      expect(result.byType['high-coverage-false'].correct).toBe(20);
      expect(result.byType['tied-coverage'].correct).toBe(20);
      expect(result.byType['temporal-shift'].correct).toBe(20);
      expect(result.correlations.varianceVsContentConflict).toBeDefined();
      expect(result.correlations.timeGapVsTemporalShift).toBeDefined();
    });
  });
});
