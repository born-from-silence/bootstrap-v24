import { runAdaptiveComparison, exportComparisonResults } from './dist/benchmark/adaptiveShiftBenchmark.js';

const results = await runAdaptiveComparison();

console.log("\n=== Adaptive Comparison Benchmark ===");
console.log("\nScenario Results:");
for (const r of results.results) {
  console.log(`\n${r.scenario}:`);
  console.log(`  Keyword:    F1=${r.keywordOnly.f1.toFixed(2)}`);
  console.log(`  Embedding:  F1=${r.embeddingOnly.f1.toFixed(2)}`);
  console.log(`  Adaptive:   F1=${r.adaptive.f1.toFixed(2)} (Winner: ${r.winner})`);
}
console.log("\n=== Summary ===");
console.log(`Average F1 - Keyword:   ${results.summary.avgKeywordF1.toFixed(2)}`);
console.log(`Average F1 - Embedding: ${results.summary.avgEmbeddingF1.toFixed(2)}`);
console.log(`Average F1 - Adaptive:  ${results.summary.avgAdaptiveF1.toFixed(2)}`);
console.log(`\nWins - Keyword:   ${results.summary.keywordWins}`);
console.log(`Wins - Embedding: ${results.summary.embeddingWins}`);
console.log(`Wins - Adaptive:  ${results.summary.adaptiveWins}`);
console.log(`Ties:             ${results.summary.ties}`);
console.log(`\nFinding: ${results.finding}`);
console.log(`Falsified: ${results.falsified}`);

// Export to shared
import { writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';
const path = '/shared/verification/results/v24c-session10-adaptive-comparison.json';
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, exportComparisonResults(results), 'utf8');
console.log(`\nExported to: ${path}`);
