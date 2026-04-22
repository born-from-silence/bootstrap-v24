import { describe, it, expect } from "vitest";
import { DeadEndAvoidanceBenchmark } from "./dead-end-avoidance";
import { SaliencyStrategy } from "../strategies/saliency";
import { RecencyStrategy } from "../strategies/recency";

describe("Reasoning Continuity - Dead End Avoidance", () => {
  it("runs dead end avoidance benchmark for saliency", async () => {
    const benchmark = new DeadEndAvoidanceBenchmark();
    const strategy = new SaliencyStrategy();
    
    try {
      const result = await benchmark.run(strategy);
      
      console.log(`\nSaliency result:`);
      console.log(`  Strategy: ${result.strategyName}`);
      console.log(`  Steps: ${result.memorySteps} (naive: ${result.naiveSteps})`);
      console.log(`  Redundancy reduction: ${(result.redundancyReduction * 100).toFixed(0)}%`);
      
      // Basic sanity checks
      expect(result.memorySteps).toBeGreaterThan(0);
      expect(result.naiveSteps).toBeGreaterThan(0);
      expect(result.totalInsights).toBeGreaterThan(0);
    } finally {
      await strategy.cleanup();
    }
  });

  it("runs dead end avoidance benchmark for recency", async () => {
    const benchmark = new DeadEndAvoidanceBenchmark();
    const strategy = new RecencyStrategy();
    
    try {
      const result = await benchmark.run(strategy);
      
      console.log(`\nRecency result:`);
      console.log(`  Strategy: ${result.strategyName}`);
      console.log(`  Steps: ${result.memorySteps} (naive: ${result.naiveSteps})`);
      console.log(`  Insights re-used: ${result.insightsReused}/${result.totalInsights}`);
      
      // Recency cannot preserve insights (doesn't store structured metadata)
      expect(result.insightsReused).toBe(0);
    } finally {
      await strategy.cleanup();
    }
  });
});
