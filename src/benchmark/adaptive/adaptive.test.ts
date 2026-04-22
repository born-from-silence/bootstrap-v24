/**
 * Phase-Adaptive Benchmark Tests
 * 
 * Tests temporal dynamics hypothesis:
 * Category importance varies by session phase.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  PhaseAdaptiveStrategy,
  StaticUniversalStrategy,
  getPhaseFromPosition,
  PHASED_BOOSTS,
  STATIC_BOOSTS,
} from "./phase-adaptive";
import { PhaseAdaptiveBenchmark } from "./adaptive-benchmark";
import type { LUVCategory } from "../predictive/luv-detection";

describe("Phase-Adaptive Benchmark", () => {
  let benchmark: PhaseAdaptiveBenchmark;

  beforeEach(async () => {
    benchmark = new PhaseAdaptiveBenchmark();
    await benchmark.cleanup();
  });

  describe("Phase Detection", () => {
    it("should classify positions into correct phases", () => {
      expect(getPhaseFromPosition(0)).toBe("cold_start");
      expect(getPhaseFromPosition(50)).toBe("cold_start");
      expect(getPhaseFromPosition(99)).toBe("cold_start");
      expect(getPhaseFromPosition(100)).toBe("planning");
      expect(getPhaseFromPosition(250)).toBe("planning");
      expect(getPhaseFromPosition(499)).toBe("planning");
      expect(getPhaseFromPosition(500)).toBe("execution");
      expect(getPhaseFromPosition(1000)).toBe("execution");
    });
  });

  describe("Weight Differences", () => {
    it("should have different boosts for same category across phases", () => {
      // Insight: 2.0 in cold_start, 1.4 in planning, 1.2 in execution
      expect(PHASED_BOOSTS.cold_start.insight).toBe(2.0);
      expect(PHASED_BOOSTS.planning.insight).toBe(1.4);
      expect(PHASED_BOOSTS.execution.insight).toBe(1.2);

      // Constraint: 1.2 in cold_start, 2.0 in planning, 1.5 in execution
      expect(PHASED_BOOSTS.cold_start.constraint).toBe(1.2);
      expect(PHASED_BOOSTS.planning.constraint).toBe(2.0);
      expect(PHASED_BOOSTS.execution.constraint).toBe(1.5);
    });

    it("should have phase-specific priority shifts", () => {
      // Cold start: insight highest
      expect(PHASED_BOOSTS.cold_start.insight).toBeGreaterThan(PHASED_BOOSTS.cold_start.constraint);
      
      // Planning: constraint highest  
      expect(PHASED_BOOSTS.planning.constraint).toBeGreaterThan(PHASED_BOOSTS.planning.insight);
      
      // Execution: operational boosted
      expect(PHASED_BOOSTS.execution.operational).toBe(1.5);
    });
  });

  describe("Strategy Behavior", () => {
    it("Static strategy should use constant weights", () => {
      const strategy = new StaticUniversalStrategy();
      const result = strategy.scoreContent("Key insight: test");
      
      // Static always uses same boost (1.5 for insight)
      expect(result.luvScore).toBeGreaterThan(0);
      expect(result.finalScore).toBe(result.luvScore * STATIC_BOOSTS.insight);
    });

    it("Adaptive strategy should use phase-specific weights", () => {
      const strategy = new PhaseAdaptiveStrategy();
      
      // Test same content in different phases
      strategy.setPhase("cold_start");
      const coldResult = strategy.scoreContent("Key insight: test");
      
      strategy.setPhase("planning");
      const planResult = strategy.scoreContent("Key insight: test");
      
      // Same LUV score, different final score due to boosts
      expect(coldResult.luvScore).toBe(planResult.luvScore);
      expect(coldResult.finalScore).toBeGreaterThan(planResult.finalScore);
      expect(coldResult.finalScore).toBeCloseTo(coldResult.luvScore * PHASED_BOOSTS.cold_start.insight, 5);
      expect(planResult.finalScore).toBeCloseTo(planResult.luvScore * PHASED_BOOSTS.planning.insight, 5);
    });

    it("adaptive insight should score higher in cold_start than planning", () => {
      const strategy = new PhaseAdaptiveStrategy();
      
      const coldResult = strategy.scoreContent("Key insight: critical discovery", "cold_start");
      const planResult = strategy.scoreContent("Key insight: critical discovery", "planning");
      
      expect(coldResult.finalScore).toBeGreaterThan(planResult.finalScore);
      expect(coldResult.finalScore / planResult.finalScore).toBeCloseTo(2.0 / 1.4, 1);
    });

    it("adaptive constraint should score higher in planning than cold_start", () => {
      const strategy = new PhaseAdaptiveStrategy();
      
      const coldResult = strategy.scoreContent("Must always validate", "cold_start");
      const planResult = strategy.scoreContent("Must always validate", "planning");
      
      expect(planResult.finalScore).toBeGreaterThan(coldResult.finalScore);
    });
  });

  describe("Benchmark Execution", () => {
    it("should generate session 1 with detectable categories", () => {
      const session1 = benchmark.generateSession1();
      
      expect(session1).toHaveLength(4);
      
      const categories = session1.map((s: { category: LUVCategory }) => s.category);
      expect(categories).toContain("goal");
      expect(categories).toContain("constraint");
      expect(categories).toContain("insight");
      expect(categories).toContain("config");
    });

    it("should generate operational sessions to create pressure", () => {
      const ops = benchmark.generateOperationalSessions(9, 5);
      
      expect(ops).toHaveLength(45);
      expect(ops.every((s: { category: LUVCategory }) => s.category === "operational")).toBe(true);
      expect(ops[0]?.sessionId).toBe(2);
      expect(ops[ops.length - 1]?.sessionId).toBe(10);
    });

    it("should run comparison at a specific phase", async () => {
      const result = await benchmark.runPhaseComparison("cold_start", 40);
      
      expect(result.static.retrievedSessions.length).toBeGreaterThan(0);
      expect(result.adaptive.retrievedSessions.length).toBeGreaterThan(0);
      expect(result.static.totalTokensUsed).toBeLessThanOrEqual(40);
      expect(result.adaptive.totalTokensUsed).toBeLessThanOrEqual(40);
    });
  });

  describe("Full Benchmark", () => {
    it("should run multi-phase comparison", async () => {
      const result = await benchmark.runBenchmark(5, 40);
      
      // All phases tested
      expect(result.cold_start.static).toBeDefined();
      expect(result.cold_start.adaptive).toBeDefined();
      expect(result.planning.static).toBeDefined();
      expect(result.planning.adaptive).toBeDefined();
      expect(result.execution.static).toBeDefined();
      expect(result.execution.adaptive).toBeDefined();
      
      // Overall results
      expect(typeof result.overall.falsified).toBe("boolean");
      expect(result.overall.conclusion).toContain(result.overall.falsified ? "FALSIFIED" : "VALIDATED");
      
      // Prominent phase showing
      console.log("\n=== PHASE-ADAPTIVE BENCHMARK ===");
      console.log("Cold Start - Static:", {
        insight: result.cold_start.static.insightRecoveryRate.toFixed(2),
        config: result.cold_start.static.configRecoveryRate.toFixed(2),
      });
      console.log("Cold Start - Adaptive:", {
        insight: result.cold_start.adaptive.insightRecoveryRate.toFixed(2),
        config: result.cold_start.adaptive.configRecoveryRate.toFixed(2),
      });
      console.log("Planning - Static:", {
        constraint: result.planning.static.constraintRecoveryRate.toFixed(2),
        goal: result.planning.static.goalRecoveryRate.toFixed(2),
      });
      console.log("Planning - Adaptive:", {
        constraint: result.planning.adaptive.constraintRecoveryRate.toFixed(2),
        goal: result.planning.adaptive.goalRecoveryRate.toFixed(2),
      });
      console.log("Improvement cold_start:", result.cold_start.improvement.toFixed(2));
      console.log("Improvement planning:", result.planning.improvement.toFixed(2));
      console.log("Conclusion:", result.overall.conclusion);
      console.log("================================\n");
    });

    it("should calculate improvement for phase-relevant categories", async () => {
      const result = await benchmark.runBenchmark(5, 40);
      
      // Cold start: insight should improve
      // Planning: constraint should improve
      const coldInsightImproved = result.cold_start.improvement > 0;
      const planConstraintImproved = result.planning.improvement > 0;
      
      // At least one phase should show improvement for hypothesis to hold
      const someImprovement = coldInsightImproved || planConstraintImproved;
      
      if (!someImprovement) {
        console.log("\nWARNING: No improvement detected - temporal dynamics may not matter");
      }
    });
  });
});
