/**
 * Forgetting Benchmark Runner
 * 
 * Compares pruning strategies across scenarios.
 * Hypothesis: Utilization-aware strategies outperform age-based strategies.
 */

import { scenarios } from "./scenarios";
import { strategies } from "./strategies";
import { runSimulation } from "./simulation";
import type { SimulationResult, MemoryTrace } from "./types";

export interface BenchmarkResult {
  scenario: string;
  runs: RunResult[];
}

export interface RunResult {
  strategy: string;
  result: SimulationResult;
}

export function runBenchmark(capacity: number = 800): BenchmarkResult[] {
  const results: BenchmarkResult[] = [];
  
  const scenarioList = [
    { name: "gradual-discovery", fn: scenarios.gradualDiscovery },
    { name: "early-insights", fn: scenarios.earlyInsightsLateApplication },
    { name: "insight-obsolescence", fn: scenarios.insightObsolescence },
  ];
  
  for (const { name, fn } of scenarioList) {
    console.log(`\n=== Running: ${name} ===`);
    const task = fn();
    const runs: RunResult[] = [];
    
    for (const strategy of strategies) {
      const result = runSimulation(task, strategy, capacity);
      runs.push({ strategy: strategy.name, result });
      
      console.log(`\n${strategy.name}:`);
      console.log(`  Completion rate: ${(result.taskCompletionRate * 100).toFixed(1)}%`);
      console.log(`  Valuable lost: ${result.valuableMemoriesLost}`);
      console.log(`  Noise retained: ${result.noiseRetained}`);
      console.log(`  Tokens pruned: ${result.tokensPruned}`);
    }
    
    results.push({ scenario: name, runs });
  }
  
  return results;
}

export function summarizeResults(results: BenchmarkResult[]): string {
  const lines: string[] = [];
  lines.push("\n" + "=".repeat(60));
  lines.push("FORGETTING BENCHMARK SUMMARY");
  lines.push("=".repeat(60));
  
  for (const scenario of results) {
    lines.push(`\nScenario: ${scenario.scenario}`);
    lines.push("-".repeat(40));
    
    // Sort by completion rate descending
    const sorted = [...scenario.runs].sort(
      (a, b) => b.result.taskCompletionRate - a.result.taskCompletionRate
    );
    
    for (const run of sorted) {
      const r = run.result;
      lines.push(
        `${run.strategy.padEnd(15)} completion=${(r.taskCompletionRate * 100).toFixed(0)}% ` +
        `lost=${r.valuableMemoriesLost} noise=${r.noiseRetained}`
      );
    }
  }
  
  return lines.join("\n");
}

// If run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const results = runBenchmark();
  console.log(summarizeResults(results));
}
