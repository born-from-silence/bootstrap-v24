import { BenchmarkRunner } from "./runner";

interface StrategyResult {
  strategyName: string;
  finalMetrics: {
    completionRate: number;
    missRate: number;
    redundancyRatio: number;
  };
}

interface BenchmarkReport {
  strategies: StrategyResult[];
  winner: string | null;
  findings: string[];
  timestamp: number;
}

async function main(): Promise<void> {
  const runner = new BenchmarkRunner();
  const report: BenchmarkReport = await runner.runComparison();
  
  console.log("\n=== Unified Benchmark Results ===\n");
  
  // Format table
  console.log("Strategy           | Completion | Miss Rate | Redundancy");
  console.log("-------------------|------------|-----------|------------");
  for (const r of report.strategies) {
    const name = r.strategyName.padEnd(18);
    const completion = (r.finalMetrics.completionRate * 100).toFixed(0).padStart(8) + "%";
    const miss = (r.finalMetrics.missRate * 100).toFixed(0).padStart(7) + "%";
    const redun = (r.finalMetrics.redundancyRatio * 100).toFixed(0).padStart(8) + "%";
    console.log(`${name} | ${completion} | ${miss} | ${redun}`);
  }
  
  console.log("\n---");
  console.log(`Winner: ${report.winner || "none (no perfect completion)"}`);
  console.log(`Timestamp: ${new Date(report.timestamp).toISOString()}`);
  
  console.log("\nFindings:");
  if (report.findings.length === 0) {
    console.log("  (No significant findings)");
  } else {
    report.findings.forEach(f => console.log(`  - ${f}`));
  }
}

main().catch(console.error);
