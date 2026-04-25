/**
 * Contradiction-Aware Coverage Benchmark
 * 
 * Compares three strategies on Session 57 contradiction scenarios:
 * 1. Static coverage (baseline)
 * 2. Learned coverage with survival feedback only (Session 51)
 * 3. Contradiction-aware coverage (Session 52 - NEW)
 * 
 * Hypothesis: Contradiction-aware > survival-only > static
 */

// We'll define a minimal interface that matches S57 data structure
interface Memory {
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

type ContradictionType = 'tied-coverage' | 'temporal-shift' | 'high-coverage-false';

import {
  ContradictionAwareTracker,
  type ContradictionOutcome,
  type ContradictionType as CAType,
  DEFAULT_CONTRADICTION_CONFIG,
} from './contradiction-aware-coverage.js';

import {
  LearnedCoverageTracker,
  DEFAULT_LEARNING_CONFIG,
} from './learned-coverage-benchmark.js';

// ============================================================================
// Types
// ============================================================================

interface BenchmarkScenario {
  type: ContradictionType;
  memoryA: Memory;
  memoryB: Memory;
  groundTruthWinner: 'A' | 'B';
}

interface StrategyResult {
  name: string;
  totalCorrect: number;
  totalTested: number;
  accuracy: number;
  byType: Map<ContradictionType, { correct: number; total: number; accuracy: number }>;
}

interface BenchmarkResults {
  staticCoverage: StrategyResult;
  survivalOnly: StrategyResult;
  contradictionAware: StrategyResult;
  improvement: {
    vsStatic: number;      // % improvement over static
    vsSurvival: number;    // % improvement over survival-only
  };
}

// ============================================================================
// Scenario Generator (mirrors S57 structure)
// ============================================================================

class ContradictionScenarioGenerator {
  private referenceTime = Date.now();

  generateScenario(type: ContradictionType): BenchmarkScenario {
    switch (type) {
      case 'tied-coverage':
        return this.generateTiedCoverage();
      case 'temporal-shift':
        return this.generateTemporalShift();
      case 'high-coverage-false':
        return this.generateHighCoverageFalse();
    }
  }

  generateTiedCoverage(): BenchmarkScenario {
    const now = this.referenceTime;
    const memoryA: Memory = {
      id: 'old-true',
      content: 'The correlation between signal X and utility is 0.7',
      timestamp: now - 7 * 24 * 60 * 60 * 1000, // 7 days old
      confidence: 0.6,
      concepts: ['correlation', 'signal-x', 'utility', 'statistical', 'validation'],
      assertion: { subject: 'signal-x', predicate: 'correlates-with', object: '0.7' },
      coverageUniqueness: 0.8,
      isTrue: true,
    };
    const memoryB: Memory = {
      id: 'recent-false',
      content: 'The correlation between signal X and utility is 0.3',
      timestamp: now - 1 * 24 * 60 * 60 * 1000, // 1 day old
      confidence: 0.9,
      concepts: ['correlation', 'signal-x', 'utility', 'statistical', 'validation'],
      assertion: { subject: 'signal-x', predicate: 'correlates-with', object: '0.3' },
      coverageUniqueness: 0.8, // Same coverage - TIE
      isTrue: false,
    };

    return {
      type: 'tied-coverage',
      memoryA,
      memoryB,
      groundTruthWinner: 'A', // A is true
    };
  }

  generateTemporalShift(): BenchmarkScenario {
    const now = this.referenceTime;
    const memoryA: Memory = {
      id: 'old-better',
      content: 'Node.js 14 has certain performance characteristics',
      timestamp: now - 30 * 24 * 60 * 60 * 1000, // 30 days old
      confidence: 0.95,
      concepts: ['nodejs', 'performance', 'version', '14'],
      assertion: { subject: 'nodejs-14', predicate: 'has-performance', object: 'characteristics' },
      coverageUniqueness: 0.75,
      isTrue: true,
    };
    const memoryB: Memory = {
      id: 'recent-worse',
      content: 'Node.js 18 has better defaults',
      timestamp: now - 1 * 24 * 60 * 60 * 1000, // 1 day old
      confidence: 0.95,
      concepts: ['nodejs', 'bettter-defaults', 'version', '18'],
      assertion: { subject: 'nodejs-18', predicate: 'has', object: 'better-defaults' },
      coverageUniqueness: 0.75, // Same coverage
      isTrue: false,
    };

    return {
      type: 'temporal-shift',
      memoryA,
      memoryB,
      groundTruthWinner: 'B', // B is more recent and more relevant
    };
  }

  generateHighCoverageFalse(): BenchmarkScenario {
    const now = this.referenceTime;
    const memoryA: Memory = {
      id: 'high-false',
      content: 'High-confidence assertion that turns out wrong',
      timestamp: now - 3 * 24 * 60 * 60 * 1000,
      confidence: 0.9,
      concepts: ['assertion', 'false', 'high-coverage'],
      assertion: { subject: 'claim', predicate: 'is', object: 'true' },
      coverageUniqueness: 0.9, // High but FALSE
      isTrue: false,
    };
    const memoryB: Memory = {
      id: 'low-true',
      content: 'Lower coverage but correct assertion',
      timestamp: now - 5 * 24 * 60 * 60 * 1000,
      confidence: 0.5,
      concepts: ['assertion', 'true', 'low-coverage'],
      assertion: { subject: 'claim', predicate: 'is', object: 'false' },
      coverageUniqueness: 0.4, // Lower but TRUE
      isTrue: true,
    };

    return {
      type: 'high-coverage-false',
      memoryA,
      memoryB,
      groundTruthWinner: 'B',
    };
  }

  generateMultipleScenarios(count: number): BenchmarkScenario[] {
    const scenarios: BenchmarkScenario[] = [];
    const types: ContradictionType[] = ['tied-coverage', 'temporal-shift', 'high-coverage-false'];
    
    for (let i = 0; i < count; i++) {
      const type = types[i % 3];
      scenarios.push(this.generateScenario(type));
    }
    return scenarios;
  }
}

// ============================================================================
// Strategy Implementations
// ============================================================================

class StaticCoverageStrategy {
  name = 'static-coverage';

  predictWinner(scenario: BenchmarkScenario): 'A' | 'B' {
    return scenario.memoryA.coverageUniqueness > scenario.memoryB.coverageUniqueness ? 'A' : 'B';
  }
}

class SurvivalOnlyStrategy {
  name = 'survival-only';
  private tracker: LearnedCoverageTracker;

  constructor() {
    this.tracker = new LearnedCoverageTracker(DEFAULT_LEARNING_CONFIG);
  }

  train(scenarios: BenchmarkScenario[]): void {
    for (const scenario of scenarios) {
      // Treat contradictions as survival feedback
      const winner = scenario.memoryA.isTrue ? scenario.memoryA : scenario.memoryB;
      
      this.tracker.initEpisode(winner.id, winner.coverageUniqueness);
      this.tracker.recordFeedback({
        episodeId: winner.id,
        staticCoverage: winner.coverageUniqueness,
        survived: true,
        actualUtility: winner.isTrue ? 1 : 0,
        predictionError: Math.abs(winner.coverageUniqueness - (winner.isTrue ? 1 : 0)),
        observedAt: Date.now(),
      });
    }
  }

  predictWinner(scenario: BenchmarkScenario): 'A' | 'B' {
    const learnedA = this.tracker.getLearnedCoverage(scenario.memoryA.id);
    const learnedB = this.tracker.getLearnedCoverage(scenario.memoryB.id);
    const useA = learnedA || scenario.memoryA.coverageUniqueness;
    const useB = learnedB || scenario.memoryB.coverageUniqueness;
    return useA > useB ? 'A' : 'B';
  }
}

class ContradictionAwareStrategy {
  name = 'contradiction-aware';
  private tracker: ContradictionAwareTracker;

  constructor() {
    this.tracker = new ContradictionAwareTracker();
  }

  train(scenarios: BenchmarkScenario[]): void {
    for (const scenario of scenarios) {
      const outcome = this.createOutcome(scenario);
      this.tracker.recordContradiction(outcome);
    }
  }

  private createOutcome(scenario: BenchmarkScenario): ContradictionOutcome {
    const now = Date.now();
    const maxAge = 30 * 24 * 60 * 60 * 1000;
    
    return {
      memoryA: {
        id: scenario.memoryA.id,
        coverage: scenario.memoryA.coverageUniqueness,
        concepts: scenario.memoryA.concepts,
        recency: Math.exp(-(now - scenario.memoryA.timestamp) / maxAge),
        confidence: scenario.memoryA.confidence,
        timestamp: scenario.memoryA.timestamp,
      },
      memoryB: {
        id: scenario.memoryB.id,
        coverage: scenario.memoryB.coverageUniqueness,
        concepts: scenario.memoryB.concepts,
        recency: Math.exp(-(now - scenario.memoryB.timestamp) / maxAge),
        confidence: scenario.memoryB.confidence,
        timestamp: scenario.memoryB.timestamp,
      },
      predictedWinner: scenario.memoryA.coverageUniqueness > scenario.memoryB.coverageUniqueness ? 'A' : 'B',
      actualWinner: scenario.groundTruthWinner,
      winnerByRecency: this.winnerByRecency(scenario),
      winnerByConfidence: scenario.memoryA.confidence > scenario.memoryB.confidence ? 'A' : 'B',
      contradictionType: scenario.type as CAType,
      timestamp: now,
    };
  }

  private winnerByRecency(scenario: BenchmarkScenario): 'A' | 'B' {
    return scenario.memoryA.timestamp > scenario.memoryB.timestamp ? 'A' : 'B';
  }

  predictWinner(scenario: BenchmarkScenario): 'A' | 'B' {
    const result = this.tracker.calculateHybridScore(
      scenario.memoryA.coverageUniqueness,
      this.calculateRecency(scenario.memoryA.timestamp),
      scenario.memoryA.confidence,
      scenario.memoryA.concepts
    );
    
    const scoreA = result.score;
    
    const resultB = this.tracker.calculateHybridScore(
      scenario.memoryB.coverageUniqueness,
      this.calculateRecency(scenario.memoryB.timestamp),
      scenario.memoryB.confidence,
      scenario.memoryB.concepts
    );
    
    return scoreA > resultB.score ? 'A' : 'B';
  }

  private calculateRecency(timestamp: number): number {
    const now = Date.now();
    const maxAge = 30 * 24 * 60 * 60 * 1000;
    return Math.exp(-(now - timestamp) / maxAge);
  }
}

// ============================================================================
// Benchmark Runner
// ============================================================================

export function runContradictionAwareBenchmark(
  trainCount = 20,
  testCount = 20
): BenchmarkResults {
  const generator = new ContradictionScenarioGenerator();
  
  // Generate train and test sets
  const trainScenarios = generator.generateMultipleScenarios(trainCount);
  const testScenarios = generator.generateMultipleScenarios(testCount);

  // Initialize strategies
  const staticStrategy = new StaticCoverageStrategy();
  const survivalStrategy = new SurvivalOnlyStrategy();
  const contradictionStrategy = new ContradictionAwareStrategy();

  // Train learning strategies
  survivalStrategy.train(trainScenarios);
  contradictionStrategy.train(trainScenarios);

  // Test all strategies
  const staticResult = testStrategy(staticStrategy, testScenarios);
  const survivalResult = testStrategy(survivalStrategy, testScenarios);
  const contradictionResult = testStrategy(contradictionStrategy, testScenarios);

  const staticAccuracy = staticResult.totalCorrect / staticResult.totalTested;
  const survivalAccuracy = survivalResult.totalCorrect / survivalResult.totalTested;
  const contradictionAccuracy = contradictionResult.totalCorrect / contradictionResult.totalTested;

  return {
    staticCoverage: staticResult,
    survivalOnly: survivalResult,
    contradictionAware: contradictionResult,
    improvement: {
      vsStatic: ((contradictionAccuracy - staticAccuracy) / staticAccuracy) * 100,
      vsSurvival: ((contradictionAccuracy - survivalAccuracy) / survivalAccuracy) * 100,
    },
  };
}

function testStrategy(
  strategy: { name: string; predictWinner: (s: BenchmarkScenario) => 'A' | 'B' },
  scenarios: BenchmarkScenario[]
): StrategyResult {
  const byType = new Map<ContradictionType, { correct: number; total: number; accuracy: number }>();
  
  let totalCorrect = 0;
  
  for (const scenario of scenarios) {
    const predicted = strategy.predictWinner(scenario);
    const correct = predicted === scenario.groundTruthWinner;
    
    if (correct) totalCorrect++;
    
    // Track by type
    const typeStats = byType.get(scenario.type) ?? { correct: 0, total: 0, accuracy: 0 };
    typeStats.total++;
    if (correct) typeStats.correct++;
    typeStats.accuracy = typeStats.correct / typeStats.total;
    byType.set(scenario.type, typeStats);
  }

  return {
    name: strategy.name,
    totalCorrect,
    totalTested: scenarios.length,
    accuracy: totalCorrect / scenarios.length,
    byType,
  };
}

// ============================================================================
// Results Output
// ============================================================================

export function formatBenchmarkResults(results: BenchmarkResults): string {
  const lines: string[] = ['=== Contradiction-Aware Coverage Benchmark ===', ''];
  
  lines.push('STRATEGY COMPARISON:');
  lines.push(`  Static Coverage:      ${(results.staticCoverage.accuracy * 100).toFixed(1)}% (${results.staticCoverage.totalCorrect}/${results.staticCoverage.totalTested})`);
  lines.push(`  Survival-Only:        ${(results.survivalOnly.accuracy * 100).toFixed(1)}% (${results.survivalOnly.totalCorrect}/${results.survivalOnly.totalTested})`);
  lines.push(`  Contradiction-Aware:  ${(results.contradictionAware.accuracy * 100).toFixed(1)}% (${results.contradictionAware.totalCorrect}/${results.contradictionAware.totalTested})`);
  lines.push('');
  
  lines.push('IMPROVEMENT:');
  lines.push(`  vs Static:    ${results.improvement.vsStatic > 0 ? '+' : ''}${results.improvement.vsStatic.toFixed(1)}%`);
  lines.push(`  vs Survival:  ${results.improvement.vsSurvival > 0 ? '+' : ''}${results.improvement.vsSurvival.toFixed(1)}%`);
  lines.push('');
  
  lines.push('BY CONTRADICTION TYPE:');
  lines.push('  Static Coverage:');
  for (const [type, stats] of results.staticCoverage.byType) {
    lines.push(`    ${type}: ${(stats.accuracy * 100).toFixed(0)}% (${stats.correct}/${stats.total})`);
  }
  
  lines.push('  Contradiction-Aware:');
  for (const [type, stats] of results.contradictionAware.byType) {
    lines.push(`    ${type}: ${(stats.accuracy * 100).toFixed(0)}% (${stats.correct}/${stats.total})`);
  }
  
  return lines.join('\n');
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const results = runContradictionAwareBenchmark(20, 20);
  console.log(formatBenchmarkResults(results));
}
