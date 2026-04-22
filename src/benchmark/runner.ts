/**
 * Refactoring Benchmark Runner
 * 
 * Runs multi-session task under different memory strategies
 * and measures task continuation effectiveness.
 */
import type { MemoryStrategy, SessionState, RefactoringMetrics } from "./refactoring";
import { NullStrategy, RecencyStrategy, HierarchyStrategy, GraphStrategy, HybridStrategy, LUVAwareColdStartStrategy } from "./strategies";

interface StrategyResult {
  strategyName: string;
  phase1CallersUpdated: number;
  phase2CallersUpdated: number;
  totalCallers: number;
  finalMetrics: RefactoringMetrics;
  errors: string[];
}

interface BenchmarkReport {
  timestamp: number;
  strategies: StrategyResult[];
  winner: string | null;
  findings: string[];
}

export class BenchmarkRunner {
  private allCallers = [
    "src/main.ts:4",  // processInput
    "src/main.ts:7",  // formatText
    "src/handlers.ts:4", // onClick
    "src/handlers.ts:8", // transform
    "src/handlers.ts:12" // formatUser
  ];

  /**
   * Simulate Phase 1 of refactoring: Update 2/5 callers
   */
  async runPhase1(strategy: MemoryStrategy): Promise<SessionState> {
    const { INITIAL_CODEBASE } = await import("./refactoring");
    const state: SessionState = {
      sessionId: 1,
      files: JSON.parse(JSON.stringify(INITIAL_CODEBASE)),
      updatedCallers: ["src/main.ts:4", "src/main.ts:7"],
      timestamp: Date.now()
    };
    await strategy.onSave(state);
    return state;
  }

  /**
   * Simulate Phase 2 of refactoring: Continue from memory
   */
  async runPhase2(strategy: MemoryStrategy, phase1: SessionState): Promise<SessionState> {
    const { INITIAL_CODEBASE } = await import("./refactoring");
    const loaded = await strategy.onLoad();
    const state: SessionState = {
      sessionId: 2,
      files: JSON.parse(JSON.stringify(INITIAL_CODEBASE)),
      updatedCallers: [],
      timestamp: Date.now()
    };
    const loadedCallers = loaded?.updatedCallers;
    if (loadedCallers && loadedCallers.length > 0) {
      state.updatedCallers = [...loadedCallers];
      // Update remaining callers
      const newOnes = this.allCallers.filter(c => !state.updatedCallers.includes(c));
      state.updatedCallers.push(...newOnes);
    } else {
      // No memory - redo all work
      state.updatedCallers = [...this.allCallers];
    }
    return state;
  }

  /**
   * Run benchmark for a single strategy
   */
  async runStrategy(strategy: MemoryStrategy): Promise<StrategyResult> {
    const errors: string[] = [];
    const result: StrategyResult = {
      strategyName: strategy.name,
      phase1CallersUpdated: 0,
      phase2CallersUpdated: 0,
      totalCallers: 5,
      finalMetrics: { redundancyRatio: 0, missRate: 0, contradictionRate: 0, completionRate: 0, accuracy: 0 },
      errors
    };

    try {
      // Cleanup before run
      if ("cleanup" in strategy) {
        await (strategy as unknown as { cleanup(): Promise<void> }).cleanup();
      }

      // Phase 1: Partial work
      const phase1 = await this.runPhase1(strategy);
      result.phase1CallersUpdated = phase1.updatedCallers.length;

      // Phase 2: Continue (cold start with recovery)
      const phase2 = await this.runPhase2(strategy, phase1);
      result.phase2CallersUpdated = phase2.updatedCallers.length - result.phase1CallersUpdated;

      // Calculate metrics
      const { RefactoringBenchmark, INITIAL_CODEBASE } = await import("./refactoring");
      const benchmark = new RefactoringBenchmark("oldName", "newName");
      const expectedFinal = JSON.parse(JSON.stringify(INITIAL_CODEBASE));
      result.finalMetrics = benchmark.calculateMetrics(phase2.files, expectedFinal);

      // Calculate completion rate based on updated callers
      result.finalMetrics.completionRate = phase2.updatedCallers.length / this.allCallers.length;

      // Calculate redundancy - did we repeat Phase 1 work?
      const reloaded = await strategy.onLoad();
      const reloadedCallers = reloaded?.updatedCallers;
      if (!reloadedCallers || reloadedCallers.length === 0) {
        result.finalMetrics.redundancyRatio = 1.0;
      } else {
        const remembered = reloadedCallers.length;
        const alreadyDone = phase1.updatedCallers.length;
        result.finalMetrics.redundancyRatio = remembered >= alreadyDone ? 0 : (alreadyDone - remembered) / alreadyDone;
      }

      // Cleanup after run
      if ("cleanup" in strategy) {
        await (strategy as unknown as { cleanup(): Promise<void> }).cleanup();
      }
    } catch (e) {
      errors.push(String(e));
    }

    return result;
  }

  /**
   * Run complete benchmark comparing all strategies
   */
  async runComparison(): Promise<BenchmarkReport> {
    console.log("=== Refactoring Continuity Benchmark ===\n");

    const strategies: MemoryStrategy[] = [
      new NullStrategy(),
      new RecencyStrategy(),
      new HierarchyStrategy(),
      new GraphStrategy(1),
      new GraphStrategy(2),
      new GraphStrategy(3),
      new HybridStrategy(), // Phase-aware format selection
      new LUVAwareColdStartStrategy() // Session 13: LUV-aware cold start
    ];

    // Group strategies that need cleanup
    const cleanupStrategies = strategies.filter(s => "cleanup" in s) as unknown as { cleanup(): Promise<void> }[];

    const results: StrategyResult[] = [];

    for (const strategy of strategies) {
      console.log(`Running strategy: ${strategy.name}...`);
      const result = await this.runStrategy(strategy);
      results.push(result);
      console.log(`  Completion: ${(result.finalMetrics.completionRate * 100).toFixed(0)}%`);
      console.log(`  Miss Rate: ${(result.finalMetrics.missRate * 100).toFixed(0)}%`);
      console.log(`  Redundancy: ${(result.finalMetrics.redundancyRatio * 100).toFixed(0)}%\n`);
    }

    // Cleanup all strategies
    for (const strategy of cleanupStrategies) {
      await strategy.cleanup();
    }

    // Determine winner
    const successful = results.filter(r => r.finalMetrics.completionRate >= 1.0);
    let winner: string | null = null;
    if (successful.length > 0) {
      const best = successful.sort((a, b) => a.finalMetrics.redundancyRatio - b.finalMetrics.redundancyRatio)[0];
      winner = best.strategyName;
    }

    // Generate findings
    const findings: string[] = [];
    const nullResult = results.find(r => r.strategyName === "null");
    const hierarchyResult = results.find(r => r.strategyName === "hierarchy");
    const graphResults = results.filter(r => r.strategyName.startsWith("graph"));
    const hybridResult = results.find(r => r.strategyName === "hybrid");
    const luvResult = results.find(r => r.strategyName === "luv_coldstart");

    if (nullResult && hierarchyResult) {
      if (hierarchyResult.finalMetrics.completionRate > nullResult.finalMetrics.completionRate) {
        findings.push("Hierarchy strategy improves completion over no memory");
      }
      if (hierarchyResult.finalMetrics.redundancyRatio < nullResult.finalMetrics.redundancyRatio) {
        findings.push("Hierarchy strategy reduces redundant work");
      }
    }

    if (hybridResult && hierarchyResult) {
      if (hybridResult.finalMetrics.completionRate >= hierarchyResult.finalMetrics.completionRate) {
        findings.push("Hybrid strategy achieves same or better completion with format selection");
      }
    }

    if (luvResult && hierarchyResult) {
      if (luvResult.finalMetrics.completionRate >= hierarchyResult.finalMetrics.completionRate && 
          luvResult.finalMetrics.redundancyRatio <= hierarchyResult.finalMetrics.redundancyRatio) {
        findings.push("LUV-aware strategy achieves same or better outcomes than hierarchy");
      } else if (luvResult.finalMetrics.completionRate < hierarchyResult.finalMetrics.completionRate) {
        findings.push("LUV-aware strategy does NOT improve over hierarchy - falsification candidate");
      }
    }

    return {
      timestamp: Date.now(),
      strategies: results,
      winner,
      findings
    };
  }
}
