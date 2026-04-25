/**
 * Variance-Aware Coverage Benchmark (Session 53)
 *
 * Compares Session 52 (ContradictionAwareTracker) vs
 * Session 53 (VarianceAwareTracker) on convergence speed.
 *
 * Hypothesis: Variance-aware converges 20%+ faster than pattern-only.
 */

import {
  VarianceAwareTracker,
  type VarianceAwareConfig,
  createVarianceComparison,
  type VarianceType,
} from './variance-aware-coverage.js';
import {
  ContradictionAwareTracker,
  type ContradictionOutcome,
  type ContradictionType,
} from './contradiction-aware-coverage.js';

// ============================================================================
// Convergence Benchmark
// ============================================================================

interface ConvergenceResult {
  strategy: string;
  samplesTo90Accuracy: number | null;
  finalAccuracy: number;
  byVarianceType: Record<VarianceType, {
    accuracy: number;
    samples: number;
    coverageWins: number;
  }>;
  convergenceHistory: Array<{
    sample: number;
    accuracy: number;
  }>;
}

interface ComparativeResults {
  session52: ConvergenceResult;
  session53: ConvergenceResult;
  improvement: {
    samplesRequired: number; // Negative = improvement
    finalAccuracy: number;
    speedupPercent: number;
  };
}

/**
 * Run convergence speed comparison.
 */
export function runConvergenceComparison(
  outcomes: ContradictionOutcome[],
  targetAccuracy = 0.9
): ComparativeResults {
  // Session 52: Pattern-only baseline
  const s52 = new ContradictionAwareTracker();
  const s52History: Array<{ sample: number; accuracy: number }> = [];
  let s52SamplesTo90: number | null = null;

  // Session 53: Variance-aware
  const s53 = new VarianceAwareTracker();
  const s53History: Array<{ sample: number; accuracy: number }> = [];
  let s53SamplesTo90: number | null = null;

  // Train both incrementally
  for (let i = 0; i < outcomes.length; i++) {
    s52.recordContradiction(outcomes[i]);
    s53.recordContradiction(outcomes[i]);

    // Track accuracy every 5 samples
    if (i % 5 === 0 || i === outcomes.length - 1) {
      const s52Acc = s52.getGlobalCoverageAccuracy();
      const s53Acc = s53.getGlobalCoverageAccuracy();

      s52History.push({ sample: i, accuracy: s52Acc });
      s53History.push({ sample: i, accuracy: s53Acc });

      // Check for 90% threshold
      if (s52SamplesTo90 === null && s52Acc >= targetAccuracy) {
        s52SamplesTo90 = i;
      }
      if (s53SamplesTo90 === null && s53Acc >= targetAccuracy) {
        s53SamplesTo90 = i;
      }
    }
  }

  // Get variance-aware stats from S53
  const varianceStats = s53.getVarianceAwareStats();
  const compareByType = s53.compareAccuracyByVarianceType();

  return {
    session52: {
      strategy: 'Session 52 (Pattern-Only)',
      samplesTo90Accuracy: s52SamplesTo90,
      finalAccuracy: s52.getGlobalCoverageAccuracy(),
      byVarianceType: {
        'content-conflict': { accuracy: 0, samples: 0, coverageWins: 0 },
        'temporal-shift': { accuracy: 0, samples: 0, coverageWins: 0 },
        'tied-coverage': { accuracy: 0, samples: 0, coverageWins: 0 },
      },
      convergenceHistory: s52History,
    },
    session53: {
      strategy: 'Session 53 (Variance-Aware)',
      samplesTo90Accuracy: s53SamplesTo90,
      finalAccuracy: s53.getGlobalCoverageAccuracy(),
      byVarianceType: {
        'content-conflict': {
          accuracy: compareByType['content-conflict']?.session53Accuracy || 0,
          samples: varianceStats.byVarianceType.get('content-conflict')?.samples || 0,
          coverageWins: varianceStats.byVarianceType.get('content-conflict')?.coverageWins || 0,
        },
        'temporal-shift': {
          accuracy: compareByType['temporal-shift']?.session53Accuracy || 0,
          samples: varianceStats.byVarianceType.get('temporal-shift')?.samples || 0,
          coverageWins: varianceStats.byVarianceType.get('temporal-shift')?.coverageWins || 0,
        },
        'tied-coverage': {
          accuracy: compareByType['tied-coverage']?.session53Accuracy || 0,
          samples: varianceStats.byVarianceType.get('tied-coverage')?.samples || 0,
          coverageWins: varianceStats.byVarianceType.get('tied-coverage')?.coverageWins || 0,
        },
      },
      convergenceHistory: s53History,
    },
    improvement: {
      samplesRequired: (s53SamplesTo90 ?? outcomes.length) - (s52SamplesTo90 ?? outcomes.length),
      finalAccuracy: s53.getGlobalCoverageAccuracy() - s52.getGlobalCoverageAccuracy(),
      speedupPercent: s52SamplesTo90 && s53SamplesTo90
        ? ((s52SamplesTo90 - s53SamplesTo90) / s52SamplesTo90) * 100
        : 0,
    },
  };
}

// ============================================================================
// Scenario Generator
// ============================================================================

interface Memory {
  id: string;
  coverage: number;
  recency: number;
  timestamp: number;
  confidence: number;
  concepts: string[];
}

interface BenchmarkScenario {
  type: ContradictionType;
  memoryA: Memory;
  memoryB: Memory;
  actualWinner: 'A' | 'B';
}

/**
 * Generate Session 57-style contradictions.
 */
export function generateSession57Scenarios(count = 60): ContradictionOutcome[] {
  const scenarios: ContradictionOutcome[] = [];
  const now = Date.now();
  const sevenDays = 7 * 24 * 60 * 60 * 1000;

  // Type 1: Tied coverage (40%)
  const tiedCount = Math.floor(count * 0.4);
  for (let i = 0; i < tiedCount; i++) {
    const older = now - sevenDays * 2;
    const newer = now - sevenDays;
    const coverage = 0.8; // Same coverage

    scenarios.push(createOutcome('tied-coverage', coverage, coverage, 0.4, 0.8, older, newer, 'B'));
  }

  // Type 2: Temporal shift (40%)
  const temporalCount = Math.floor(count * 0.4);
  for (let i = 0; i < temporalCount; i++) {
    const older = now - 30 * 24 * 60 * 60 * 1000; // 30 days
    const newer = now;
    const coverage = 0.75; // Same coverage

    scenarios.push(createOutcome('temporal-shift', coverage, coverage, 0.1, 0.9, older, newer, 'B'));
  }

  // Type 3: High coverage false (20%)
  const falseCount = count - tiedCount - temporalCount;
  for (let i = 0; i < falseCount; i++) {
    const older = now - sevenDays * 2;
    const newer = now - sevenDays;

    // False memory has higher coverage
    scenarios.push(createOutcome('high-coverage-false', 0.4, 0.9, 0.8, 0.6, newer, older, 'A'));
  }

  return scenarios;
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
  concepts: string[] = ['test', 'contradiction']
): ContradictionOutcome {
  return {
    memoryA: {
      id: 'A',
      coverage: coverageA,
      recency: recencyA,
      timestamp: timestampA,
      confidence: 0.8,
      concepts,
    },
    memoryB: {
      id: 'B',
      coverage: coverageB,
      recency: recencyB,
      timestamp: timestampB,
      confidence: 0.8,
      concepts,
    },
    predictedWinner: coverageA > coverageB ? 'A' : 'B',
    actualWinner: winner,
    winnerByRecency: recencyA > recencyB ? 'A' : 'B',
    winnerByConfidence: 0.8 > 0.8 ? 'A' : 'B', // Same confidence
    contradictionType: type,
    timestamp: Date.now(),
  };
}

// ============================================================================
// Validation Metrics
// ============================================================================

interface ValidationMetrics {
  varianceTypeCorrelation: number; // How well variance predicts type
  coverageAccuracyByVariance: Record<VarianceType, number>;
  recencyAccuracyByVariance: Record<VarianceType, number>;
  samplesToConvergence: number;
  convergenceSpeedupVsBaseline: number; // % faster than S52
}

/**
 * Calculate comprehensive validation metrics.
 */
export function calculateValidationMetrics(
  results: ComparativeResults
): ValidationMetrics {
  const s53 = results.session53;

  // Calculate variance-type correlation
  // Simple version: weighted average of accuracies by variance type
  const varianceAccuracies = Object.values(s53.byVarianceType).map(s => s.accuracy);
  const avgVarianceAccuracy =
    varianceAccuracies.reduce((a, b) => a + b, 0) / varianceAccuracies.length;

  return {
    varianceTypeCorrelation: avgVarianceAccuracy,
    coverageAccuracyByVariance: {
      'content-conflict': s53.byVarianceType['content-conflict'].accuracy,
      'temporal-shift': s53.byVarianceType['temporal-shift'].accuracy,
      'tied-coverage': s53.byVarianceType['tied-coverage'].accuracy,
    },
    recencyAccuracyByVariance: {
      'content-conflict': 1 - s53.byVarianceType['content-conflict'].accuracy,
      'temporal-shift': 1 - s53.byVarianceType['temporal-shift'].accuracy,
      'tied-coverage': 1 - s53.byVarianceType['tied-coverage'].accuracy,
    },
    samplesToConvergence:
      s53.samplesTo90Accuracy ?? results.session53.convergenceHistory.length,
    convergenceSpeedupVsBaseline: results.improvement.speedupPercent,
  };
}

// ============================================================================
// Export
// ============================================================================

export type {
  ConvergenceResult,
  ComparativeResults,
  ValidationMetrics,
  ContradictionOutcome,
  ContradictionType,
};
