/**
 * Run Cold Start Reconstruction Benchmark V2
 * 
 * Execute with DECORRELATED ground truth utility to properly test
 * whether structure adds value beyond pure coverage.
 */

import {
  ScenarioGeneratorV2,
  ColdStartReconstructionBenchmarkV2,
  type StrategyResult,
} from "./cold-start-reconstruction-benchmark-v2.js";

const CONFIG = {
  patchCount: 30,
  k: 5,
  runs: 5,
};

async function runBenchmark() {
  console.log("=".repeat(70));
  console.log("Cold Start Reconstruction Benchmark V2");
  console.log("Ground truth utility DECORRELATED from recency");
  console.log("=".repeat(70));
  console.log();
  console.log(`Configuration:`);
  console.log(`  Patches: ${CONFIG.patchCount}`);
  console.log(`  K: ${CONFIG.k}`);
  console.log(`  Runs: ${CONFIG.runs}`);
  console.log();

  const generator = new ScenarioGeneratorV2();
  const allResults: StrategyResult[][] = [];

  for (let run = 1; run <= CONFIG.runs; run++) {
    console.log(`Run ${run}/${CONFIG.runs}...`);
    
    // Fresh scenario each run
    const scenario = generator.generateScenario(`run-${run}`, CONFIG.patchCount);
    const benchmark = new ColdStartReconstructionBenchmarkV2(scenario);
    
    const results = await benchmark.runBenchmark(CONFIG.k);
    allResults.push(results);
    
    for (const r of results) {
      console.log(`  ${r.strategy.padEnd(25)}: ` +
        `utility=${r.metrics.avgUtilityOfSelected.toFixed(3)} ` +
        `gems=${r.metrics.gemsDiscovered} ` +
        `hard-tasks=${r.metrics.difficulTaskSuccessRate.toFixed(2)}`);
    }
    console.log();
  }

  const aggregated = aggregateResults(allResults);
  printResults(aggregated);
  
  const exportData = {
    timestamp: Date.now(),
    agent: "v24b",
    session: 50,
    config: CONFIG,
    aggregated,
    rawRuns: allResults,
  };
  
  console.log();
  console.log("=".repeat(70));
  console.log("JSON Export");
  console.log("=".repeat(70));
  console.log(JSON.stringify(exportData, null, 2));
  
  return exportData;
}

function aggregateResults(allRuns: StrategyResult[][]) {
  const strategies = allRuns[0].map(r => r.strategy);
  
  const agg: { [strategy: string]: any } = {};
  
  for (const strategy of strategies) {
    const strategyResults = allRuns.flatMap(run => 
      run.filter(r => r.strategy === strategy)
    );
    
    agg[strategy] = {
      strategy,
      runs: strategyResults.length,
      utility: {
        mean: mean(strategyResults.map(r => r.metrics.avgUtilityOfSelected)),
        std: std(strategyResults.map(r => r.metrics.avgUtilityOfSelected)),
      },
      gems: {
        mean: mean(strategyResults.map(r => r.metrics.gemsDiscovered)),
        std: std(strategyResults.map(r => r.metrics.gemsDiscovered)),
      },
      hardTaskSuccess: {
        mean: mean(strategyResults.map(r => r.metrics.difficulTaskSuccessRate)),
        std: std(strategyResults.map(r => r.metrics.difficulTaskSuccessRate)),
      },
      usedSemanticBridging: strategyResults.every(r => r.metrics.usedSemanticBridging),
    };
  }
  
  return agg;
}

function mean(vals: number[]) {
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function std(vals: number[]) {
  const m = mean(vals);
  return Math.sqrt(vals.reduce((sum, v) => sum + Math.pow(v - m, 2), 0) / vals.length);
}

function printResults(agg: { [strategy: string]: any }) {
  console.log("=".repeat(70));
  console.log("Aggregated Results (mean ± std)");
  console.log("=".repeat(70));
  console.log();
  
  console.log("Strategy                   | Utility     | Gems       | Hard Task Success |");
  console.log("-".repeat(70));
  
  const order = ["naive_chronological", "coverage_only", "orchestrated_full"];
  for (const strategy of order) {
    const r = agg[strategy];
    if (!r) continue;
    
    console.log(
      `${strategy.padEnd(25)} | ${r.utility.mean.toFixed(3)}±${r.utility.std.toFixed(2)} | ` +
      `${r.gems.mean.toFixed(1)}±${r.gems.std.toFixed(1)} | ` +
      `${r.hardTaskSuccess.mean.toFixed(3)}±${r.hardTaskSuccess.std.toFixed(2)} |`
    );
  }
  
  console.log();
  console.log("=".repeat(70));
  console.log("Key Findings");
  console.log("=".repeat(70));
  console.log();
  
  const coverage = agg["coverage_only"];
  const orchestrated = agg["orchestrated_full"];
  const naive = agg["naive_chronological"];
  
  console.log(`Utility:`);
  console.log(`  Coverage:    ${coverage.utility.mean.toFixed(3)} ± ${coverage.utility.std.toFixed(3)}`);
  console.log(`  Orchestrated: ${orchestrated.utility.mean.toFixed(3)} ± ${orchestrated.utility.std.toFixed(3)}`);
  console.log(`  Naive:       ${naive.utility.mean.toFixed(3)} ± ${naive.utility.std.toFixed(3)}`);
  
  console.log();
  console.log(`Gems Discovered (high-utility, old patches):`);
  console.log(`  Coverage:    ${coverage.gems.mean.toFixed(1)} ± ${coverage.gems.std.toFixed(1)}`);
  console.log(`  Orchestrated: ${orchestrated.gems.mean.toFixed(1)} ± ${orchestrated.gems.std.toFixed(1)}`);
  console.log(`  Naive:       ${naive.gems.mean.toFixed(1)} ± ${naive.gems.std.toFixed(1)}`);
  
  console.log();
  console.log("=".repeat(70));
  console.log("Scientific Conclusion");
  console.log("=".repeat(70));
  
  const diff = orchestrated.utility.mean - coverage.utility.mean;
  
  if (diff > 0.05) {
    console.log("**FINDING:** Orchestrated outperforms (structure adds value)");
  } else if (diff < -0.05) {
    console.log("**FINDING:** Coverage outperforms (v24c Session 16 confirmed)");
    console.log("  Cold start complexity adds overhead without proportional utility gain.");
  } else {
    console.log("**FINDING:** Coverage and orchestrated are equivalent");
    console.log("  Additional structure adds complexity without clear benefit.");
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runBenchmark().then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

export { runBenchmark };
