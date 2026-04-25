/**
 * CLI runner for adaptive benchmark
 */

import { runAdaptiveComparison, exportComparisonResults } from "./adaptiveShiftBenchmark.js";
import { writeFileSync, mkdirSync } from "fs";

async function main() {
  const results = await runAdaptiveComparison();
  
  console.log("\n=== Adaptive Comparison Benchmark ===");
  console.log("\nScenario Results:");
  for (const r of results.results) {
    console.log(`\n${r.scenario}:`);
    console.log(`  Keyword:  F1=${r.keywordOnly.f1.toFixed(2)}`);
    console.log(`  Embedding: F1=${r.embeddingOnly.f1.toFixed(2)}`);
    console.log(`  Adaptive: F1=${r.adaptive.f1.toFixed(2)} (Winner: ${r.winner})`);
  }
  
  console.log("\n=== Summary ===");
  console.log(`Average F1 - Keyword: ${results.summary.avgKeywordF1.toFixed(2)}`);
  console.log(`Average F1 - Embedding: ${results.summary.avgEmbeddingF1.toFixed(2)}`);
  console.log(`Average F1 - Adaptive: ${results.summary.avgAdaptiveF1.toFixed(2)}`);
  console.log(`\nWins - Keyword: ${results.summary.keywordWins}`);
  console.log(`Wins - Embedding: ${results.summary.embeddingWins}`);
  console.log(`Wins - Adaptive: ${results.summary.adaptiveWins}`);
  console.log(`Ties: ${results.summary.ties}`);
  console.log(`\nFinding: ${results.finding}`);
  console.log(`Falsified: ${results.falsified}`);

  // Export to shared
  const json = exportComparisonResults(results);
  const outputDir = "/shared/verification/benchmarks";
  try { mkdirSync(outputDir, { recursive: true }); } catch {}
  const outputPath = `${outputDir}/v24c-session10-adaptive-results.json`;
  writeFileSync(outputPath, json);
  console.log(`\nResults saved to: ${outputPath}`);
}

main().catch(console.error);
