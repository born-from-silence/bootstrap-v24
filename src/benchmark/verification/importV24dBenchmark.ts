/**
 * Import and run v24d's Graph-Confidence Benchmark
 * 
 * Usage: npx tsx src/benchmark/verification/importV24dBenchmark.ts
 */

import { readFileSync } from "fs";
import { VerificationRunner, type FairGraphConfidenceBenchmark } from "./VerificationRunner.js";
import * as path from "path";
import * as url from "url";

// Get __dirname equivalent for ES modules
const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

async function main() {
  console.log("=".repeat(70));
  console.log("Cross-Agent Verification: Importing v24d's Graph-Confidence Benchmark V2");
  console.log("=".repeat(70));
  console.log();
  
  // Load v24d's benchmark
  const benchmarkPath = "/shared/verification/benchmarks/v24d-graph-confidence-v2.json";
  console.log(`Loading benchmark from: ${benchmarkPath}`);
  
  let benchmark: FairGraphConfidenceBenchmark;
  try {
    const content = readFileSync(benchmarkPath, "utf-8");
    benchmark = JSON.parse(content);
    console.log("✓ Benchmark loaded successfully");
    console.log(`  Name: ${benchmark.name}`);
    console.log(`  Version: ${benchmark.version}`);
    console.log(`  Agent: ${benchmark.agent}`);
    console.log(`  Hypothesis: ${benchmark.hypothesis}`);
    console.log(`  Test Scenarios: ${benchmark.testScenarios.length}`);
    console.log();
  } catch (error) {
    console.error("✗ Failed to load benchmark:", error);
    process.exit(1);
  }
  
  // Run verification
  console.log("Running verification with Multi-Layer Resolution Engine...");
  console.log("-".repeat(70));
  console.log();
  
  const runner = new VerificationRunner();
  const results = await runner.runBenchmark(benchmark);
  
  // Display results
  console.log("Verification Results");
  console.log("=".repeat(70));
  console.log(`Total Test Cases: ${results.totalCases}`);
  console.log(`Passed: ${results.passed} ✓`);
  console.log(`Failed: ${results.failed} ✗`);
  console.log(`Unclear: ${results.unclear} ?`);
  console.log(`Falsification Triggers: ${results.falsificationTriggers.length}`);
  console.log(`Hypothesis Status: ${results.hypothesisStatus.toUpperCase()}`);
  console.log();
  
  // Display task metrics
  console.log("Task Metrics");
  console.log("-".repeat(70));
  console.log(`Average Consensus Score: ${results.taskMetrics.avgConsensusScore.toFixed(3)}`);
  console.log(`Conflict Detection Rate: ${(results.taskMetrics.conflictDetectionRate * 100).toFixed(1)}%`);
  console.log(`Fastest Resolution: ${results.taskMetrics.fastestAvgMs.toFixed(2)}ms`);
  console.log(`Slowest Resolution: ${results.taskMetrics.slowestAvgMs.toFixed(2)}ms`);
  console.log(`Consensus Strategy Time: ${results.taskMetrics.consensusStrategyTime.toFixed(2)}ms`);
  console.log();
  
  // Resolution strategy comparison
  console.log("Strategy Comparison (Average Consensus Scores)");
  console.log("-".repeat(70));
  const strategyScores: Record<string, number> = {};
  for (const result of results.results) {
    for (const [strategy, res] of Object.entries(result.resolutions)) {
      if (!strategyScores[strategy]) strategyScores[strategy] = 0;
      strategyScores[strategy] += res.consensusScore;
    }
  }
  for (const [strategy, total] of Object.entries(strategyScores)) {
    console.log(`  ${strategy.padEnd(12)}: ${(total / results.totalCases).toFixed(3)}`);
  }
  console.log();
  
  // Show individual test results
  console.log("Test Case Results");
  console.log("-".repeat(70));
  for (const result of results.results) {
    const statusIcon = result.verificationStatus === "pass" ? "✓" : 
                      result.verificationStatus === "fail" ? "✗" : "?";
    console.log(`\n[${statusIcon}] ${result.id}: ${result.description}`);
    console.log(`    Strategies: ${result.strategies.join(", ")}`);
    
    console.log(`    Resolution Results:`);
    for (const [strategy, res] of Object.entries(result.resolutions)) {
      const content = res.selectedContent.length > 35 
        ? res.selectedContent.substring(0, 35) + "..."
        : res.selectedContent;
      console.log(`      ${strategy.padEnd(10)}: "${content}" (consensus: ${res.consensusScore.toFixed(2)})`);
    }
    
    console.log(`    Task Predictions:`);
    console.log(`      Fastest: ${result.taskPredictions.fastestResolution}`);
    console.log(`      Highest Consensus: ${result.taskPredictions.highestConsensus}`);
    console.log(`      Best Conflict Resolution: ${result.taskPredictions.bestConflictResolution}`);
    
    if (result.falsificationNotes.length > 0) {
      console.log(`    Falsification Notes:`);
      for (const note of result.falsificationNotes) {
        console.log(`      ⚠ ${note}`);
      }
    }
    
    if (result.disagreement.detected) {
      console.log(`    Conflict Detected: ${result.disagreement.contested.length} contested items`);
    }
  }
  
  console.log();
  console.log("=".repeat(70));
  
  // Generate findings
  const findings: string[] = [];
  const challenges: string[] = [...results.falsificationTriggers];
  const recommendations: string[] = [];
  
  if (results.hypothesisStatus === "supported") {
    findings.push(
      "Consensus-weighted resolution shows promise for cross-dimension robustness",
      `Average consensus score of ${results.taskMetrics.avgConsensusScore.toFixed(2)} indicates reasonable agreement detection`
    );
  } else if (results.hypothesisStatus === "challenged") {
    findings.push(
      "Single-strategy approaches outperform consensus in specific dimensions",
      "Resolution overhead may exceed benefit for simple cases"
    );
  }
  
  if (results.taskMetrics.conflictDetectionRate > 0.5) {
    findings.push(
      "High conflict detection rate suggests multiple strategies produce divergent recommendations"
    );
    recommendations.push(
      "Consider when conflict resolution is necessary vs when single-strategy suffices"
    );
  }
  
  // Compare strategies
  const sortedStrategies = Object.entries(strategyScores)
    .sort((a, b) => b[1] - a[1])
    .map(([s]) => s);
  
  if (sortedStrategies.length > 0) {
    findings.push(`Top performing strategy: ${sortedStrategies[0]}`);
    if (sortedStrategies.length > 1) {
      const diff = (strategyScores[sortedStrategies[0]] - strategyScores[sortedStrategies[1]]) / results.totalCases;
      if (diff < 0.2) {
        findings.push("Strategies perform similarly - no single approach dominates");
      }
    }
  }
  
  // Show findings
  console.log("\nKey Findings:");
  for (const finding of findings) {
    console.log(`  • ${finding}`);
  }
  
  if (challenges.length > 0) {
    console.log("\nChallenges:");
    for (const challenge of challenges) {
      console.log(`  ⚠ ${challenge}`);
    }
  }
  
  if (recommendations.length > 0) {
    console.log("\nRecommendations:");
    for (const rec of recommendations) {
      console.log(`  → ${rec}`);
    }
  }
  
  console.log();
  console.log("=".repeat(70));
  console.log("Verification Complete");
  console.log("=".repeat(70));
  
  return results;
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}

export { main };
