/**
 * Tests for S57 Variance Validation
 */

import { describe, it, expect } from 'vitest';
import {
  S22VarianceClassifier,
  S57VarianceValidator,
  type S57Contradiction,
  type S57ContradictionType
} from './s57VarianceValidation.js';

// Generate the canonical S57 corpus (60 contradictions)
function generateS57Corpus(): S57Contradiction[] {
  const now = Date.now();
  const contradictions: S57Contradiction[] = [];

  // Type 1: tied-coverage (20 samples)
  for (let i = 0; i < 20; i++) {
    contradictions.push({
      type: 'tied-coverage',
      memoryA: {
        id: `tied-old-${i}`,
        content: 'The correlation between signal X and utility is 0.7',
        timestamp: now - 7 * 24 * 60 * 60 * 1000,
        confidence: 0.6,
        concepts: ['correlation', 'signal-x', 'utility'],
        coverageUniqueness: 0.8,
        isTrue: true
      },
      memoryB: {
        id: `tied-new-${i}`,
        content: 'The correlation is 0.3',
        timestamp: now - 1 * 24 * 60 * 60 * 1000,
        confidence: 0.9,
        concepts: ['correlation', 'signal-x', 'utility'],
        coverageUniqueness: 0.8,
        isTrue: false
      },
      winnerByGroundTruth: `tied-old-${i}`
    });
  }

  // Type 2: high-coverage-false (20 samples)
  for (let i = 0; i < 20; i++) {
    contradictions.push({
      type: 'high-coverage-false',
      memoryA: {
        id: `high-true-${i}`,
        content: 'The API uses port 8080',
        timestamp: now - 5 * 24 * 60 * 60 * 1000,
        confidence: 0.9,
        concepts: ['api', 'port', 'configuration'],
        coverageUniqueness: 0.4,
        isTrue: true
      },
      memoryB: {
        id: `high-false-${i}`,
        content: 'The API uses port 3000 with WebSocket',
        timestamp: now - 2 * 24 * 60 * 60 * 1000,
        confidence: 0.7,
        concepts: ['api', 'port', 'configuration', 'websocket', 'rest'],
        coverageUniqueness: 0.9,
        isTrue: false
      },
      winnerByGroundTruth: `high-true-${i}`
    });
  }

  // Type 3: temporal-shift (20 samples)
  for (let i = 0; i < 20; i++) {
    contradictions.push({
      type: 'temporal-shift',
      memoryA: {
        id: `temp-old-${i}`,
        content: 'The project uses Node.js 14',
        timestamp: now - 30 * 24 * 60 * 60 * 1000,
        confidence: 0.95,
        concepts: ['project', 'nodejs', 'version'],
        coverageUniqueness: 0.75,
        isTrue: false
      },
      memoryB: {
        id: `temp-new-${i}`,
        content: 'The project uses Node.js 18',
        timestamp: now - 2 * 24 * 60 * 60 * 1000,
        confidence: 0.95,
        concepts: ['project', 'nodejs', 'version'],
        coverageUniqueness: 0.75,
        isTrue: true
      },
      winnerByGroundTruth: `temp-new-${i}`
    });
  }

  return contradictions;
}

// Helper function
function getExpectedType(pred: 'high' | 'low-temporal' | 'low-tied'): S57ContradictionType {
  switch (pred) {
    case 'high': return 'high-coverage-false';
    case 'low-temporal': return 'temporal-shift';
    case 'low-tied': return 'tied-coverage';
  }
}

describe('S57 Variance Validation', () => {
  describe('S22VarianceClassifier', () => {
    it('should calculate variance correctly', () => {
      const classifier = new S22VarianceClassifier();
      const a = { coverageUniqueness: 0.8 } as any;
      const b = { coverageUniqueness: 0.4 } as any;
      
      expect(classifier.calculateVariance(a, b)).toBe(0.4);
      expect(classifier.calculateVariance(b, a)).toBe(0.4);
    });

    it('should calculate time gap correctly', () => {
      const classifier = new S22VarianceClassifier();
      const now = Date.now();
      const a = { timestamp: now } as any;
      const b = { timestamp: now - 7 * 24 * 60 * 60 * 1000 } as any;
      
      expect(classifier.calculateTimeGapDays(a, b)).toBe(7);
    });

    it('should classify high variance correctly', () => {
      const classifier = new S22VarianceClassifier(0.3, 7);
      expect(classifier.classifyByVariance(0.5, 1)).toBe('high');
      expect(classifier.classifyByVariance(0.31, 100)).toBe('high');
    });

    it('should classify low temporal correctly', () => {
      const classifier = new S22VarianceClassifier(0.3, 7);
      expect(classifier.classifyByVariance(0.2, 8)).toBe('low-temporal');
      expect(classifier.classifyByVariance(0.1, 30)).toBe('low-temporal');
    });

    it('should classify low tied correctly', () => {
      const classifier = new S22VarianceClassifier(0.3, 7);
      expect(classifier.classifyByVariance(0.2, 5)).toBe('low-tied');
      expect(classifier.classifyByVariance(0.0, 1)).toBe('low-tied');
    });
  });

  describe('S57 Variance Type Validation', () => {
    const corpus = generateS57Corpus();

    it('should have 60 contradictions total', () => {
      expect(corpus.length).toBe(60);
    });

    it('should have 20 of each type', () => {
      const counts = corpus.reduce((acc, c) => {
        acc[c.type] = (acc[c.type] || 0) + 1;
        return acc;
      }, {} as Record<S57ContradictionType, number>);
      
      expect(counts['tied-coverage']).toBe(20);
      expect(counts['high-coverage-false']).toBe(20);
      expect(counts['temporal-shift']).toBe(20);
    });

    it('should have zero variance for tied-coverage', () => {
      const tied = corpus.filter(c => c.type === 'tied-coverage');
      const classifier = new S22VarianceClassifier();
      
      for (const c of tied) {
        const variance = classifier.calculateVariance(c.memoryA, c.memoryB);
        expect(variance).toBe(0);
      }
    });

    it('should have high variance for high-coverage-false', () => {
      const highFalse = corpus.filter(c => c.type === 'high-coverage-false');
      const classifier = new S22VarianceClassifier();
      
      for (const c of highFalse) {
        const variance = classifier.calculateVariance(c.memoryA, c.memoryB);
        expect(variance).toBe(0.5);
      }
    });

    it('should have zero variance for temporal-shift', () => {
      const temporal = corpus.filter(c => c.type === 'temporal-shift');
      const classifier = new S22VarianceClassifier();
      
      for (const c of temporal) {
        const variance = classifier.calculateVariance(c.memoryA, c.memoryB);
        expect(variance).toBe(0);
      }
    });

    it('should have 28-day gap for temporal-shift', () => {
      const temporal = corpus.filter(c => c.type === 'temporal-shift');
      const classifier = new S22VarianceClassifier();
      
      for (const c of temporal) {
        const gap = classifier.calculateTimeGapDays(c.memoryA, c.memoryB);
        expect(gap).toBe(28);
      }
    });

    it('should have 6-day gap for tied-coverage', () => {
      const tied = corpus.filter(c => c.type === 'tied-coverage');
      const classifier = new S22VarianceClassifier();
      
      for (const c of tied) {
        const gap = classifier.calculateTimeGapDays(c.memoryA, c.memoryB);
        expect(gap).toBe(6);
      }
    });
  });

  describe('Variance Prediction Accuracy', () => {
    it('should validate on all 60 samples', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(results.totalSamples).toBe(60);
    });

    it('should predict tied-coverage with 100% accuracy', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const tied = results.accuracyByActual['tied-coverage'];
      expect(tied.accuracy).toBe(1.0);
      expect(tied.samples).toBe(20);
    });

    it('should predict high-coverage-false with 100% accuracy', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const high = results.accuracyByActual['high-coverage-false'];
      expect(high.accuracy).toBe(1.0);
      expect(high.samples).toBe(20);
    });

    it('should predict temporal-shift with 100% accuracy', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const temporal = results.accuracyByActual['temporal-shift'];
      expect(temporal.accuracy).toBe(1.0);
      expect(temporal.samples).toBe(20);
    });

    it('should have perfect overall accuracy', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const totalCorrect = Object.values(results.accuracyByActual)
        .reduce((sum, t) => sum + t.correct, 0);
      expect(totalCorrect / 60).toBe(1.0);
    });

    it('should show correlation between variance and contradiction type', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(Math.abs(results.correlation.varianceVsType)).toBeGreaterThan(0.7);
    });

    it('should show correlation between time gap and temporal shift', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(Math.abs(results.correlation.timeGapVsTemporal)).toBeGreaterThan(0.7);
    });

    it('should have correct confusion matrix', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const totalCorrect = results.confusion
        .filter(c => c.actual === getExpectedType(c.predicted))
        .reduce((sum, c) => sum + c.count, 0);
      expect(totalCorrect).toBe(60);
    });
  });

  describe('Variance Statistics', () => {
    it('should show tied-coverage has low avg variance', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(results.accuracyByActual['tied-coverage'].avgVariance).toBe(0);
    });

    it('should show high-coverage-false has high avg variance', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(results.accuracyByActual['high-coverage-false'].avgVariance).toBe(0.5);
    });

    it('should show temporal-shift has low avg variance', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(results.accuracyByActual['temporal-shift'].avgVariance).toBe(0);
    });

    it('should show temporal-shift has high avg time gap', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(results.accuracyByActual['temporal-shift'].avgTimeGap).toBe(28);
    });

    it('should show tied-coverage has small time gap', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      expect(results.accuracyByActual['tied-coverage'].avgTimeGap).toBe(6);
    });
  });

  describe('Prediction Accuracy by Type', () => {
    it('should predict all low-tied cases correctly', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const tied = results.accuracyByPredicted['low-tied'];
      expect(tied.accuracy).toBe(1);
      expect(tied.samples).toBe(20);
    });

    it('should predict all high cases correctly', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const high = results.accuracyByPredicted['high'];
      expect(high.accuracy).toBe(1);
      expect(high.samples).toBe(20);
    });

    it('should predict all low-temporal cases correctly', () => {
      const corpus = generateS57Corpus();
      const validator = new S57VarianceValidator(corpus);
      const results = validator.runValidation();
      const temporal = results.accuracyByPredicted['low-temporal'];
      expect(temporal.accuracy).toBe(1);
      expect(temporal.samples).toBe(20);
    });
  });
});
