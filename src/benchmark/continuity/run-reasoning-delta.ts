/**
 * Run Reasoning Delta Benchmark
 * 
 * Demonstrate the benchmark showing context integration vs. context ignoring.
 */

import { 
  runReasoningDeltaBenchmark, 
  printReasoningDeltaReport 
} from './reasoning-delta.js';

async function main() {
  console.log("\n========================================");
  console.log("     REASONING DELTA BENCHMARK");
  console.log("========================================\n");
  
  console.log("Purpose: Measure whether retrieved context actually changes reasoning.\n");
  console.log("Method: Compare reasoning with/without prior context:");
  console.log("  - High delta = context ignored (bad)");
  console.log("  - Low delta  = context used (good)\n");
  
  const startTime = Date.now();
  const results = await runReasoningDeltaBenchmark();
  const duration = Date.now() - startTime;
  
  printReasoningDeltaReport(results);
  
  console.log("\n\nRunner Info:");
  console.log(`  Duration: ${duration}ms`);
  console.log(`  Tests: ${results.results.length}`);
  
  // Key findings
  console.log("\n\nKey Findings:");
  console.log("-------------");
  
  const avgDelta = results.summary.avgDeltaScore;
  const avgIntegration = results.summary.avgIntegrationScore;
  
  if (avgDelta > 0.7) {
    console.log("⚠️  CRITICAL: Reasoning outputs are very similar with/without context");
    console.log("    Retrieved information may be present but ignored");
  } else if (avgDelta > 0.4) {
    console.log("⚓ MODERATE: Context has some effect on reasoning");
    console.log("    Further tuning needed for full integration");
  } else {
    console.log("✅ GOOD: Context meaningfully changes reasoning outputs");
    console.log("    Retrieved information is being integrated");
  }
  
  if (avgIntegration < 0.5) {
    console.log("⚠️  INTEGRATION ISSUE: Agent often fails to reference prior decisions");
  } else {
    console.log("✅ INTEGRATION GOOD: Agent references prior context");
  }
  
  console.log("\n");
  process.exit(0);
}

main().catch(err => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
