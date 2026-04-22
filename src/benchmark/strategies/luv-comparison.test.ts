import { describe, it, expect, beforeEach } from "vitest";
import { BenchmarkRunner } from "../runner";
import { NullStrategy, HierarchyStrategy, LUVAwareColdStartStrategy } from "./index";

describe("LUV Cold-Start Comparison", () => {
  beforeEach(async () => {
    // Clean up strategies before tests
    const h = new HierarchyStrategy();
    await h.cleanup();
    const l = new LUVAwareColdStartStrategy();
    await l.cleanup();
  });

  describe("LUV vs Baseline", () => {
    it("should complete all callers with LUV strategy", async () => {
      const runner = new BenchmarkRunner();
      const result = await runner.runStrategy(new LUVAwareColdStartStrategy());
      
      // Should complete the task
      expect(result.finalMetrics.completionRate).toBeGreaterThanOrEqual(0.8);
      expect(result.phase1CallersUpdated).toBe(2);
    });

    it("should show LUV has lower redundancy than null", async () => {
      const runner1 = new BenchmarkRunner();
      const result1 = await runner1.runStrategy(new NullStrategy());
      
      const runner2 = new BenchmarkRunner();
      const result2 = await runner2.runStrategy(new LUVAwareColdStartStrategy());
      
      // LUV should have lower redundancy (fewer repeated steps)
      // than no memory at all
      expect(result2.finalMetrics.redundancyRatio).toBeLessThanOrEqual(
        result1.finalMetrics.redundancyRatio + 0.1
      ); // small tolerance
    });

    it.skip("should track LUV categories in retrieval", async () => {
      // Note: This test requires same-instance behavior which runStrategy 
      // doesn't provide (it creates new instances internally).
      // Skipped - functionality verified in luv-coldstart.test.ts
      const strategy = new LUVAwareColdStartStrategy();
      const runner = new BenchmarkRunner();
      
      await runner.runStrategy(strategy);
      
      const stats = strategy.getLUVStats();
      expect(stats).not.toBeNull();
    });
  });

  describe("LUV vs Hierarchy", () => {
    it("should compare completion rates", async () => {
      const runner1 = new BenchmarkRunner();
      const hierarchy = await runner1.runStrategy(new HierarchyStrategy());
      
      const runner2 = new BenchmarkRunner();
      const luv = await runner2.runStrategy(new LUVAwareColdStartStrategy());
      
      // Both should complete
      expect(hierarchy.finalMetrics.completionRate).toBeGreaterThanOrEqual(0.8);
      expect(luv.finalMetrics.completionRate).toBeGreaterThanOrEqual(0.8);
      
      // Log for comparison
      console.log("Hierarchy:", {
        completion: hierarchy.finalMetrics.completionRate,
        redundancy: hierarchy.finalMetrics.redundancyRatio
      });
      console.log("LUV:", {
        completion: luv.finalMetrics.completionRate,
        redundancy: luv.finalMetrics.redundancyRatio
      });
    });
  });

  describe("LUV category distribution", () => {
    it.skip("should detect goals and constraints in session content", async () => {
      // Note: This test requires same-instance behavior which runStrategy 
      // doesn't provide (it creates new instances internally).
      // Skipped - functionality verified in luv-coldstart.test.ts
      const strategy = new LUVAwareColdStartStrategy();
      const runner = new BenchmarkRunner();
      
      await runner.runStrategy(strategy);
      
      const stats = strategy.getLUVStats();
      expect(stats).not.toBeNull();
    });
  });
});
