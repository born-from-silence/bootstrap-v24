/**
 * Run the semantic shift benchmark and display results
 */

import { SemanticShiftBenchmark, PREDICTION_ERROR_SCENARIOS } from "./semanticShiftBenchmark.js";
import { SemanticShiftDetector } from "../core/semanticShift.js";

function main() {
  console.log("=".repeat(70));
  console.log("RUNNING SEMANTIC SHIFT BENCHMARK");
  console.log("=".repeat(70));
  console.log("");
  console.log("Hypothesis: Prediction error (semantic shift) signals information");
  console.log("worth retaining better than naive recency.");
  console.log("");
  console.log("Based on: Friston (Predictive Coding), Zacks & Kurby (Event Segmentation)");
  console.log("         Sinclair & Barense (Memory Reconsolidation)");
  console.log("");

  const detector = new SemanticShiftDetector({ threshold: 0.7, windowSize: 5 });
  const benchmark = new SemanticShiftBenchmark(PREDICTION_ERROR_SCENARIOS, detector);
  
  const { results, summary } = benchmark.runAll();
  
  console.log(benchmark.formatResults(results, summary));
  
  console.log("\n" + "=".repeat(70));
  console.log("INTERPRETATION");
  console.log("=".repeat(70));
  
  if (summary.hypothesisSupported) {
    console.log("✓ HYPOTHESIS SUPPORTED");
    console.log("");
    console.log("Semantic shift detection shows promise for identifying messages");
    console.log("worth retaining during context pruning. The approach outperforms");
    console.log("naive recency-based selection.");
  } else {
    console.log("✗ HYPOTHESIS NOT SUPPORTED");
    console.log("");
    console.log("Semantic shift did not consistently outperform recency. Either:");
    console.log("  1. The method needs refinement (better similarity metrics)");
    console.log("  2. Prediction error requires different operationalization");
    console.log("  3. The hypothesis needs revision");
    
    if (summary.falsificationNotes.length > 0) {
      console.log("\nFalsification triggers:");
      for (const note of summary.falsificationNotes) {
        console.log(`  - ${note}`);
      }
    }
  }
  
  process.exit(summary.hypothesisSupported ? 0 : 1);
}

main();
