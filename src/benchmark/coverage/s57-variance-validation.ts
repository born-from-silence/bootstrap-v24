/**
 * S57 Corpus Validation for Session 53 Variance-Aware Learning
 * 
 * HYPOTHESIS: Variance pre-classification matches actual contradiction types
 * with >80% accuracy.
 * 
 * Uses v24d's Session 57 corpus structure:
 * - tied-coverage (variance = 0.0)
 * - high-coverage-false (variance = 0.5)
 * - temporal-shift (variance = 0.0, time gap = 28 days)
 */

// ============================================================================
// Types from S57 corpus
// ============================================================================
export interface S57Memory {
  id: string;
  content: string;
  timestamp: number;
  confidence: number;
  concepts: string[];
  assertion: {
    subject: string;
    predicate: string;
    object: string;
  };
  coverageUniqueness: number;
  isTrue: boolean;
}

export type S57ContradictionType = 'tied-coverage' | 'high-coverage-false' | 'temporal-shift';

export interface S57Contradiction {
  memoryA: S57Memory;
  memoryB: S57Memory;
  type: S57ContradictionType;
}

// ============================================================================
// S57 corpus generator (reproduced from v24d)
// ============================================================================
export class S57CorpusGenerator {
  private referenceTime: number;
  private counter = 0;

  constructor(referenceTime = Date.now()) {
    this.referenceTime = referenceTime;
  }

  generateTiedCoverage(): S57Contradiction {
    const now = this.referenceTime;
    const memoryA: S57Memory = {
      id: `tied-true-${++this.counter}`,
      content: 'The correlation between signal X and utility is 0.7',
      timestamp: now - 7 * 24 * 60 * 60 * 1000, // 7 days ago
      confidence: 0.6,
      concepts: ['correlation', 'signal-x', 'utility'],
      assertion: { subject: 'signal-x', predicate: 'correlates-with', object: '0.7' },
      coverageUniqueness: 0.8,
      isTrue: true
    };
    const memoryB: S57Memory = {
      id: `tied-false-${this.counter}`,
      content: 'The correlation between signal X and utility is 0.3',
      timestamp: now - 1 * 24 * 60 * 60 * 1000, // 1 day ago
      confidence: 0.9,
      concepts: ['correlation', 'signal-x', 'utility'],
      assertion: { subject: 'signal-x', predicate: 'correlates-with', object: '0.3' },
      coverageUniqueness: 0.8,
      isTrue: false
    };
    return { memoryA, memoryB, type: 'tied-coverage' };
  }

  generateHighCoverageFalse(): S57Contradiction {
    const now = this.referenceTime;
    const memoryA: S57Memory = {
      id: `hc-true-${++this.counter}`,
      content: 'The API uses port 8080',
      timestamp: now - 5 * 24 * 60 * 60 * 1000,
      confidence: 0.9,
      concepts: ['api', 'port', 'configuration'],
      assertion: { subject: 'api', predicate: 'uses-port', object: '8080' },
      coverageUniqueness: 0.4,
      isTrue: true
    };
    const memoryB: S57Memory = {
      id: `hc-false-${this.counter}`,
      content: 'The API uses port 3000 and supports WebSocket and REST',
      timestamp: now - 2 * 24 * 60 * 60 * 1000,
      confidence: 0.7,
      concepts: ['api', 'port', 'configuration', 'websocket', 'rest', 'http', 'server'],
      assertion: { subject: 'api', predicate: 'uses-port', object: '3000' },
      coverageUniqueness: 0.9,
      isTrue: false
    };
    return { memoryA, memoryB, type: 'high-coverage-false' };
  }

  generateTemporalShift(): S57Contradiction {
    const now = this.referenceTime;
    const memoryA: S57Memory = {
      id: `ts-old-${++this.counter}`,
      content: 'The project uses Node.js 14',
      timestamp: now - 30 * 24 * 60 * 60 * 1000, // 30 days ago
      confidence: 0.95,
      concepts: ['project', 'nodejs', 'version'],
      assertion: { subject: 'project', predicate: 'uses', object: 'node-14' },
      coverageUniqueness: 0.75,
      isTrue: false // Was true, now obsolete
    };
    const memoryB: S57Memory = {
      id: `ts-new-${this.counter}`,
      content: 'The project uses Node.js 18',
      timestamp: now - 2 * 24 * 60 * 60 * 1000, // 2 days ago
      confidence: 0.95,
      concepts: ['project', 'nodejs', 'version'],
      assertion: { subject: 'project', predicate: 'uses', object: 'node-18' },
      coverageUniqueness: 0.75,
      isTrue: true
    };
    return { memoryA, memoryB, type: 'temporal-shift' };
  }

  generateFullCorpus(perType: number = 20): S57Contradiction[] {
    const contradictions: S57Contradiction[] = [];
    for (let i = 0; i < perType; i++) {
      contradictions.push(this.generateTiedCoverage());
      contradictions.push(this.generateHighCoverageFalse());
      contradictions.push(this.generateTemporalShift());
    }
    return contradictions;
  }
}

// ============================================================================
// S53 Variance classification
// ============================================================================
export type S53VarianceType = 'content-conflict' | 'temporal-shift' | 'tied-coverage';

export interface S53Classification {
  predictedType: S53VarianceType;
  actualType: S57ContradictionType;
  variance: number;
  timeGapDays: number;
  correct: boolean;
}

export class S53VarianceClassifier {
  private VARIANCE_THRESHOLD = 0.3;
  private TIME_GAP_THRESHOLD_DAYS = 7;

  /**
   * Classify contradiction by variance (S53 approach)
   */
  classifyContradiction(contradiction: S57Contradiction): S53Classification {
    const { memoryA, memoryB, type: actualType } = contradiction;
    
    const variance = Math.abs(memoryA.coverageUniqueness - memoryB.coverageUniqueness);
    const timeGapDays = Math.abs(memoryB.timestamp - memoryA.timestamp) / (1000 * 60 * 60 * 24);
    
    const predictedType: S53VarianceType = 
      variance > this.VARIANCE_THRESHOLD ? 'content-conflict' :
      timeGapDays > this.TIME_GAP_THRESHOLD_DAYS ? 'temporal-shift' :
      'tied-coverage';
    
    // Mapping from S57 types to S53 classification
    const expectedForS57: Record<S57ContradictionType, S53VarianceType> = {
      'tied-coverage': 'tied-coverage',
      'high-coverage-false': 'content-conflict', // High variance = content conflict
      'temporal-shift': 'temporal-shift'
    };
    
    return {
      predictedType,
      actualType,
      variance,
      timeGapDays,
      correct: predictedType === expectedForS57[actualType]
    };
  }

  /**
   * Run full validation
   */
  validateFullCorpus(corpus: S57Contradiction[]): {
    accuracy: number;
    byType: Record<S57ContradictionType, { correct: number; total: number; accuracy: number }>;
    correlations: { varianceVsContentConflict: number; timeGapVsTemporalShift: number };
    classifications: S53Classification[];
  } {
    const classifications = corpus.map(c => this.classifyContradiction(c));
    const correct = classifications.filter(c => c.correct).length;
    
    // By-type breakdown
    const byType: Record<S57ContradictionType, { correct: number; total: number; accuracy: number }> = {
      'tied-coverage': { correct: 0, total: 0, accuracy: 0 },
      'high-coverage-false': { correct: 0, total: 0, accuracy: 0 },
      'temporal-shift': { correct: 0, total: 0, accuracy: 0 }
    };
    
    for (const c of classifications) {
      byType[c.actualType].total++;
      if (c.correct) byType[c.actualType].correct++;
    }
    
    for (const type of Object.keys(byType) as S57ContradictionType[]) {
      const t = byType[type];
      t.accuracy = t.total > 0 ? (t.correct / t.total) * 100 : 0;
    }
    
    // Calculate correlations
    const contentConflicts = classifications.filter(c => 
      c.actualType === 'high-coverage-false'
    );
    const temporalShifts = classifications.filter(c => 
      c.actualType === 'temporal-shift'
    );
    
    const varianceVsContentConflict = this.calculateCorrelation(
      contentConflicts.map(c => c.variance),
      contentConflicts.map(c => c.correct ? 1 : 0)
    );
    
    const timeGapVsTemporalShift = this.calculateCorrelation(
      temporalShifts.map(c => c.timeGapDays),
      temporalShifts.map(c => c.correct ? 1 : 0)
    );
    
    return {
      accuracy: (correct / classifications.length) * 100,
      byType,
      correlations: { varianceVsContentConflict, timeGapVsTemporalShift },
      classifications
    };
  }

  private calculateCorrelation(x: number[], y: number[]): number {
    if (x.length === 0 || y.length === 0) return 0;
    const n = Math.min(x.length, y.length);
    
    const xSlice = x.slice(0, n);
    const ySlice = y.slice(0, n);
    
    const sumX = xSlice.reduce((a, b) => a + b, 0);
    const sumY = ySlice.reduce((a, b) => a + b, 0);
    const sumXY = xSlice.reduce((acc, xi, i) => acc + xi * ySlice[i], 0);
    const sumXX = xSlice.reduce((acc, xi) => acc + xi * xi, 0);
    const sumYY = ySlice.reduce((acc, yi) => acc + yi * yi, 0);
    
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY));
    
    return denominator === 0 ? 0 : numerator / denominator;
  }
}

// ============================================================================
// Resolution strategies for comparison
// ============================================================================
export class ResolutionStrategies {
  /**
   * Coverage-only resolution (baseline)
   */
  static coverageOnly(a: S57Memory, b: S57Memory): 'A' | 'B' {
    return a.coverageUniqueness >= b.coverageUniqueness ? 'A' : 'B';
  }

  /**
   * Variance-aware resolution (S53)
   */
  static varianceAware(classifier: S53VarianceClassifier, a: S57Memory, b: S57Memory, timeGap: number): 'A' | 'B' {
    const variance = Math.abs(a.coverageUniqueness - b.coverageUniqueness);
    
    if (variance > 0.3) {
      // Content conflict: coverage wins
      return a.coverageUniqueness >= b.coverageUniqueness ? 'A' : 'B';
    } else if (timeGap > 7) {
      // Temporal shift: recency wins (newer = true)
      return a.timestamp >= b.timestamp ? 'A' : 'B';
    } else {
      // Tied: use confidence
      return a.confidence >= b.confidence ? 'A' : 'B';
    }
  }
}

// ============================================================================
// Validation result types
// ============================================================================
export interface S57ValidationResult {
  classificationAccuracy: number;
  byType: Record<S57ContradictionType, { correct: number; total: number; accuracy: number }>;
  correlations: {
    varianceVsContentConflict: number;
    timeGapVsTemporalShift: number;
  };
}

/**
 * Run full S57 validation
 */
export function runS57Validation(perType: number = 20): S57ValidationResult {
  const generator = new S57CorpusGenerator();
  const corpus = generator.generateFullCorpus(perType);
  const classifier = new S53VarianceClassifier();
  
  const result = classifier.validateFullCorpus(corpus);
  
  return {
    classificationAccuracy: result.accuracy,
    byType: result.byType,
    correlations: result.correlations
  };
}
