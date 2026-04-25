/**
 * S57 Variance Validation
 * 
 * Tests Session 22's variance-guided learning hypothesis on v24d's
 * Session 57 contradiction corpus (60 real-world contradictions).
 * 
 * Research Question: Does variance accurately predict contradiction type
 * in actual memory scenarios?
 */

// Import S57 corpus types
type S57ContradictionType = 'tied-coverage' | 'high-coverage-false' | 'temporal-shift';

interface S57Memory {
  id: string;
  content: string;
  timestamp: number;
  confidence: number;
  concepts: string[];
  coverageUniqueness: number;
  isTrue: boolean;
}

interface S57Contradiction {
  type: S57ContradictionType;
  memoryA: S57Memory;
  memoryB: S57Memory;
  winnerByGroundTruth: string;
}

// S22 variance classification
type VarianceType = 'high' | 'low-temporal' | 'low-tied';

export interface VariancePrediction {
  actualType: S57ContradictionType;
  predictedType: VarianceType;
  variance: number;
  timeGapDays: number;
  correct: boolean;
}

export interface ValidationResults {
  totalSamples: number;
  accuracyByActual: Record<S57ContradictionType, {
    samples: number;
    correct: number;
    accuracy: number;
    avgVariance: number;
    avgTimeGap: number;
  }>;
  accuracyByPredicted: Record<VarianceType, {
    samples: number;
    accuracy: number;
  }>;
  confusion: Array<{
    actual: S57ContradictionType;
    predicted: VarianceType;
    count: number;
  }>;
  correlation: {
    varianceVsType: number;
    timeGapVsTemporal: number;
  };
}

// ============================================================================
// S22 Classification Logic (from Session 22)
// ============================================================================

export class S22VarianceClassifier {
  private varianceThreshold: number;
  private temporalThresholdDays: number;

  constructor(
    varianceThreshold = 0.3,
    temporalThresholdDays = 7
  ) {
    this.varianceThreshold = varianceThreshold;
    this.temporalThresholdDays = temporalThresholdDays;
  }

  calculateVariance(memA: S57Memory, memB: S57Memory): number {
    return Math.abs(memA.coverageUniqueness - memB.coverageUniqueness);
  }

  calculateTimeGapDays(memA: S57Memory, memB: S57Memory): number {
    return Math.abs(memA.timestamp - memB.timestamp) / (24 * 60 * 60 * 1000);
  }

  classifyByVariance(variance: number, timeGapDays: number): VarianceType {
    if (variance > this.varianceThreshold) {
      return 'high';
    }
    if (timeGapDays > this.temporalThresholdDays) {
      return 'low-temporal';
    }
    return 'low-tied';
  }

  getExpectedS57Type(varType: VarianceType): S57ContradictionType {
    switch (varType) {
      case 'high':
        return 'high-coverage-false';
      case 'low-temporal':
        return 'temporal-shift';
      case 'low-tied':
        return 'tied-coverage';
      default:
        return 'tied-coverage';
    }
  }

  validatePrediction(
    contradiction: S57Contradiction
  ): VariancePrediction {
    const variance = this.calculateVariance(contradiction.memoryA, contradiction.memoryB);
    const timeGapDays = this.calculateTimeGapDays(contradiction.memoryA, contradiction.memoryB);
    const predictedType = this.classifyByVariance(variance, timeGapDays);
    const expectedType = this.getExpectedS57Type(predictedType);
    
    return {
      actualType: contradiction.type,
      predictedType,
      variance,
      timeGapDays,
      correct: contradiction.type === expectedType
    };
  }
}

// ============================================================================
// Validation Runner
// ============================================================================

export class S57VarianceValidator {
  private classifier: S22VarianceClassifier;
  private s57Corpus: S57Contradiction[];

  constructor(s57Corpus: S57Contradiction[]) {
    this.classifier = new S22VarianceClassifier();
    this.s57Corpus = s57Corpus;
  }

  runValidation(): ValidationResults {
    const predictions = this.s57Corpus.map(c => this.classifier.validatePrediction(c));
    
    const byActual: Record<S57ContradictionType, {
      samples: number;
      correct: number;
      varianceSum: number;
      timeGapSum: number;
    }> = {
      'tied-coverage': { samples: 0, correct: 0, varianceSum: 0, timeGapSum: 0 },
      'high-coverage-false': { samples: 0, correct: 0, varianceSum: 0, timeGapSum: 0 },
      'temporal-shift': { samples: 0, correct: 0, varianceSum: 0, timeGapSum: 0 }
    };

    for (const pred of predictions) {
      const agg = byActual[pred.actualType];
      agg.samples++;
      if (pred.correct) agg.correct++;
      agg.varianceSum += pred.variance;
      agg.timeGapSum += pred.timeGapDays;
    }

    const byPredicted: Record<VarianceType, { samples: number; correct: number }> = {
      'high': { samples: 0, correct: 0 },
      'low-temporal': { samples: 0, correct: 0 },
      'low-tied': { samples: 0, correct: 0 }
    };

    for (const pred of predictions) {
      const agg = byPredicted[pred.predictedType];
      agg.samples++;
      if (pred.correct) agg.correct++;
    }

    const confusionMap = new Map<string, number>();
    for (const pred of predictions) {
      const key = `${pred.actualType}|${pred.predictedType}`;
      confusionMap.set(key, (confusionMap.get(key) || 0) + 1);
    }

    const confusion = Array.from(confusionMap.entries()).map(([key, count]) => {
      const [actual, predicted] = key.split('|') as [S57ContradictionType, VarianceType];
      return { actual, predicted, count };
    });

    const varianceVsType = this.calculateVarianceTypeCorrelation(predictions);
    const timeGapVsTemporal = this.calculateTimeGapTemporalCorrelation(predictions);

    return {
      totalSamples: predictions.length,
      accuracyByActual: {
        'tied-coverage': {
          samples: byActual['tied-coverage'].samples,
          correct: byActual['tied-coverage'].correct,
          accuracy: byActual['tied-coverage'].samples > 0 
            ? byActual['tied-coverage'].correct / byActual['tied-coverage'].samples 
            : 0,
          avgVariance: byActual['tied-coverage'].varianceSum / byActual['tied-coverage'].samples,
          avgTimeGap: byActual['tied-coverage'].timeGapSum / byActual['tied-coverage'].samples
        },
        'high-coverage-false': {
          samples: byActual['high-coverage-false'].samples,
          correct: byActual['high-coverage-false'].correct,
          accuracy: byActual['high-coverage-false'].samples > 0
            ? byActual['high-coverage-false'].correct / byActual['high-coverage-false'].samples
            : 0,
          avgVariance: byActual['high-coverage-false'].varianceSum / byActual['high-coverage-false'].samples,
          avgTimeGap: byActual['high-coverage-false'].timeGapSum / byActual['high-coverage-false'].samples
        },
        'temporal-shift': {
          samples: byActual['temporal-shift'].samples,
          correct: byActual['temporal-shift'].correct,
          accuracy: byActual['temporal-shift'].samples > 0
            ? byActual['temporal-shift'].correct / byActual['temporal-shift'].samples
            : 0,
          avgVariance: byActual['temporal-shift'].varianceSum / byActual['temporal-shift'].samples,
          avgTimeGap: byActual['temporal-shift'].timeGapSum / byActual['temporal-shift'].samples
        }
      },
      accuracyByPredicted: {
        'high': {
          samples: byPredicted['high'].samples,
          accuracy: byPredicted['high'].samples > 0
            ? byPredicted['high'].correct / byPredicted['high'].samples
            : 0
        },
        'low-temporal': {
          samples: byPredicted['low-temporal'].samples,
          accuracy: byPredicted['low-temporal'].samples > 0
            ? byPredicted['low-temporal'].correct / byPredicted['low-temporal'].samples
            : 0
        },
        'low-tied': {
          samples: byPredicted['low-tied'].samples,
          accuracy: byPredicted['low-tied'].samples > 0
            ? byPredicted['low-tied'].correct / byPredicted['low-tied'].samples
            : 0
        }
      },
      confusion,
      correlation: {
        varianceVsType: varianceVsType,
        timeGapVsTemporal: timeGapVsTemporal
      }
    };
  }

  private calculateVarianceTypeCorrelation(
    predictions: VariancePrediction[]
  ): number {
    const typeValues = predictions.map(p => {
      if (p.actualType === 'high-coverage-false') return 2;
      if (p.actualType === 'temporal-shift') return 1;
      return 0;
    });
    const variances = predictions.map(p => p.variance);
    return this.pearsonCorrelation(typeValues, variances);
  }

  private calculateTimeGapTemporalCorrelation(
    predictions: VariancePrediction[]
  ): number {
    const isTemporal = predictions.map(p => p.actualType === 'temporal-shift' ? 1 : 0);
    const timeGaps = predictions.map(p => p.timeGapDays);
    return this.pearsonCorrelation(isTemporal, timeGaps);
  }

  private pearsonCorrelation(x: number[], y: number[]): number {
    const n = x.length;
    if (n === 0) return 0;
    
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);
    
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
    
    return denominator === 0 ? 0 : numerator / denominator;
  }
}

export type { S57Contradiction, S57ContradictionType, S57Memory };
