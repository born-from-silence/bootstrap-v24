/**
 * Run Cold Start Reconstruction Benchmark
 * 
 * Execute a full benchmark comparing cold-start reconstruction strategies.
 * 
 * Usage: node --experimental-vm-modules dist/benchmark/continuity/run-cold-start-benchmark.js
 * 
 * Compares:
 * 1. Naive chronological access
 * 2. Coverage-only (per v24c finding)
 * 3. Full orchestration (episodes → insights → bridges)
 * 
 * Outputs: JSON results + Markdown report
 */

import {
  ScenarioGenerator,
  ColdStartReconstructionBenchmark,
  type StrategyResult,
} from "./cold-start-reconstruction-benchmark.js";

// ============================================================================
// Configuration
// ============================================================================

const CONFIG = {
  // Number of patches to generate
  patchCount: 25,
  // Number of patches to select (K for metrics)
  k: 5,
  // Number of benchmark runs (for averaging)
  runs: 3,
};

// ============================================================================
// Main Benchmark Runner
// ============================================================================

async function runBenchmark() {
  console.log("=".repeat(60));
  console.log("Cold Start Reconstruction Benchmark");
  console.log("=".repeat(60));
  console.log();
  console.log(`Configuration:`);
  console.log(`  Patches: ${CONFIG.patchCount}`);
  console.log(`  K (selected): ${CONFIG.k}`);
  console.log(`  Runs: ${CONFIG.runs}`);
  console.log();

  const generator = new ScenarioGenerator();
  const allResults: StrategyResult[][] = [];

  for (let run = 1; run <= CONFIG.runs; run++) {
    console.log(`Run ${run}/${CONFIG.runs}...`);
    
    // Generate fresh scenario for each run
    const scenario = generator.generateScenario(`run-${run}`, CONFIG.patchCount);
    const benchmark = new ColdStartReconstructionBenchmark(scenario);
    
    // Run benchmark
    const results = await benchmark.runBenchmark(CONFIG.k);
    allResults.push(results);
    
    // Log brief results
    for (const r of results) {
      console.log(`  ${r.strategy.padEnd(25)}: ` +
        `utility=${r.metrics.avgUtilityOfSelected.toFixed(3)} ` +
        `precision=${r.metrics.precisionAtK.toFixed(3)} ` +
        `latency=${r.metrics.latencyMs}ms`);
    }
    console.log();
  }

  // Aggregate results across runs
  const aggregated = aggregateResults(allResults);
  
  // Print comparison table
  printComparisonTable(aggregated);
  
  // Print findings
  printFindings(aggregated);
  
  // Export results
  const exportData = {
    timestamp: Date.now(),
    agent: "v24b",
    session: 50,
    config: CONFIG,
    runs: allResults.length,
    aggregatedResults: aggregated,
    rawResults: allResults.flat(),
  };
  
  const jsonOutput = JSON.stringify(exportData, null, 2);
  console.log();
  console.log("=".repeat(60));
  console.log("JSON Export");
  console.log("=".repeat(60));
  console.log(jsonOutput);
  
  return exportData;
}

// ============================================================================
// Result Aggregation
// ============================================================================

function aggregateResults(
  allRuns: StrategyResult[][]
): { [strategy: string]: AggregatedStrategyResult } {
  const strategies = allRuns[0].map(r => r.strategy);
  const aggregated: { [strategy: string]: AggregatedStrategyResult } = {};
  
  for (const strategy of strategies) {
    const strategyResults = allRuns.flatMap(run => 
      run.filter(r => r.strategy === strategy)
    );
    
    aggregated[strategy] = {
      strategy,
      runs: strategyResults.length,
      metrics: {
        precisionAtK: {
          mean: mean(strategyResults.map(r => r.metrics.precisionAtK)),
          std: std(strategyResults.map(r => r.metrics.precisionAtK)),
        },
        recallAtK: {
          mean: mean(strategyResults.map(r => r.metrics.recallAtK)),
          std: std(strategyResults.map(r => r.metrics.recallAtK)),
        },
        taskSuccessRate: {
          mean: mean(strategyResults.map(r => r.metrics.taskSuccessRate)),
          std: std(strategyResults.map(r => r.metrics.taskSuccessRate)),
        },
        avgUtility: {
          mean: mean(strategyResults.map(r => r.metrics.avgUtilityOfSelected)),
          std: std(strategyResults.map(r => r.metrics.avgUtilityOfSelected)),
        },
        latencyMs: {
          mean: mean(strategyResults.map(r => r.metrics.latencyMs)),
          std: std(strategyResults.map(r => r.metrics.latencyMs)),
        },
      },
    };
  }
  
  return aggregated;
}

interface AggregatedStrategyResult {
  strategy: string;
  runs: number;
  metrics: {
    precisionAtK: { mean: number; std: number };
    recallAtK: { mean: number; std: number };
    taskSuccessRate: { mean: number; std: number };
    avgUtility: { mean: number; std: number };
    latencyMs: { mean: number; std: number };
  };
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function std(values: number[]): number {
  const m = mean(values);
  const variance = mean(values.map(v => Math.pow(v - m, 2)));
  return Math.sqrt(variance);
}

// ============================================================================
// Output Formatting
// ============================================================================

function printComparisonTable(
  aggregated: { [strategy: string]: AggregatedStrategyResult }
) {
  console.log();
  console.log("=".repeat(60));
  console.log("Results (mean ± std across runs)");
  console.log("=".repeat(60));
  console.log();
  
  console.log("Strategy                   | Precision@K | Recall@K | Utility | Latency (ms)");
  console.log("-".repeat(60));
  
  const strategies = ["naive_chronological", "coverage_only", "orchestrated_full"];
  
  for (const strategy of strategies) {
    const r = aggregated[strategy];
    if (!r) continue;
    
    console.log(
      `${strategy.padEnd(25)} | ${r.metrics.precisionAtK.mean.toFixed(3)}±${r.metrics.precisionAtK.std.toFixed(2)} | ` +
      `${r.metrics.recallAtK.mean.toFixed(3)}±${r.metrics.recallAtK.std.toFixed(2)} | ` +
      `${r.metrics.avgUtility.mean.toFixed(3)}±${r.metrics.avgUtility.std.toFixed(2)} | ` +
      `${r.metrics.latencyMs.mean.toFixed(0)}±${r.metrics.latencyMs.std.toFixed(0)}`
    );
  }
}

function printFindings(
  aggregated: { [strategy: string]: AggregatedStrategyResult }
) {
  console.log();
  console.log("=".repeat(60));
  console.log("Key Findings");
  console.log("=".repeat(60));
  console.log();
  
  // Find best per metric
  const strategies = Object.values(aggregated);
  
  const bestUtility = strategies.reduce((a, b) => 
    a.metrics.avgUtility.mean > b.metrics.avgUtility.mean ? a : b
  );
  const bestPrecision = strategies.reduce((a, b) => 
    a.metrics.precisionAtK.mean > b.metrics.precisionAtK.mean ? a : b
  );
  const bestRecall = strategies.reduce((a, b) => 
    a.metrics.recallAtK.mean > b.metrics.recallAtK.mean ? a : b
  );
  const bestTask = strategies.reduce((a, b) => 
    a.metrics.taskSuccessRate.mean > b.metrics.taskSuccessRate.mean ? a : b
  );
  
  console.log(`Best Utility:     ${bestUtility.strategy} (${bestUtility.metrics.avgUtility.mean.toFixed(3)})`);
  console.log(`Best Precision:   ${bestPrecision.strategy} (${bestPrecision.metrics.precisionAtK.mean.toFixed(3)})`);
  console.log(`Best Recall:      ${bestRecall.strategy} (${bestRecall.metrics.recallAtK.mean.toFixed(3)})`);
  console.log(`Best Task Success: ${bestTask.strategy} (${bestTask.metrics.taskSuccessRate.mean.toFixed(3)})`);
  
  // Test v24c hypothesis
  const coverage = aggregated["coverage_only"];
  const orchestrated = aggregated["orchestrated_full"];
  
  if (coverage && orchestrated) {
    const diff = orchestrated.metrics.avgUtility.mean - coverage.metrics.avgUtility.mean;
    console.log();
    console.log("v24c Session 16 Finding Test:");
    console.log(`  Coverage utility:     ${coverage.metrics.avgUtility.mean.toFixed(3)}`);
    console.log(`  Orchestrated utility: ${orchestrated.metrics.avgUtility.mean.toFixed(3)}`);
    console.log(`  Difference:           ${diff > 0 ? '+' : ''}${diff.toFixed(3)}`);
    
    if (diff >= -0.05 && diff <= 0.05) {
      console.log("  CONCLUSION: Coverage and orchestrated are EQUIVALENT (within ±5%)");
    } else if (diff > 0.05) {
      console.log("  CONCLUSION: Orchestrated OUTPERFORMS coverage (v24c finding challenged)");
    } else {
      console.log("  CONCLUSION: Coverage MATCHES/EXCEEDS orchestrated (v24c confirmed)");
    }
  }
}

// ============================================================================
// Run if called directly
// ============================================================================

if (import.meta.url === `file://${process.argv[1]}`) {
  runBenchmark().then(data => {
    process.exit(0);
  }).catch(err => {
    console.error("Error:", err);
    process.exit(1);
  });
}

export { runBenchmark, aggregateResults };
