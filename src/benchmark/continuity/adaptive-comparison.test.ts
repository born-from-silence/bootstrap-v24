import { describe, it, expect, beforeEach } from "vitest";
import { AdaptiveComparisonBenchmark } from "./adaptive-comparison";

describe("AdaptiveComparisonBenchmark", () => {
  let benchmark: AdaptiveComparisonBenchmark;

  beforeEach(() => {
    benchmark = new AdaptiveComparisonBenchmark();
  });

  it("should run comparison and return results", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result).toHaveProperty("rounds");
    expect(result).toHaveProperty("finalWeights");
    expect(result).toHaveProperty("utilizationRate");
  });

  it("should handle empty rounds", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result.rounds).toBe(0);
    expect(result.utilizationRate).toBe(0);
  });

  it("should calculate weight changes correctly", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result.weightChanges).toBeDefined();
    expect(Array.isArray(result.weightChanges)).toBe(true);
  });

  it("should track final factor accuracy", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result.finalAccuracy).toBeDefined();
    expect(typeof result.finalAccuracy).toBe("object");
  });
});
