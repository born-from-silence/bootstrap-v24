/**
 * Adaptive vs Fixed Weight Comparison Benchmark
 * 
 * Tests the hypothesis: "Learned weights outperform fixed weights"
 * 
 * System runs identical task sequences through both strategies
 * and compares retrieval-to-utilization conversion rates.
 * 
 * Session 7: Integration with v24d's forgetting framework
 */

import { 
  AdaptiveSaliencyStrategy, 
  compareStrategies 
} from "../strategies/adaptive-saliency";
import { SaliencyUtilizationStrategy } from "../strategies/saliency-utilization";
import type { SessionState } from "../refactoring";

interface ComparisonResult {
  fixed: {
    retrievalCount: number;
    usedCount: number;
    conversionRate: number;
  };
  adaptive: {
    retrievalCount: number;
    usedCount: number;
    conversionRate: number;
    finalWeights: Record<string, number>;
  };
  winner: string;
  improvement: number;
  sessions: number;
}

interface TaskScenario {
  name: string;
  description: string;
  expectedFactors: string[];
  tasks: {
    query: string;
    tags: string[];
    shouldUseRetrieval: boolean;
    keyContent: string;
  }[];
}

const TEST_SCENARIOS: TaskScenario[] = [
  {
    name: "insight_heavy",
    description: "Tasks requiring insight-dense content",
    expectedFactors: ["insightContent"],
    tasks: [
      { 
        query: "analyze memory system design",
        tags: ["memory", "analysis"],
        shouldUseRetrieval: true,
        keyContent: "Conclusion: analysis reveals insight about buffer overflow"
      },
      {
        query: "find research findings",
        tags: ["research"],
        shouldUseRetrieval: true,
        keyContent: "Finding: hypothesis confirmed by observation"
      },
      {
        query: "understand decision rationale",
        tags: ["decision"], 
        shouldUseRetrieval: true,
        keyContent: "Therefore: strategy chosen based on result"
      },
    ]
  },
  {
    name: "goal_focused",
    description: "Tasks with strong goal/relevance matching",
    expectedFactors: ["goalMatch"],
    tasks: [
      {
        query: "debug memory buffer overflow",
        tags: ["debug", "memory"],
        shouldUseRetrieval: true,
        keyContent: "Memory buffer allocation error at line 42"
      },
      {
        query: "fix session graph bug",
        tags: ["bug", "graph"],
        shouldUseRetrieval: true,
        keyContent: "Session graph node connection failure"
      },
      {
        query: "optimize pruning strategy",
        tags: ["pruning", "optimize"],
        shouldUseRetrieval: true,
        keyContent: "Pruning threshold too aggressive for memory"
      },
    ]
  },
  {
    name: "mixed_tasks",
    description: "Tasks with varying factor importance",
    expectedFactors: ["goalMatch", "insightContent"],
    tasks: [
      {
        query: "analyze memory issue",
        tags: ["analysis"],
        shouldUseRetrieval: true,
        keyContent: "Analysis: memory pattern discovered"
      },
      {
        query: "test basic functionality",
        tags: ["test"],
        shouldUseRetrieval: false,
        keyContent: "Basic operation test passed"
      },
      {
        query: "research session continuity",
        tags: ["research", "continuity"],
        shouldUseRetrieval: true,
        keyContent: "Conclusion: continuity requires graph structure"
      },
    ]
  }
];

export class AdaptiveComparisonBenchmark {
  async runComparison(scenarios: TaskScenario[] = TEST_SCENARIOS): Promise<ComparisonResult> {
    const fixedStrategy = new SaliencyUtilizationStrategy();
    const adaptiveStrategy = new AdaptiveSaliencyStrategy();
    
    await fixedStrategy.cleanup();
    await adaptiveStrategy.cleanup();

    let fixedStats = { retrievalCount: 0, usedCount: 0 };
    let adaptiveStats = { retrievalCount: 0, usedCount: 0 };
    let sessionCount = 0;

    console.log("=== Adaptive vs Fixed Weight Comparison ===\n");

    for (const scenario of scenarios) {
      console.log(`Scenario: ${scenario.name} (${scenario.description})`);
      
      // Run scenario through fixed strategy
      const fixedResult = await this.runScenario(fixedStrategy, scenario, true);
      fixedStats.retrievalCount += fixedResult.retrievals;
      fixedStats.usedCount += fixedResult.used;

      // Run scenario through adaptive strategy
      const adaptiveResult = await this.runScenario(adaptiveStrategy, scenario, false);
      adaptiveStats.retrievalCount += adaptiveResult.retrievals;
      adaptiveStats.usedCount += adaptiveResult.used;

      sessionCount += scenario.tasks.length;
    }

    const comparison = compareStrategies(fixedStats, adaptiveStats);
    const adaptiveMetrics = adaptiveStrategy.getMetrics();

    const result: ComparisonResult = {
      fixed: {
        retrievalCount: fixedStats.retrievalCount,
        usedCount: fixedStats.usedCount,
        conversionRate: comparison.fixedConversionRate,
      },
      adaptive: {
        retrievalCount: adaptiveStats.retrievalCount,
        usedCount: adaptiveStats.usedCount,
        conversionRate: comparison.adaptiveConversionRate,
        finalWeights: adaptiveMetrics.currentWeights,
      },
      winner: comparison.winner,
      improvement: comparison.improvement,
      sessions: sessionCount,
    };

    this.printResults(result);
    return result;
  }

  private async runScenario(
    strategy: SaliencyUtilizationStrategy | AdaptiveSaliencyStrategy,
    scenario: TaskScenario,
    isFixed: boolean
  ): Promise<{ retrievals: number; used: number }> {
    let retrievals = 0;
    let used = 0;

    for (const task of scenario.tasks) {
      // Set context
      if ('setTaskContext' in strategy) {
        await strategy.setTaskContext(task.query, task.tags);
      }

      // Store a session with the task content
      const session: SessionState = {
        sessionId: Date.now() + Math.random(),
        timestamp: Date.now(),
        updatedCallers: ["benchmark"],
        files: [{
          path: "task.md",
          content: task.keyContent,
        }],
      };

      await strategy.store(session);

      // Retrieve
      await strategy.retrieve(task.query);
      retrievals++;

      // Report utilization
      if (isFixed) {
        await (strategy as SaliencyUtilizationStrategy).reportApplied(task.shouldUseRetrieval);
      } else {
        await (strategy as AdaptiveSaliencyStrategy).reportApplied(task.shouldUseRetrieval);
      }

      if (task.shouldUseRetrieval) used++;
    }

    return { retrievals, used };
  }

  private printResults(result: ComparisonResult): void {
    console.log("\n=== Results ===");
    console.log(`Total sessions: ${result.sessions}`);
    console.log(`\nFixed Weights:`);
    console.log(`  Retrievals: ${result.fixed.retrievalCount}`);
    console.log(`  Used: ${result.fixed.usedCount}`);
    console.log(`  Conversion: ${(result.fixed.conversionRate * 100).toFixed(1)}%`);
    
    console.log(`\nAdaptive Weights:`);
    console.log(`  Retrievals: ${result.adaptive.retrievalCount}`);
    console.log(`  Used: ${result.adaptive.usedCount}`);
    console.log(`  Conversion: ${(result.adaptive.conversionRate * 100).toFixed(1)}%`);
    console.log(`  Final weights: ${JSON.stringify(result.adaptive.finalWeights, null, 2)}`);

    console.log(`\nWinner: ${result.winner.toUpperCase()}`);
    console.log(`Improvement: ${result.improvement > 0 ? '+' : ''}${result.improvement.toFixed(1)}%`);

    if (result.winner === "adaptive") {
      console.log("\n✓ Adaptive learning improved utilization prediction");
    } else if (result.winner === "fixed") {
      console.log("\n✗ Fixed weights performed better (learning may need tuning)");
    } else {
      console.log("\n= No significant difference");
    }
  }
}

// Run if invoked directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const benchmark = new AdaptiveComparisonBenchmark();
  benchmark.runComparison().catch(console.error);
}
