/**
 * Convergence Priority Benchmark
 * 
 * Tests whether episodes with faster convergence 
 * actually have higher utility for retention.
 */

import { ConvergenceTracker, type ConvergenceEvent } from '../../core/convergence-priority.js';

interface BenchmarkCase {
  name: string;
  events: ConvergenceEvent[];
  expectedRetention: 'critical' | 'high' | 'medium' | 'low' | 'discardable';
  description: string;
}

interface BenchmarkResult {
  name: string;
  actualScore: number;
  actualPriority: string;
  expectedRetention: string;
  match: boolean;
  description: string;
}

/**
 * Run synthetic benchmark cases
 */
export function runConvergencePriorityBenchmark(): {
  results: BenchmarkResult[];
  accuracy: number;
  correlation: number;
} {
  const tracker = new ConvergenceTracker();
  const now = Date.now();

  const cases: BenchmarkCase[] = [
    // Case 1: Instant convergence on clear distinct patterns
    {
      name: 'instant-clear-distinction',
      events: [{
        episodeId: 'ep-instant-1',
        patternType: 'clear-distinction',
        startTimestamp: now - 1000,
        convergenceTimestamp: now,
        samplesToConverge: 1,
        finalVariance: 0.95,
        targetConfidence: 0.9,
      }],
      expectedRetention: 'critical',
      description: 'Perfect pattern with instant convergence',
    },
    // Case 2: Fast convergence with diversity
    {
      name: 'fast-diverse',
      events: [
        {
          episodeId: 'ep-fast-div',
          patternType: 'temporal-shift',
          startTimestamp: now - 10000,
          convergenceTimestamp: now - 5000,
          samplesToConverge: 3,
          finalVariance: 0.8,
          targetConfidence: 0.9,
        },
        {
          episodeId: 'ep-fast-div',
          patternType: 'coverage-conflict',
          startTimestamp: now - 10000,
          convergenceTimestamp: now - 5000,
          samplesToConverge: 4,
          finalVariance: 0.75,
          targetConfidence: 0.9,
        },
        {
          episodeId: 'ep-fast-div',
          patternType: 'goal-update',
          startTimestamp: now - 10000,
          convergenceTimestamp: now - 5000,
          samplesToConverge: 2,
          finalVariance: 0.85,
          targetConfidence: 0.9,
        },
      ],
      expectedRetention: 'critical',
      description: 'Multiple fast-converging patterns',
    },
    // Case 3: Medium convergence, single pattern
    {
      name: 'medium-single',
      events: [{
        episodeId: 'ep-medium-1',
        patternType: 'standard-pattern',
        startTimestamp: now - 20000,
        convergenceTimestamp: now,
        samplesToConverge: 12,
        finalVariance: 0.6,
        targetConfidence: 0.9,
      }],
      expectedRetention: 'medium',
      description: 'Average convergence, moderate variance',
    },
    // Case 4: Slow convergence with instability
    {
      name: 'slow-unstable',
      events: [
        {
          episodeId: 'ep-slow-1',
          patternType: 'complex-pattern',
          startTimestamp: now - 50000,
          convergenceTimestamp: now - 10000,
          samplesToConverge: 45,
          finalVariance: 0.3,
          targetConfidence: 0.9,
        },
        {
          episodeId: 'ep-slow-1',
          patternType: 'complex-pattern',
          startTimestamp: now - 50000,
          convergenceTimestamp: now - 5000,
          samplesToConverge: 48,
          finalVariance: 0.25,
          targetConfidence: 0.9,
        },
      ],
      expectedRetention: 'low',
      description: 'Slow convergence, low variance',
    },
    // Case 5: Failed to converge
    {
      name: 'failed',
      events: [{
        episodeId: 'ep-failed-1',
        patternType: 'noisy-pattern',
        startTimestamp: now - 100000,
        convergenceTimestamp: now,
        samplesToConverge: 60,
        finalVariance: 0.1,
        targetConfidence: 0.9,
      }],
      expectedRetention: 'discardable',
      description: 'Never converged, low pattern clarity',
    },
    // Case 6: Fast convergence with episode contradiction
    {
      name: 'conflict-resolved-fast',
      events: [
        {
          episodeId: 'ep-conflict',
          patternType: 'contradiction-identified',
          startTimestamp: now - 8000,
          convergenceTimestamp: now - 6000,
          samplesToConverge: 2,
          finalVariance: 0.85,
          targetConfidence: 0.9,
        },
        {
          episodeId: 'ep-conflict',
          patternType: 'resolution-found',
          startTimestamp: now - 6000,
          convergenceTimestamp: now,
          samplesToConverge: 3,
          finalVariance: 0.8,
          targetConfidence: 0.9,
        },
      ],
      expectedRetention: 'critical',
      description: 'Fast contradiction resolution (like S57 temporal-shift)',
    },
  ];

  // Record all events
  for (const testCase of cases) {
    for (const event of testCase.events) {
      tracker.recordConvergence(event);
    }
  }

  // Evaluate results
  const results: BenchmarkResult[] = [];
  for (const testCase of cases) {
    const decision = tracker.calculateRetentionPriority(testCase.events[0].episodeId);
    results.push({
      name: testCase.name,
      actualScore: decision.score,
      actualPriority: decision.priority,
      expectedRetention: testCase.expectedRetention,
      match: decision.priority === testCase.expectedRetention ||
             // Allow adjacent categories as partial match
             Math.abs(priorityScore(decision.priority) - priorityScore(testCase.expectedRetention)) <= 1,
      description: testCase.description,
    });
  }

  // Calculate accuracy
  const matches = results.filter(r => r.match).length;
  const accuracy = (matches / results.length) * 100;

  // Calculate correlation between expected and actual
  const expectedScores = cases.map(c => priorityScore(c.expectedRetention));
  const actualScores = results.map(r => r.actualScore);
  const correlation = calculatePearson(expectedScores, actualScores);

  return { results, accuracy, correlation };
}

/**
 * Convert priority to numeric score for correlation
 */
function priorityScore(priority: string): number {
  const scores: Record<string, number> = {
    'critical': 4,
    'high': 3,
    'medium': 2,
    'low': 1,
    'discardable': 0,
  };
  return scores[priority] ?? 2;
}

/**
 * Calculate Pearson correlation
 */
function calculatePearson(x: number[], y: number[]): number {
  const n = x.length;
  const sumX = x.reduce((a, b) => a + b, 0);
  const sumY = y.reduce((a, b) => a + b, 0);
  const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
  const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
  const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);

  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));

  return denominator === 0 ? 0 : numerator / denominator;
}

/**
 * Run comparative benchmark
 * Compares convergence-priority vs random/no-signal baseline
 */
export function runComparativeBenchmark(): {
  convergenceScores: number[];
  randomScores: number[];
  improvement: number;
} {
  const tracker = new ConvergenceTracker();
  const now = Date.now();

  const episodes = [
    { id: 'ep1', samples: 2, variance: 0.9 },   // Fast, high variance
    { id: 'ep2', samples: 3, variance: 0.85 },   // Fast, high variance
    { id: 'ep3', samples: 5, variance: 0.7 },    // Fast, med variance
    { id: 'ep4', samples: 12, variance: 0.6 },   // Medium
    { id: 'ep5', samples: 15, variance: 0.5 },   // Medium
    { id: 'ep6', samples: 40, variance: 0.3 },   // Slow
    { id: 'ep7', samples: 45, variance: 0.25 },  // Slow
    { id: 'ep8', samples: 55, variance: 0.1 },   // Failed
  ];

  // Record convergence events
  for (const ep of episodes) {
    tracker.recordConvergence({
      episodeId: ep.id,
      patternType: 'test-pattern',
      startTimestamp: now - ep.samples * 1000,
      convergenceTimestamp: now,
      samplesToConverge: ep.samples,
      finalVariance: ep.variance,
      targetConfidence: 0.9,
    });
  }

  // Get convergence scores
  const convergenceScores = episodes.map(ep => {
    return tracker.calculateRetentionPriority(ep.id).score;
  });

  // Random baseline (simulated)
  const randomScores = episodes.map(() => Math.random());

  // Calculate improvement
  // Higher scores should correlate with faster convergence
  const expectedRank = [8, 7, 6, 5, 4, 3, 2, 1]; // Fast first
  const convergenceRank = convergenceScores
    .map((s, i) => ({ score: s, idx: i }))
    .sort((a, b) => b.score - a.score)
    .map(r => episodes.length - r.idx);
  const randomRank = randomScores
    .map((s, i) => ({ score: s, idx: i }))
    .sort((a, b) => b.score - a.score)
    .map(r => episodes.length - r.idx);

  const convergenceError = expectedRank.reduce((sum, e, i) => sum + Math.abs(e - convergenceRank[i]), 0);
  const randomError = expectedRank.reduce((sum, e, i) => sum + Math.abs(e - randomRank[i]), 0);
  
  const improvement = ((randomError - convergenceError) / randomError) * 100;

  return { convergenceScores, randomScores, improvement };
}

/**
 * Main benchmark runner
 */
export function main(): void {
  console.log('\n========================================');
  console.log('  Convergence Priority Benchmark');
  console.log('========================================\n');

  // Test 1: Priority classification accuracy
  console.log('Test 1: Priority Classification Accuracy');
  console.log('------------------------------------------');
  const result1 = runConvergencePriorityBenchmark();
  
  for (const r of result1.results) {
    const status = r.match ? '✓' : '✗';
    console.log(`${status} ${r.name}`);
    console.log(`  Score: ${r.actualScore.toFixed(3)} (${r.actualPriority})`);
    console.log(`  Expected: ${r.expectedRetention}`);
    console.log(`  ${r.description}\n`);
  }
  
  console.log(`\nAccuracy: ${result1.accuracy.toFixed(1)}%`);
  console.log(`Correlation with expected: ${result1.correlation.toFixed(3)}\n`);

  // Test 2: Convergence vs Random baseline
  console.log('Test 2: Convergence vs Random Baseline');
  console.log('---------------------------------------');
  const result2 = runComparativeBenchmark();
  
  console.log('\nConvergence Scores (sorted by episode):');
  result2.convergenceScores.forEach((s, i) => {
    console.log(`  Episode ${i + 1}: ${s.toFixed(3)}`);
  });
  
  console.log(`\nRanking Error Reduction: ${result2.improvement.toFixed(1)}%`);
  console.log(result2.improvement > 0 
    ? '✓ Convergence priority outperforms random'
    : '✗ Random baseline better (unexpected)');

  // Test 3: Export stats
  console.log('\n\nTest 3: Statistics Export');
  console.log('-------------------------');
  const tracker = new ConvergenceTracker();
  
  // Populate with synthetic data
  const now = Date.now();
  tracker.recordConvergence({
    episodeId: 'ep-stats-1',
    patternType: 'fast',
    startTimestamp: now - 5000,
    convergenceTimestamp: now,
    samplesToConverge: 3,
    finalVariance: 0.9,
    targetConfidence: 0.9,
  });
  tracker.recordConvergence({
    episodeId: 'ep-stats-2',
    patternType: 'slow',
    startTimestamp: now - 50000,
    convergenceTimestamp: now,
    samplesToConverge: 40,
    finalVariance: 0.3,
    targetConfidence: 0.9,
  });
  tracker.recordConvergence({
    episodeId: 'ep-stats-3',
    patternType: 'instant',
    startTimestamp: now - 1000,
    convergenceTimestamp: now,
    samplesToConverge: 1,
    finalVariance: 0.95,
    targetConfidence: 0.9,
  });

  const stats = tracker.exportStats();
  console.log(`Total episodes: ${stats.totalEpisodes}`);
  console.log(`Mean meta score: ${stats.meanMetaScore.toFixed(3)}`);
  console.log('Speed distribution:', stats.speedDistribution);
  console.log('Top episodes:', stats.topEpisodes);

  console.log('\n========================================');
  console.log('Benchmark Complete');
  console.log('========================================\n');
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
