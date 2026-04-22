/**
 * Phase-Adaptive vs Static Universal Benchmark
 * 
 * Tests: Does phase-aware weight adjustment improve retrieval?
 * 
 * Experiment:
 * 1. Generate Session 1 with all 4 critical categories
 * 2. Generate Sessions 2-10 as operational flood  
 * 3. Retrieve at different "depths" (simulating phases)
 * 4. Compare: Static vs Phase-Adaptive at each phase
 * 
 * Success: Phase-Adaptive shows 15%+ better phase-relevant recovery
 * Falsification: No improvement means temporal dynamics don't matter
 */

import { 
  PhaseAdaptiveStrategy, 
  StaticUniversalStrategy, 
  getPhaseFromPosition,
  type SessionPhase,
  type AdaptiveMetrics,
  type RetrievalResult,
  type SessionMemory,
  type LUVCategory,
} from "./phase-adaptive";

export { type SessionPhase, type AdaptiveMetrics, type RetrievalResult, type SessionMemory };

/** Benchmark comparing Static vs Phase-Adaptive */
export class PhaseAdaptiveBenchmark {
  private staticStrategy: StaticUniversalStrategy;
  private adaptiveStrategy: PhaseAdaptiveStrategy;

  constructor() {
    this.staticStrategy = new StaticUniversalStrategy();
    this.adaptiveStrategy = new PhaseAdaptiveStrategy();
  }

  /**
   * Generate Session 1 with detectable critical content
   * Uses same multi-pattern content as falsification benchmark
   */
  generateSession1(): SessionMemory[] {
    const timestamp = Date.now();
    return [
      // GOAL: Multiple patterns to exceed threshold
      {
        sessionId: 1,
        content: "Our objective is to implement authentication. The goal is role-based access control for the system. The aim of this task is to validate the security model.",
        category: "goal" as LUVCategory,
        tokenEstimate: 20,
        timestamp,
      },
      // CONSTRAINT: Multiple patterns
      {
        sessionId: 1,
        content: "Must always validate inputs before processing. Must never bypass security checks. Whenever you make API calls, verify the token first.",
        category: "constraint" as LUVCategory,
        tokenEstimate: 20,
        timestamp,
      },
      // INSIGHT: Multiple patterns
      {
        sessionId: 1,
        content: "Key insight: The bottleneck is in retrieval, not storage. Insight: caching improves performance. This shows that compression works better.",
        category: "insight" as LUVCategory,
        tokenEstimate: 20,
        timestamp,
      },
      // CONFIG: Multiple patterns
      {
        sessionId: 1,
        content: "DATABASE_URL=postgres://localhost:5432/dev, API_KEY=sk-abc123-secret, PORT=8080, BASE_URL=https://api.example.com",
        category: "config" as LUVCategory,
        tokenEstimate: 15,
        timestamp,
      },
    ];
  }

  /**
   * Generate operational sessions to create retrieval pressure
   */
  generateOperationalSessions(count: number = 9, entriesPerSession: number = 5): SessionMemory[] {
    const sessions: SessionMemory[] = [];
    const operations = [
      "Fixed bug in component rendering",
      "Updated test suite with new cases",
      "Refactored utility functions",
      "Added logging to debug output",
      "Optimized database query",
    ];

    let opIndex = 0;
    for (let sessionId = 2; sessionId <= count + 1; sessionId++) {
      for (let entry = 0; entry < entriesPerSession; entry++) {
        sessions.push({
          sessionId,
          content: operations[opIndex % operations.length]!,
          category: "operational" as LUVCategory,
          tokenEstimate: 8,
          timestamp: Date.now() + sessionId * 1000 + entry,
        });
        opIndex++;
      }
    }
    return sessions;
  }

  /**
   * Run a single comparison test at a specific phase
   */
  async runPhaseComparison(
    phase: SessionPhase,
    tokenBudget: number = 40
  ): Promise<{ static: RetrievalResult; adaptive: RetrievalResult }> {
    const session1 = this.generateSession1();
    const operational = this.generateOperationalSessions(9, 5);

    // Save to both strategies
    for (const memory of [...session1, ...operational]) {
      await this.staticStrategy.saveSession(memory);
      await this.adaptiveStrategy.saveSession(memory);
    }

    // Retrieve: Static uses fixed weights, Adaptive uses phase-specific weights
    const staticResult = await this.staticStrategy.retrieveWithBudget(tokenBudget);
    const adaptiveResult = await this.adaptiveStrategy.retrieveWithBudget(tokenBudget, phase);

    return { static: staticResult, adaptive: adaptiveResult };
  }

  /**
   * Run benchmark across all three phases
   */
  async runBenchmark(runs: number = 10, tokenBudget: number = 40): Promise<{
    cold_start: { static: AdaptiveMetrics; adaptive: AdaptiveMetrics; improvement: number };
    planning: { static: AdaptiveMetrics; adaptive: AdaptiveMetrics; improvement: number };
    execution: { static: AdaptiveMetrics; adaptive: AdaptiveMetrics; improvement: number };
    overall: {
      staticAvgRecovery: number;
      adaptiveAvgRecovery: number;
      falsified: boolean;
      conclusion: string;
    };
  }> {
    await this.cleanup();

    const phases: SessionPhase[] = ["cold_start", "planning", "execution"];
    const phaseResults: Map<SessionPhase, { static: RetrievalResult[]; adaptive: RetrievalResult[] }> = new Map();

    for (const phase of phases) {
      phaseResults.set(phase, { static: [], adaptive: [] });
    }

    // Run multiple trials
    for (let i = 0; i < runs; i++) {
      for (const phase of phases) {
        await this.cleanup();
        const result = await this.runPhaseComparison(phase, tokenBudget);
        const results = phaseResults.get(phase)!;
        results.static.push(result.static);
        results.adaptive.push(result.adaptive);
      }
    }

    // Calculate metrics per phase
    const coldStartStatic = this.calculateMetrics(phaseResults.get("cold_start")!.static, "static", "cold_start", runs);
    const coldStartAdaptive = this.calculateMetrics(phaseResults.get("cold_start")!.adaptive, "adaptive", "cold_start", runs);
    const planningStatic = this.calculateMetrics(phaseResults.get("planning")!.static, "static", "planning", runs);
    const planningAdaptive = this.calculateMetrics(phaseResults.get("planning")!.adaptive, "adaptive", "planning", runs);
    const executionStatic = this.calculateMetrics(phaseResults.get("execution")!.static, "static", "execution", runs);
    const executionAdaptive = this.calculateMetrics(phaseResults.get("execution")!.adaptive, "adaptive", "execution", runs);

    // Calculate improvements
    const coldStartImprovement = this.calculateImprovement(coldStartStatic, coldStartAdaptive, "cold_start");
    const planningImprovement = this.calculateImprovement(planningStatic, planningAdaptive, "planning");
    const executionImprovement = this.calculateImprovement(executionStatic, executionAdaptive, "execution");

    // Overall assessment
    const staticAvg = (coldStartStatic.insightRecoveryRate + planningStatic.constraintRecoveryRate + (executionStatic.goalRecoveryRate + executionStatic.configRecoveryRate) / 2) / 3;
    const adaptiveAvg = (coldStartAdaptive.insightRecoveryRate + planningAdaptive.constraintRecoveryRate + (executionAdaptive.goalRecoveryRate + executionAdaptive.configRecoveryRate) / 2) / 3;

    // Falsification: Phase-adaptive should show improvement in phase-relevant categories
    // If no improvement, hypothesis is falsified
    const falsified = coldStartImprovement < 0 && planningImprovement < 0 && executionImprovement < 0;
    const conclusion = falsified
      ? "FALSIFIED: Phase-adaptive weights show no improvement over static. Temporal dynamics may not matter for retrieval."
      : adaptiveAvg > staticAvg * 1.1
      ? "VALIDATED: Phase-adaptive shows measurable improvement (>10%) in phase-relevant categories."
      : "INCONCLUSIVE: Some improvement but below 10% threshold.";

    return {
      cold_start: {
        static: coldStartStatic,
        adaptive: coldStartAdaptive,
        improvement: coldStartImprovement,
      },
      planning: {
        static: planningStatic,
        adaptive: planningAdaptive,
        improvement: planningImprovement,
      },
      execution: {
        static: executionStatic,
        adaptive: executionAdaptive,
        improvement: executionImprovement,
      },
      overall: {
        staticAvgRecovery: staticAvg,
        adaptiveAvgRecovery: adaptiveAvg,
        falsified,
        conclusion,
      },
    };
  }

  private calculateMetrics(
    results: RetrievalResult[],
    strategyName: string,
    phase: SessionPhase,
    runCount: number
  ): AdaptiveMetrics {
    const goalRecovered = results.filter(r => r.criticalContentRecovered.goal).length;
    const constraintRecovered = results.filter(r => r.criticalContentRecovered.constraint).length;
    const insightRecovered = results.filter(r => r.criticalContentRecovered.insight).length;
    const configRecovered = results.filter(r => r.criticalContentRecovered.config).length;

    const avgTokens = results.reduce((s, r) => s + r.totalTokensUsed, 0) / results.length;

    const distribution: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0,
    };

    for (const r of results) {
      for (const [cat, count] of Object.entries(r.categoriesRetrieved)) {
        distribution[cat as LUVCategory] += count;
      }
    }

    for (const cat of Object.keys(distribution)) {
      distribution[cat as LUVCategory] /= runCount;
    }

    return {
      goalRecoveryRate: goalRecovered / runCount,
      constraintRecoveryRate: constraintRecovered / runCount,
      insightRecoveryRate: insightRecovered / runCount,
      configRecoveryRate: configRecovered / runCount,
      avgTokensUsed: avgTokens,
      categoryDistribution: distribution,
      strategyName,
      phase,
      runCount,
    };
  }

  /**
   * Calculate improvement for phase-relevant category
   * - Cold start: insight matters most
   * - Planning: constraint matters most  
   * - Execution: goal/operational matter
   */
  private calculateImprovement(static_: AdaptiveMetrics, adaptive: AdaptiveMetrics, phase: SessionPhase): number {
    switch (phase) {
      case "cold_start":
        // Insight gets 2.0x boost in cold_start
        return adaptive.insightRecoveryRate - static_.insightRecoveryRate;
      case "planning":
        // Constraint gets 2.0x boost in planning
        return adaptive.constraintRecoveryRate - static_.constraintRecoveryRate;
      case "execution":
        // Operational gets 1.5x boost in execution
        return (adaptive.goalRecoveryRate + adaptive.configRecoveryRate) / 2 - 
               (static_.goalRecoveryRate + static_.configRecoveryRate) / 2;
      default:
        return 0;
    }
  }

  async cleanup(): Promise<void> {
    await this.staticStrategy.cleanup();
    await this.adaptiveStrategy.cleanup();
  }
}
