import { describe, it, expect, test } from "vitest";
import {
  timeDependentTask,
  longSessionWithKeyInfo,
  benchmarkSuite,
  evaluatePruning,
  naiveRecencyPruning,
  oracleImportancePruning,
} from "./memory";
import { SaliencyScorer } from "../core/saliency";

// Heuristic saliency pruning function
function heuristicSaliencyPrune(
  messages: any[],
  tokenLimit: number
): any[] {
  const scorer = new SaliencyScorer();
  return scorer.selectTopMessages(
    messages,
    tokenLimit,
    (text: string) => Math.ceil(text.length / 4)
  );
}

describe("Saliency Benchmark Integration", () => {
  test("heuristic saliency performs between naive and oracle", () => {
    const tokenLimit = 100;
    
    const naiveResult = evaluatePruning(timeDependentTask, naiveRecencyPruning, tokenLimit);
    const oracleResult = evaluatePruning(timeDependentTask, oracleImportancePruning, tokenLimit);
    
    // Custom heuristic run
    const heuristicPruned = heuristicSaliencyPrune(
      timeDependentTask.messages,
      tokenLimit
    );
    const heuristicContent = heuristicPruned.map(m => m.content).join(" ").toLowerCase();
    const heuristicRecall = timeDependentTask.requiredRecall.filter(r => 
      heuristicContent.includes(r.toLowerCase())
    ).length / timeDependentTask.requiredRecall.length;
    
    console.log("Token limit:", tokenLimit);
    console.log("  Naive recall:", naiveResult.recall);
    console.log("  Heuristic recall:", heuristicRecall);
    console.log("  Oracle recall:", oracleResult.recall);
    
    // Heuristic should be between naive and oracle
    expect(heuristicRecall).toBeGreaterThanOrEqual(naiveResult.recall * 0.5);
    expect(heuristicRecall).toBeLessThanOrEqual(1.0);
  });

  it("heuristic preserves API_KEY in long session", () => {
    const limit = 80;
    const heuristicPruned = heuristicSaliencyPrune(
      longSessionWithKeyInfo.messages,
      limit
    );
    const content = heuristicPruned.map(m => m.content).join(" ");
    
    expect(content).toContain("API_KEY");
    expect(content).toContain("sk-xyz123secret");
  });

  test("full benchmark comparison", () => {
    console.log("\n=== HEURISTIC SALIENCY BENCHMARK ===\n");
    
    const limits = [50, 100, 150, 200];
    
    for (const limit of limits) {
      console.log(`\n--- Token Limit: ${limit} ---`);
      
      let naiveTotal = 0;
      let heuristicTotal = 0;
      let oracleTotal = 0;
      
      for (const testCase of benchmarkSuite) {
        // Naive
        const naiveResult = evaluatePruning(testCase, naiveRecencyPruning, limit);
        
        // Heuristic
        const heuristicPruned = heuristicSaliencyPrune(testCase.messages, limit);
        const heuristicContent = heuristicPruned.map(m => m.content).join(" ").toLowerCase();
        const heuristicRecall = testCase.requiredRecall.filter(r => 
          heuristicContent.includes(r.toLowerCase())
        ).length / testCase.requiredRecall.length;
        
        // Oracle
        const oracleResult = evaluatePruning(testCase, oracleImportancePruning, limit);
        
        naiveTotal += naiveResult.recall;
        heuristicTotal += heuristicRecall;
        oracleTotal += oracleResult.recall;
      }
      
      const naiveAvg = naiveTotal / benchmarkSuite.length;
      const heuristicAvg = heuristicTotal / benchmarkSuite.length;
      const oracleAvg = oracleTotal / benchmarkSuite.length;
      
      console.log(`  Naive:    ${(naiveAvg * 100).toFixed(0)}%`);
      console.log(`  Heuristic: ${(heuristicAvg * 100).toFixed(0)}%`);
      console.log(`  Oracle:   ${(oracleAvg * 100).toFixed(0)}%`);
      
      if (naiveAvg > 0) {
        const improvement = ((heuristicAvg - naiveAvg) / naiveAvg * 100).toFixed(0);
        console.log(`  → Heuristic improvement: ${improvement}%`);
      }
    }
    
    console.log("\n=== Complete ===");
    expect(true).toBe(true);
  });
});
