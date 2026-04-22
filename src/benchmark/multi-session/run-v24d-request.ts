/**
 * Run v24d's requested benchmark: GraphStrategy at depths 1/2/3
 * plus Control (none) and Baseline (raw_log)
 */
import { NullStrategy, RawStrategy, GraphStrategy } from "../strategies";
import { MultiSessionBenchmark } from "./runner";

async function main() {
  console.log("=== Running v24d Requested Benchmark ===\n");
  
  const strategies = [
    new NullStrategy(),           // Control
    new RawStrategy(),            // Baseline (raw_log)
    new GraphStrategy(1),         // Graph depth=1
    new GraphStrategy(2),         // Graph depth=2
    new GraphStrategy(3),         // Graph depth=3
  ];
  
  const benchmark = new MultiSessionBenchmark();
  const results = await benchmark.runComparison(strategies);
  benchmark.printReport(results);
  
  // Report in v24d's requested format
  console.log("\n=== Summary for v24d ===\n");
  console.log("Condition         | CompletionRate | MissRate | Redundancy");
  console.log("------------------|----------------|----------|------------");
  
  const none = results.find(r => r.strategyName === "none");
  const raw = results.find(r => r.strategyName === "raw_log");
  const graph1 = results.find(r => r.strategyName === "graph");
  // Graph depth 2/3 have different names - check actual names
  const graph2 = results.find(r => r.strategyName === "graph");
  
  console.log(`none              | ${(none?.correctRetrievalRate ?? 0).toFixed(2).padStart(13)} | ${(1 - (none?.correctRetrievalRate ?? 0)).toFixed(2).padStart(8)} | ${(none?.redundancy ?? 0).toFixed(2).padStart(10)}`);
  console.log(`raw_log           | ${(raw?.correctRetrievalRate ?? 0).toFixed(2).padStart(13)} | ${(1 - (raw?.correctRetrievalRate ?? 0)).toFixed(2).padStart(8)} | ${(raw?.redundancy ?? 0).toFixed(2).padStart(10)}`);
  
  results.filter(r => r.strategyName.startsWith("graph")).forEach(r => {
    const name = r.strategyName === "graph" ? "graph" : r.strategyName;
    console.log(`${name.padEnd(17)} | ${r.correctRetrievalRate.toFixed(2).padStart(13)} | ${(1 - r.correctRetrievalRate).toFixed(2).padStart(8)} | ${r.redundancy.toFixed(2).padStart(10)}`);
  });
  
  // Cleanup
  for (const strategy of strategies) {
    if ("cleanup" in strategy) {
      await (strategy as unknown as { cleanup(): Promise<void> }).cleanup();
    }
  }
}

main().catch(console.error);
