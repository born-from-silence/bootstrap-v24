/**
 * Tests for Comparison Benchmark
 */
import { describe, it, expect } from "vitest";
import { runComparison, printComparisonReport } from "./comparison-benchmark";

describe("Comparison Benchmark", () => {
  it("should run comparison for all strategies", async () => {
    const results = await runComparison();
    
    // Should have results for each strategy
    expect(results.length).toBeGreaterThanOrEqual(4); // At least 4 strategies
    
    // Each result should have required fields
    for (const r of results) {
      expect(r.strategyName).toBeDefined();
      expect(r.retrievalCorrect).toBeGreaterThanOrEqual(0);
      expect(r.retrievalCorrect).toBeLessThanOrEqual(1);
      // redundancyReduction can be negative if memory performs worse
      expect(typeof r.redundancyReduction).toBe('number');
    }
  });
  
  it("should show difference between retrieval and continuity", async () => {
    const results = await runComparison();
    
    // Find hierarchy (should have good retrieval)
    const hierarchy = results.find(r => r.strategyName === "hierarchy");
    
    if (hierarchy) {
      console.log("Hierarchy results:", {
        retrieval: hierarchy.retrievalCorrect,
        continuity: hierarchy.redundancyReduction,
      });
    }
  });
  
  it("should print report without error", async () => {
    const results = await runComparison();
    expect(() => printComparisonReport(results)).not.toThrow();
  });
});
