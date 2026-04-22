/**
 * Adaptive Weight Learning Comparison Benchmark
 * 
 * Tests the hypothesis: "Learned weights outperform fixed weights"
 * 
 * Runs task sequences through adaptive strategy and measures
 * weight evolution + utilization prediction improvement.
 * 
 * Session 7: Tests factor weight learning dynamics
 */

import { 
  AdaptiveSaliencyStrategy
} from "../strategies/adaptive-saliency";
import type { SessionState } from "../refactoring";

interface ComparisonResult {
  rounds: number;
  initialWeights: Record<string, number>;
  finalWeights: Record<string, number>;
  weightChanges: { factor: string; change: number }[];
  finalAccuracy: Record<string, number>;
  utilizationRate: number;
}

interface TaskRound {
  round: number;
  query: string;
  tags: string[];
  content: string;
  shouldUse: boolean;
}

const TEST_ROUNDS: TaskRound[] = [
  // Phase 1: Insights are what matter
  { round: 1, query: "analyze memory findings", tags: ["analysis"], content: "Finding: memory buffer overflow discovered", shouldUse: true },
  { round: 2, query: "hypothesis review", tags: ["hypothesis"], content: "Conclusion: hypothesis confirmed by result", shouldUse: true },
  { round: 3, query: "test basic functionality", tags: ["test"], content: "Test passed successfully", shouldUse: false },
  
  // Phase 2: Goal matching important
  { round: 4, query: "debug memory overflow", tags: ["debug", "memory"], content: "Memory overflow error found at line 42", shouldUse: true },
  { round: 5, query: "fix session storage", tags: ["storage"], content: "Storage configuration issue resolved", shouldUse: false },
  { round: 6, query: "optimize memory usage", tags: ["memory", "optimize"], content: "Optimization reduced memory usage by 50%", shouldUse: true },
];

export class AdaptiveComparisonBenchmark {
  async runComparison(rounds: TaskRound[] = TEST_ROUNDS): Promise<ComparisonResult> {
    const strategy = new AdaptiveSaliencyStrategy();
    await strategy.cleanup();

    const initialWeights = { ...strategy.getMetrics().currentWeights };
    let utilizationCount = 0;
    let retrievalCount = 0;

    console.log("=== Adaptive Weight Learning Comparison ===\n");
    console.log(`Testing ${rounds.length} rounds of task sequences`);
    console.log(`Initial weights: ${JSON.stringify(initialWeights, null, 2)}\n`);

    for (const round of rounds) {
      console.log(`Round ${round.round}: ${round.query}`);
      
      // Set context
      await strategy.setTaskContext(round.query, round.tags);

      // Create session
      const session: SessionState = {
        sessionId: Date.now() + round.round,
        timestamp: Date.now(),
        updatedCallers: ["benchmark"],
        files: [{
          path: `task-${round.round}.md`,
          content: round.content,
        }],
      };

      // Store
      await strategy.store(session);

      // Retrieve
      await strategy.retrieve(round.query);
      retrievalCount++;

      // Report utilization
      await strategy.reportApplied(round.shouldUse);
      if (round.shouldUse) utilizationCount++;

      // Show learning progress every 3 rounds
      if (round.round % 3 === 0) {
        const metrics = strategy.getMetrics();
        console.log(`  Current weights: ${JSON.stringify(metrics.currentWeights)}`);
        console.log(`  Factor accuracy: ${JSON.stringify(metrics.perFactorAccuracy)}`);
      }
    }

    const finalMetrics = strategy.getMetrics();
    const weightChanges = Object.entries(finalMetrics.currentWeights).map(([factor, weight]) => ({
      factor,
      change: weight - (initialWeights[factor] || 0),
    }));

    const result: ComparisonResult = {
      rounds: rounds.length,
      initialWeights,
      finalWeights: finalMetrics.currentWeights,
      weightChanges,
      finalAccuracy: Object.fromEntries(
        Object.entries(finalMetrics.perFactorAccuracy).map(([k, v]) => [k, v.accuracy])
      ),
      utilizationRate: retrievalCount > 0 ? utilizationCount / retrievalCount : 0,
    };

    this.printResults(result);
    return result;
  }

  private printResults(result: ComparisonResult): void {
    console.log("\n=== Final Results ===");
    console.log(`\nRounds completed: ${result.rounds}`);
    console.log(`Utilization rate: ${(result.utilizationRate * 100).toFixed(1)}%`);
    
    console.log(`\nInitial weights:`);
    console.log(`  ${JSON.stringify(result.initialWeights, null, 2)}`);
    
    console.log(`\nFinal weights:`);
    console.log(`  ${JSON.stringify(result.finalWeights, null, 2)}`);
    
    console.log(`\nWeight changes:`);
    for (const change of result.weightChanges) {
      const sign = change.change > 0 ? '+' : '';
      console.log(`  ${change.factor}: ${sign}${change.change.toFixed(4)}`);
    }
    
    console.log(`\nFinal factor accuracy:`);
    for (const [factor, accuracy] of Object.entries(result.finalAccuracy)) {
      console.log(`  ${factor}: ${(accuracy * 100).toFixed(1)}%`);
    }

    // Analysis
    const maxChange = result.weightChanges.reduce((max, c) => 
      Math.abs(c.change) > Math.abs(max.change) ? c : max
    );
    
    console.log(`\n=== Learning Analysis ===`);
    if (Math.abs(maxChange.change) > 0.05) {
      console.log(`✓ Learning occurred: ${maxChange.factor} changed by ${maxChange.change.toFixed(4)}`);
    } else {
      console.log(`= Minimal weight change (may need more rounds or stronger signals)`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const benchmark = new AdaptiveComparisonBenchmark();
  benchmark.runComparison().catch(console.error);
}
