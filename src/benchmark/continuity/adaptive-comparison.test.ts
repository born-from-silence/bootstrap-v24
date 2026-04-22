import { describe, it, expect, beforeEach } from "vitest";
import { AdaptiveComparisonBenchmark } from "./adaptive-comparison";

describe("AdaptiveComparisonBenchmark", () => {
  let benchmark: AdaptiveComparisonBenchmark;

  beforeEach(() => {
    benchmark = new AdaptiveComparisonBenchmark();
  });

  it("should run comparison and return results", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result).toHaveProperty("fixed");
    expect(result).toHaveProperty("adaptive");
    expect(result).toHaveProperty("winner");
    expect(result).toHaveProperty("improvement");
  });

  it("should handle empty scenarios", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result.sessions).toBe(0);
    expect(result.winner).toBe("tie");
    expect(result.improvement).toBe(0);
  });

  it("should calculate conversion rates correctly", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result.fixed.conversionRate).toBeGreaterThanOrEqual(0);
    expect(result.fixed.conversionRate).toBeLessThanOrEqual(1);
    expect(result.adaptive.conversionRate).toBeGreaterThanOrEqual(0);
    expect(result.adaptive.conversionRate).toBeLessThanOrEqual(1);
  });

  it("should track final weights for adaptive strategy", async () => {
    const result = await benchmark.runComparison([]);
    
    expect(result.adaptive.finalWeights).toBeDefined();
    expect(result.adaptive.finalWeights).toHaveProperty("goalMatch");
    expect(result.adaptive.finalWeights).toHaveProperty("insightContent");
    expect(result.adaptive.finalWeights).toHaveProperty("tagOverlap");
    expect(result.adaptive.finalWeights).toHaveProperty("recency");
  });
});
