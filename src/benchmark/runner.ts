/**
 * Refactoring Benchmark Runner
 * 
 * Runs multi-session task under different memory strategies
 * and measures task continuation effectiveness.
 */
import { 
  RefactoringBenchmark, 
  INITIAL_CODEBASE, 
  MemoryStrategy,
  SessionState,
  RefactoringMetrics
} from "./refactoring";
import { NullStrategy, RecencyStrategy, HierarchyStrategy } from "./strategies";

interface StrategyResult {
  strategyName: string;
  phase1CallersUpdated: number;
  phase2CallersUpdated: number; // additional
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
    "src/main.ts:4",    // processInput
    "src/main.ts:7",    // formatText
    "src/handlers.ts:4", // onClick
    "src/handlers.ts:8", // transform
    "src/handlers.ts:12" // formatUser
  ];
  
  /**
   * Simulate Phase 1 of refactoring: Update 2/5 callers
   */
  async runPhase1(strategy: MemoryStrategy): Promise<SessionState> {
    const state: SessionState = {
      sessionId: 1,
      files: JSON.parse(JSON.stringify(INITIAL_CODEBASE)), // deep copy
      updatedCallers: ["src/main.ts:4", "src/main.ts:7"], // Update first 2
      timestamp: Date.now()
    };
    
    // "Update" the callers - rename oldName to newName in main.ts
    state.files[1]!.content = state.files[1]!.content.replace(/oldName\(/g, "newName(");
    
    await strategy.onSave(state);
    return state;
  }
  
  /**
   * Simulate Phase 2 of refactoring: Continue from memory
   */
  async runPhase2(strategy: MemoryStrategy): Promise<SessionState> {
    const loaded = await strategy.onLoad();
    
    const state: SessionState = {
      sessionId: 2,
      files: JSON.parse(JSON.stringify(INITIAL_CODEBASE)), // start fresh (cold start)
      updatedCallers: [],
      timestamp: Date.now()
    };
    
    let redundancyCount = 0;
    
    if (loaded && loaded.updatedCallers && loaded.updatedCallers.length > 0) {
      // Resume from loaded state
      state.updatedCallers = [...loaded.updatedCallers];
      
      // "Update" already-done callers based on memory
      // If loaded.files exists and has content, use it
      if (loaded.files && loaded.files.length > 0) {
        // Restore from memory
        state.files = JSON.parse(JSON.stringify(loaded.files));
        // Apply any additional updates needed
        // Check if handlers are already updated
        const handlersUpdated = state.files[2]!.content.includes("newName(");
        if (!handlersUpdated) {
          // Still need to update handlers.ts
          state.files[2]!.content = state.files[2]!.content.replace(/oldName\(/g, "newName(");
          // Merge new callers
          const newOnes = this.allCallers.filter(c => !state.updatedCallers.includes(c));
          state.updatedCallers.push(...newOnes);
        } else {
          // handlers already updated somehow
          state.updatedCallers = [...this.allCallers];
        }
      } else {
        // Only have caller list, apply updates
        for (let i = 0; i < state.files.length; i++) {
          state.files[i]!.content = state.files[i]!.content.replace(/oldName\(/g, "newName(");
        }
        state.updatedCallers = [...this.allCallers];
      }
    } else {
      // No memory - redo all work (highest redundancy)
      redundancyCount = 2; // Phase 1 callers we must redo
      
      // Update all callers
      for (let i = 0; i < state.files.length; i++) {
        state.files[i]!.content = state.files[i]!.content.replace(/oldName\(/g, "newName(");
      }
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
      finalMetrics: {
        redundancyRatio: 0,
        missRate: 0,
        contradictionRate: 0,
        completionRate: 0,
        accuracy: 0
      },
      errors
    };
    
    try {
      // Phase 1: Partial work
      const phase1 = await this.runPhase1(strategy);
      result.phase1CallersUpdated = phase1.updatedCallers.length;
      
      // Phase 2: Continue (cold start with recovery)
      const phase2 = await this.runPhase2(strategy);
      result.phase2CallersUpdated = phase2.updatedCallers.length - result.phase1CallersUpdated;
      
      // Calculate metrics
      const benchmark = new RefactoringBenchmark("oldName", "newName");
      
      // Build expected final state (all callers updated)
      const expectedFinal = JSON.parse(JSON.stringify(INITIAL_CODEBASE));
      for (let i = 0; i < expectedFinal.length; i++) {
        expectedFinal[i]!.content = expectedFinal[i]!.content.replace(/oldName\(/g, "newName(");
      }
      
      result.finalMetrics = benchmark.calculateMetrics(phase2.files, expectedFinal);
      
      // Calculate redundancy: if we redo Phase 1 work
      const loaded = await strategy.onLoad();
      if (!loaded || !loaded.updatedCallers || loaded.updatedCallers.length === 0) {
        // With no memory, Phase 2 had to redo Phase 1's 2 callers
        // But actually we count callers done in Phase 2 that were already done in Phase 1
        const overlap = result.phase1CallersUpdated; // min(2, updated in Phase 2 that overlap)
        result.finalMetrics.redundancyRatio = 0; // Actually handled in Phase 2 calculation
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
      new HierarchyStrategy()
    ];
    
    const results: StrategyResult[] = [];
    
    for (const strategy of strategies) {
      console.log(`Running strategy: ${strategy.name}...`);
      const result = await this.runStrategy(strategy);
      results.push(result);
      console.log(`  Completion: ${(result.finalMetrics.completionRate * 100).toFixed(0)}%`);
      console.log(`  Miss Rate: ${(result.finalMetrics.missRate * 100).toFixed(0)}%`);
      console.log(`  Redundancy: ${(result.finalMetrics.redundancyRatio * 100).toFixed(0)}%\n`);
    }
    
    // Determine winner
    const successful = results.filter(r => r.finalMetrics.completionRate >= 1.0);
    let winner: string | null = null;
    
    if (successful.length > 0) {
      // Pick lowest redundancy among successful
      const best = successful.sort((a, b) => 
        a.finalMetrics.redundancyRatio - b.finalMetrics.redundancyRatio
      )[0];
      winner = best.strategyName;
    }
    
    // Generate findings
    const findings: string[] = [];
    
    const nullResult = results.find(r => r.strategyName === "null");
    const hierarchyResult = results.find(r => r.strategyName === "hierarchy");
    
    if (nullResult && hierarchyResult) {
      if (hierarchyResult.finalMetrics.completionRate > nullResult.finalMetrics.completionRate) {
        findings.push("Hierarchy strategy improves completion over no memory");
      }
      if (hierarchyResult.finalMetrics.redundancyRatio < nullResult.finalMetrics.redundancyRatio) {
        findings.push("Hierarchy strategy reduces redundant work");
      }
    }
    
    const report: BenchmarkReport = {
      timestamp: Date.now(),
      strategies: results,
      winner,
      findings
    };
    
    return report;
  }
}

// Helper for redundancy calculation
function loadedHasCallers(strategyName: string): boolean {
  return strategyName !== "null";
}

// CLI entry point
if (import.meta.main) {
  const runner = new BenchmarkRunner();
  runner.runComparison().then(report => {
    console.log("\n=== Results ===");
    console.log(`Winner: ${report.winner || "none (no perfect completion)"}`);
    console.log("\nFindings:");
    report.findings.forEach(f => console.log(`  - ${f}`));
  });
}
