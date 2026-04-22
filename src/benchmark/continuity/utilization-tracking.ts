/**
 * Utilization Tracking Benchmark
 * 
 * Compares utilization rates between strategies:
 * - Static Saliency: retrieves based on score, no tracking
 * - Utilization-Aware: tracks which retrievals are actually used
 * 
 * Hypothesis: Tracking reveals that not all highly-scored sessions are utilized,
 * enabling adaptive weight learning in Session 6.
 */

import { SaliencyStrategy } from "../strategies/saliency";
import { SaliencyUtilizationStrategy } from "../strategies/saliency-utilization";
import type { MemoryStrategy, SessionState } from "../refactoring";

export interface UtilizationTestResult {
  strategyName: string;
  totalRetrievals: number;
  reportedAsUsed: number;
  utilizationRate: number;
  avgRelevanceScore: number;
}

export interface TestScenario {
  sessionId: number;
  goal: string;
  tags: string[];
  insights: string[];
  subsequentTask: string;
  wouldUseMemory: boolean; // Simulated: would this retrieval be useful?
}

const TEST_SCENARIOS: TestScenario[] = [
  {
    sessionId: 1,
    goal: "refactor-authentication",
    tags: ["auth", "refactor"],
    insights: ["circular-dependency-auth"],
    subsequentTask: "fix authentication login bug",
    wouldUseMemory: true // Relevant insight
  },
  {
    sessionId: 2,
    goal: "add-logging",
    tags: ["logging", "observability"],
    insights: [],
    subsequentTask: "fix authentication login bug",
    wouldUseMemory: false // Wrong task
  },
  {
    sessionId: 3,
    goal: "refactor-authentication",
    tags: ["auth"],
    insights: ["circular-dependency-auth", "dead-end-auth"],
    subsequentTask: "explore auth options",
    wouldUseMemory: true // Multiple insights
  },
  {
    sessionId: 4,
    goal: "update-dependencies",
    tags: ["deps", "maintenance"],
    insights: ["version-conflict"],
    subsequentTask: "fix authentication login bug",
    wouldUseMemory: false // Off-topic
  },
  {
    sessionId: 5,
    goal: "refactor-authentication",
    tags: ["auth", "security"],
    insights: [],
    subsequentTask: "refactor authentication",
    wouldUseMemory: true // Same goal, no insight but relevant
  }
];

export class UtilizationTrackingBenchmark {
  private scenarios: TestScenario[];

  constructor(scenarios: TestScenario[] = TEST_SCENARIOS) {
    this.scenarios = scenarios;
  }

  /**
   * Test static SaliencyStrategy (no utilization tracking)
   * We measure what it retrieves, even though it can't track utilization
   */
  async runStaticTest(): Promise<UtilizationTestResult> {
    const strategy = new SaliencyStrategy();
    let totalRelevance = 0;
    let retrievalCount = 0;

    // Save all scenarios
    for (const scenario of this.scenarios) {
      const state: SessionState & { _metadata: { goal: string; tags: string[]; insights: string[] } } = {
        sessionId: scenario.sessionId,
        timestamp: Date.now() - (this.scenarios.length - scenario.sessionId) * 1000,
        files: [],
        updatedCallers: [],
        _metadata: {
          goal: scenario.goal,
          tags: scenario.tags,
          insights: scenario.insights
        }
      };
      await strategy.onSave(state);
    }

    // Test each scenario's subsequent task
    for (const scenario of this.scenarios) {
      strategy.setCurrentTask(scenario.subsequentTask);
      const details = await strategy.getLastRetrievalDetails();
      await strategy.onLoad();

      if (details) {
        totalRelevance += details.relevanceScore;
        retrievalCount++;
      }
    }

    await strategy.cleanup();

    // Simulated utilization (based on wouldUseMemory flag)
    const usedCount = this.scenarios.filter(s => s.wouldUseMemory).length;

    return {
      strategyName: "saliency-static",
      totalRetrievals: retrievalCount,
      reportedAsUsed: usedCount,
      utilizationRate: retrievalCount > 0 ? usedCount / this.scenarios.length : 0,
      avgRelevanceScore: retrievalCount > 0 ? totalRelevance / retrievalCount : 0
    };
  }

  /**
   * Test utilization-aware strategy
   * Measures actual vs simulated utilization
   */
  async runUtilizationAwareTest(): Promise<UtilizationTestResult> {
    const strategy = new SaliencyUtilizationStrategy();
    let totalRelevance = 0;

    // Save all scenarios
    for (const scenario of this.scenarios) {
      const state: SessionState & { _metadata: { goal: string; tags: string[]; insights: string[] } } = {
        sessionId: scenario.sessionId,
        timestamp: Date.now() - (this.scenarios.length - scenario.sessionId) * 1000,
        files: [],
        updatedCallers: [],
        _metadata: {
          goal: scenario.goal,
          tags: scenario.tags,
          insights: scenario.insights
        }
      };
      await strategy.onSave(state);
    }

    // Test each scenario
    for (const scenario of this.scenarios) {
      strategy.setCurrentTask(scenario.subsequentTask);
      const details = await strategy.getLastRetrievalDetails();
      await strategy.onLoad();

      if (details) {
        totalRelevance += details.relevanceScore;

        // Simulate reporting utilization based on scenario flag
        const hitLog = strategy.getHitLog();
        const lastEntry = hitLog[hitLog.length - 1];
        if (lastEntry) {
          await strategy.reportUtilization(lastEntry.sessionId, scenario.wouldUseMemory);
        }
      }
    }

    const metrics = strategy.getUtilizationMetrics();
    await strategy.cleanup();

    return {
      strategyName: "saliency-utilization",
      totalRetrievals: metrics.totalRetrievals,
      reportedAsUsed: metrics.totalUsed,
      utilizationRate: metrics.utilizationRate,
      avgRelevanceScore: metrics.totalRetrievals > 0 ? totalRelevance / metrics.totalRetrievals : 0
    };
  }

  /**
   * Run full comparison
   */
  async runComparison(): Promise<{
    staticResult: UtilizationTestResult;
    utilizationResult: UtilizationTestResult;
    conclusion: string;
  }> {
    console.log("=== Utilization Tracking Benchmark ===\n");
    console.log("Testing: Do high-saliency retrievals actually matter?\n");

    const staticResult = await this.runStaticTest();
    const utilizationResult = await this.runUtilizationAwareTest();

    console.log("Static Saliency:");
    console.log(`  Retrievals: ${staticResult.totalRetrievals}`);
    console.log(`  Avg Relevance: ${(staticResult.avgRelevanceScore * 100).toFixed(1)}%`);
    console.log(`  Simulated Utilization: ${(staticResult.utilizationRate * 100).toFixed(1)}%`);

    console.log("\nUtilization-Aware:");
    console.log(`  Retrievals: ${utilizationResult.totalRetrievals}`);
    console.log(`  Avg Relevance: ${(utilizationResult.avgRelevanceScore * 100).toFixed(1)}%`);
    console.log(`  Measured Utilization: ${(utilizationResult.utilizationRate * 100).toFixed(1)}%`);

    // Analyze
    const relevanceUtilizationGap = staticResult.avgRelevanceScore - utilizationResult.utilizationRate;
    
    let conclusion: string;
    if (relevanceUtilizationGap > 0.2) {
      conclusion = "High relevance scores do NOT guarantee utilization - adaptive weights needed";
    } else if (utilizationResult.utilizationRate < 0.5) {
      conclusion = "Low utilization despite relevance - scoring model needs recalibration";
    } else {
      conclusion = "Utilization tracking validates current scoring model";
    }

    console.log(`\nConclusion: ${conclusion}`);

    return {
      staticResult,
      utilizationResult,
      conclusion
    };
  }
}

// Run if executed directly
if (import.meta.main) {
  const benchmark = new UtilizationTrackingBenchmark();
  benchmark.runComparison().then(results => {
    console.log("\n=== Findings ===");
    console.log("Scenarios tested:", TEST_SCENARIOS.length);
    console.log("Relevant tasks:", TEST_SCENARIOS.filter(s => s.wouldUseMemory).length);
    console.log("Irrelevant tasks:", TEST_SCENARIOS.filter(s => !s.wouldUseMemory).length);
    
    if (results.utilizationResult.utilizationRate < results.staticResult.avgRelevanceScore) {
      console.log("\n⚠️  Relevance scores OVERESTIMATE utility");
      console.log("   Adaptive learning could improve targeting");
    }
  });
}
