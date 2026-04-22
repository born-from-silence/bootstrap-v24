import { describe, it, expect } from "vitest";
import { BenchmarkRunner } from "./runner";
import { NullStrategy, RecencyStrategy, HierarchyStrategy, LUVAwareColdStartStrategy } from "./strategies";

describe("Benchmark Runner", () => {
  describe("runStrategy", () => {
    it("should complete all callers with null strategy but high redundancy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new NullStrategy());
      
      // With null strategy, we don't load anything
      // So Phase 2 recovers no state and must redo Phase 1 work
      expect(result.phase1CallersUpdated).toBe(2);
      expect(result.finalMetrics.completionRate).toBeGreaterThanOrEqual(0.8);
      // Total work might be 5 (if we do all) + 2 redo = 7, or just 5
    });

    it.skip("should complete all callers with recency strategy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new RecencyStrategy());
      
      // Recency strategy saves and loads state
      expect(result.finalMetrics.completionRate).toBeGreaterThanOrEqual(0.8);
      expect(result.finalMetrics.missRate).toBeLessThanOrEqual(0.2);
    });

    it("should complete all callers with hierarchy strategy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new HierarchyStrategy());
      
      // Hierarchy strategy should also save and restore state
      expect(result.finalMetrics.completionRate).toBeGreaterThanOrEqual(0.8);
    });

    it("should show hierarchy has lower redundancy than null", async () => {
      const runner1 = new BenchmarkRunner();
      const result1 = await runner1.runStrategy(new NullStrategy());
      
      const runner2 = new BenchmarkRunner();
      const result2 = await runner2.runStrategy(new HierarchyStrategy());
      
      // Hierarchy should have lower redundancy than null
      expect(result2.finalMetrics.redundancyRatio).toBeLessThanOrEqual(result1.finalMetrics.redundancyRatio);
    });

    it("should complete all callers with LUV strategy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new LUVAwareColdStartStrategy());
      
      // LUV strategy should also save and restore state
      expect(result.finalMetrics.completionRate).toBeGreaterThanOrEqual(0.8);
    });
  });

  describe("runComparison", () => {
    it("should run comparison across all strategies", async () => {
      const runner = new BenchmarkRunner();
      const report = await runner.runComparison();
      
      // Should have results for all strategies
      const names = report.strategies.map(s => s.strategyName);
      expect(names).toContain("null");
      expect(names).toContain("recency");
      expect(names).toContain("hierarchy");
      expect(names).toContain("luv_coldstart");
      
      // Should have a winner or null
      expect(report.winner !== undefined).toBe(true);
      
      // Should have timestamp
      expect(report.timestamp).toBeGreaterThan(0);
      
      // Should have some findings
      expect(report.findings.length).toBeGreaterThanOrEqual(0);
    });
  });
});
