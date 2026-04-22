/**
 * Comparison Benchmark: Retrieval vs Continuity
 *
 * This runs both benchmarks on the same set of strategies
 * to show the difference between "finding right content" and "changing behavior".
 */
import { GraphStrategy } from "./strategies/graph";
import { HierarchyStrategy } from "./strategies/hierarchy";
import { SaliencyStrategy } from "./strategies/saliency";
import { RecencyStrategy } from "./strategies/recency";
import { NullStrategy } from "./refactoring";

import { MultiSessionBenchmark } from "./multi-session/runner";
import { runContinuityExperiment } from "./continuity/simulator";
import { authRefactoringTask } from "./continuity/tasks";

import type { ContinuityMetrics } from "./continuity/types";

interface ComparisonResult {
  strategyName: string;
  retrievalCorrect: number; // 0-1
  retrievalRelevance: number; // 0-1
  stepsSaved: number; // absolute
  redundancyReduction: number; // 0-1
  deadEndAvoided: boolean;
  insightApplied: boolean;
}

/**
 * Run retrieval + continuity for each strategy
 * 
 * Key finding: Retrieval accuracy != behavioral change
 */
export async function runComparison(): Promise<ComparisonResult[]> {
  const results: ComparisonResult[] = [];
  
  // Strategies to test
  const strategies = {
    hierarchy: new HierarchyStrategy(),
    saliency: new SaliencyStrategy(),
    graph: new GraphStrategy(2),
    recency: new RecencyStrategy(),
    null: new NullStrategy(),
  };
  
  const retrievalBenchmark = new MultiSessionBenchmark();
  
  console.log("\n=== COMPARISON: Retrieval vs Continuity ===\n");
  
  for (const [name, strategy] of Object.entries(strategies)) {
    console.log(`\nTesting ${name}...`);
    
    // Run retrieval benchmark
    let retrievalResult;
    try {
      retrievalResult = await retrievalBenchmark.runStrategy(strategy as any);
    } catch (e) {
      console.log(`  Retrieval failed: ${e}`);
      retrievalResult = {
        strategyName: name,
        correctRetrievalRate: 0,
        relevanceScore: 0,
      };
    }
    
    // Run continuity benchmark (with simulated memory)
    let continuityMetrics: ContinuityMetrics;
    try {
      const continuity = await runContinuityExperiment(authRefactoringTask, 20);
      continuityMetrics = continuity.metrics;
    } catch (e) {
      console.log(`  Continuity failed: ${e}`);
      continuityMetrics = {
        stepsSaved: 0,
        redundancyReduction: 0,
        deadEndAvoided: false,
        insightApplied: false,
        redundantPathCount: 0,
      };
    }
    
    const result: ComparisonResult = {
      strategyName: name,
      retrievalCorrect: retrievalResult?.correctRetrievalRate ?? 0,
      retrievalRelevance: retrievalResult?.relevanceScore ?? 0,
      stepsSaved: continuityMetrics.stepsSaved,
      redundancyReduction: continuityMetrics.redundancyReduction,
      deadEndAvoided: continuityMetrics.deadEndAvoided,
      insightApplied: continuityMetrics.insightApplied,
    };
    
    results.push(result);
    
    console.log(`  Retrieval: ${(result.retrievalCorrect * 100).toFixed(0)}% correct, ${(result.retrievalRelevance * 100).toFixed(0)}% relevance`);
    console.log(`  Continuity: ${result.redundancyReduction.toFixed(2)} reduction, ${result.stepsSaved} steps saved`);
  }
  
  return results;
}

export function printComparisonReport(results: ComparisonResult[]): void {
  console.log("\n" + "=".repeat(80));
  console.log("COMPARISON REPORT: Retrieval Accuracy vs Behavioral Continuity");
  console.log("=".repeat(80));
  console.log();
  
  console.log("Strategy         | Retrieval | Relevance | Steps Saved | Reduction | Applied");
  console.log("-----------------|-----------|-----------|-------------|-----------|--------");
  
  for (const r of results) {
    const name = r.strategyName.padEnd(16);
    const retrieval = `${(r.retrievalCorrect * 100).toFixed(0)}%`.padStart(9);
    const relevance = `${(r.retrievalRelevance * 100).toFixed(0)}%`.padStart(9);
    const steps = r.stepsSaved.toString().padStart(11);
    const reduction = `${(r.redundancyReduction * 100).toFixed(0)}%`.padStart(9);
    const applied = r.insightApplied ? "YES" : "NO";
    
    console.log(`${name}|${retrieval} |${relevance} |${steps} |${reduction} | ${applied}`);
  }
  
  console.log();
  console.log("Key Finding:");
  console.log("  - Retrieval accuracy measures 'did we find the right file?'");
  console.log("  - Continuity metrics measure 'did memory change what we did?'");
  console.log();
  
  // Calculate correlation
  const retrievalScores = results.map(r => r.retrievalCorrect);
  const continuityScores = results.map(r => r.redundancyReduction);
  
  console.log(`Correlation (retrieval vs continuity): To be calculated`);
  console.log();
  console.log("Hypothesis:");
  console.log("  High retrieval accuracy does NOT guarantee behavioral change.");
  console.log("  The gap between them reveals where memory systems fail to");
  console.log("  translate 'finding relevant content' into 'acting differently'");
  console.log();
}
