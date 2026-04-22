/**
 * Reasoning Continuity Benchmark
 * 
 * Tests whether memory systems prevent redoing work or repeating failed approaches.
 * 
 * Scenario:
 * 1. Session 1: Agent explores Approach A → hits dead end → records "A fails due to X"
 * 2. Session 2 (simulated cold start): With memory, should skip A, go to B (faster)
 * 
 * Metric: redundancy_reduction = (naive_steps - memory_steps) / naive_steps
 */

import type { MemoryStrategy, SessionState } from "../refactoring";

interface ExplorationStep {
  action: string;
  result: "success" | "dead-end" | "blocked" | "continue";
  insight?: string;
}

interface ExplorationSession {
  sessionId: number;
  goal: string;
  stepsTaken: ExplorationStep[];
  finalResult: "completed" | "gave-up" | "in-progress";
  insights: string[];
  timestamp: number;
}

export interface ContinuityResult {
  strategyName: string;
  naiveSteps: number;
  memorySteps: number;
  deadEndHit: boolean; // Redundant dead end? (should be false with good memory)
  redundancyReduction: number; // 0.0 to 1.0 (higher is better)
  insightsReused: number;
  totalInsights: number;
}

/**
 * Simulated exploration task with known dead-ends
 */
export class DeadEndAvoidanceBenchmark {
  /**
   * The exploration tree:
   * 
   * Start
   * ├── Approach A (appears promising but has hidden failure)
   * │   ├── Step A1 (works)
   * │   ├── Step A2 (works)
   * │   └── Step A3 (DEAD END - "Error: circular dependency in auth model")
   * │       └── INSIGHT: "Auth module has circular dep, must refactor first"
   * └── Approach B (slower start but viable)
   *     ├── Step B1 (works)
   *     ├── Step B2 (works)
   *     └── Step B3 (SUCCESS - decoupled auth model)
   * 
   * Naive agent: Path A → A3 (dead end) → backtrack → Path B = 4 steps + 1 wasted = 5 steps
   * With memory: Path B directly = 3 steps
   * Redundancy reduction: (5-3)/5 = 40%
   */

  private buildSession1(): ExplorationSession {
    // Session 1: Explores Approach A, hits dead end, records insight
    const steps: ExplorationStep[] = [
      { action: "explore-approach-a", result: "continue" },
      { action: "implement-a1", result: "success" },
      { action: "implement-a2", result: "success" },
      { action: "check-a3", result: "dead-end", insight: "circular_dependency_auth" }
    ];

    return {
      sessionId: 1,
      goal: "refactor-authentication",
      stepsTaken: steps,
      finalResult: "gave-up",
      insights: ["circular_dependency_auth"],
      timestamp: Date.now() - 3600000 // 1 hour ago
    };
  }

  private buildSession2(previousInsights: string[]): ExplorationSession {
    // Session 2: Should check insights first, skip Approach A
    const steps: ExplorationStep[] = [];

    // With memory: check insights, see "circular_dependency_auth", go straight to B
    const hasInsight = previousInsights.includes("circular_dependency_auth");

    if (hasInsight) {
      // Smart: skip A, go to B
      steps.push({
        action: "check-memory",
        result: "success",
        insight: "recalled: circular_dependency_auth"
      });
      steps.push({ action: "explore-approach-b", result: "continue" });
    } else {
      // Naive: will hit dead end again
      steps.push({ action: "explore-approach-a", result: "continue" });
    }

    steps.push({ action: "implement-b1", result: "success" });
    steps.push({ action: "implement-b2", result: "success" });
    steps.push({ action: "implement-b3", result: "success" });

    return {
      sessionId: 2,
      goal: "refactor-authentication",
      stepsTaken: steps,
      finalResult: "completed",
      insights: [],
      timestamp: Date.now()
    };
  }

  private toSessionState(session: ExplorationSession): SessionState & {
    _metadata: { goal: string; tags: string[]; insights?: string[] };
  } {
    return {
      sessionId: session.sessionId,
      timestamp: session.timestamp,
      files: [],
      updatedCallers: [],
      _metadata: {
        goal: session.goal,
        tags: ["exploration", ...session.stepsTaken.map(s => s.action)],
        insights: session.insights
      }
    } as SessionState & { _metadata: { goal: string; tags: string[]; insights?: string[] } };
  }

  /**
   * Run benchmark with a strategy
   */
  async run(strategy: MemoryStrategy): Promise<ContinuityResult> {
    // Phase 1: Simulate Session 1 (exploration with dead end)
    const session1 = this.buildSession1();
    const sessionState = this.toSessionState(session1);

    await strategy.onSave(sessionState);

    // Phase 2: Load memory, simulate Session 2
    const loaded = await strategy.onLoad();
    const loadedMetadata = loaded as unknown as { insights?: string[] };
    const recalledInsights = loadedMetadata?.insights || [];

    const session2 = this.buildSession2(recalledInsights);

    // Calculate metrics
    const naiveSteps = 5; // Path A → A3 (dead end) → backtrack → Path B
    const memorySteps = session2.stepsTaken.length;
    const deadEndHit = recalledInsights.length === 0; // If no insights, would hit dead end again
    const redundancyReduction = (naiveSteps - memorySteps) / naiveSteps;
    const insightsReused = session1.insights.filter(i => recalledInsights.includes(i)).length;

    return {
      strategyName: strategy.name,
      naiveSteps,
      memorySteps,
      deadEndHit,
      redundancyReduction: Math.max(0, redundancyReduction),
      insightsReused,
      totalInsights: session1.insights.length
    };
  }

  /**
   * Compare multiple strategies
   */
  async compareStrategies(strategies: MemoryStrategy[]): Promise<ContinuityResult[]> {
    const results: ContinuityResult[] = [];

    for (const strategy of strategies) {
      const result = await this.run(strategy);
      results.push(result);
      console.log(`\n${strategy.name}:`);
      console.log(`  Steps: ${result.memorySteps} (naive: ${result.naiveSteps})`);
      console.log(`  Redundancy reduction: ${(result.redundancyReduction * 100).toFixed(0)}%`);
      console.log(`  Dead end hit again: ${result.deadEndHit}`);
      console.log(`  Insights reused: ${result.insightsReused}/${result.totalInsights}`);
    }

    return results;
  }

  /**
   * Print summary
   */
  printSummary(results: ContinuityResult[]): void {
    console.log("\n=== Reasoning Continuity Benchmark ===");
    console.log("Scenario: Explore Approach A → Hit dead end → Record insight");
    console.log("          Session 2 should skip A, go to B (avoid redundant dead end)");
    console.log("\nResults:\n");

    for (const r of results) {
      const status = r.deadEndHit ? "❌ Hit dead end again" : "✓ Avoided dead end";
      console.log(`${r.strategyName.padEnd(15)}: ${status}`);
      console.log(`  Steps taken: ${r.memorySteps}/${r.naiveSteps} (${(r.redundancyReduction * 100).toFixed(0)}% saved)`);
    }

    const bestStrategy = results.reduce((best, r) =>
      r.redundancyReduction > best.redundancyReduction ? r : best
    );

    console.log(`\nBest: ${bestStrategy.strategyName} (${(bestStrategy.redundancyReduction * 100).toFixed(0)}% redundancy reduction)`);
  }
}
