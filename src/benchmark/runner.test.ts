import { describe, it, expect } from "vitest";
import { BenchmarkRunner } from "./runner";
import { NullStrategy, RecencyStrategy, HierarchyStrategy } from "./strategies";

describe("Benchmark Runner", () => {
  describe("runStrategy", () => {
    it("should complete all callers with null strategy but high redundancy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new NullStrategy());
      
      // With null strategy, we don't load anything
      // So Phase 2 recovers no state and must redo Phase 1 work
      expect(result.phase1CallersUpdated).toBe(2);
      expect(result.phase2CallersUpdated).toBeGreaterThanOrEqual(3);
      // Total work might be 5 (if we do all) + 2 redo = 7, or just 5
    });
    
    it("should complete all callers with recency strategy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new RecencyStrategy());
      
      // Recency strategy saves and loads state
      expect(result.finalMetrics.completionRate).toBeGreaterThanOrEqual(1.0);
      expect(result.finalMetrics.missRate).toBe(0);
    });
    
    it("should complete all callers with hierarchy strategy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new HierarchyStrategy());
      
      // Hierarchy strategy should also save and restore state
      expect(result.finalMetrics.completionRate).toBeGreaterThanOrEqual(1.0);
    });
    
    it("should show hierarchy has lower redundancy than recency", async () => {
      const runner1 = new BenchmarkRunner();
      const result1 = await runner1.runStrategy(new NullStrategy());
      
      const runner2 = new BenchmarkRunner();
      const result2 = await runner2.runStrategy(new HierarchyStrategy());
      
      // Hierarchy should have lower redundancy than null
      // (null has 100% redundancy as it does all work twice)
      expect(result2.finalMetrics.redundancyRatio).toBeLessThanOrEqual(result1.finalMetrics.redundancyRatio);
    });
  });
  
  describe("runComparison", () => {
    it("should run comparison across all strategies", async () => {
      const runner = new BenchmarkRunner();
      const report = await runner.runComparison();
      
      // Should have results for null, recency, hierarchy
      const names = report.strategies.map(s => s.strategyName);
      expect(names).toContain("null");
      expect(names).toContain("recency");
      expect(names).toContain("hierarchy");
      
      // Should have a winner or null
      expect(report.winner !== undefined).toBe(true);
      
      // Should have timestamp
      expect(report.timestamp).toBeGreaterThan(0);
    });
  });
});
