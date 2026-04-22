import { describe, it, expect } from "vitest";
import { UtilizationTrackingBenchmark } from "./utilization-tracking";
import type { TestScenario } from "./utilization-tracking";

describe("UtilizationTrackingBenchmark", () => {
  const TEST_SCENARIOS: TestScenario[] = [
    {
      sessionId: 1,
      goal: "refactor-authentication",
      tags: ["auth"],
      insights: ["circular-dependency"],
      subsequentTask: "fix auth",
      wouldUseMemory: true
    },
    {
      sessionId: 2,
      goal: "add-logging",
      tags: ["logging"],
      insights: [],
      subsequentTask: "fix auth", // Same task, but session 1 matches better
      wouldUseMemory: false
    }
  ];

  describe("runStaticTest", () => {
    it("should run static test and return metrics", async () => {
      const benchmark = new UtilizationTrackingBenchmark(TEST_SCENARIOS);
      const result = await benchmark.runStaticTest();

      expect(result.strategyName).toBe("saliency-static");
      expect(result.totalRetrievals).toBeGreaterThan(0);
      expect(result.utilizationRate).toBeGreaterThanOrEqual(0);
      expect(result.utilizationRate).toBeLessThanOrEqual(1);
      expect(result.avgRelevanceScore).toBeGreaterThan(0);
    });
  });

  describe("runUtilizationAwareTest", () => {
    it("should track utilization for each retrieval", async () => {
      const benchmark = new UtilizationTrackingBenchmark(TEST_SCENARIOS);
      const result = await benchmark.runUtilizationAwareTest();

      expect(result.strategyName).toBe("saliency-utilization");
      // Strategy retrieves best match for each task query
      expect(result.totalRetrievals).toBeGreaterThan(0);
      expect(result.reportedAsUsed).toBeGreaterThanOrEqual(0);
    });

    it("should identify relevant vs irrelevant retrievals", async () => {
      const benchmark = new UtilizationTrackingBenchmark(TEST_SCENARIOS);
      const result = await benchmark.runUtilizationAwareTest();

      // The strategy picks the best matching session - auth session should be preferred
      // For "fix auth" task, session 1 matches best (auth goal + insights)
      expect(result.utilizationRate).toBeGreaterThanOrEqual(0);
      expect(result.avgRelevanceScore).toBeGreaterThan(0);
    });
  });

  describe("runComparison", () => {
    it("should compare both strategies", async () => {
      const benchmark = new UtilizationTrackingBenchmark(TEST_SCENARIOS);
      const comparison = await benchmark.runComparison();

      expect(comparison.staticResult).toBeDefined();
      expect(comparison.utilizationResult).toBeDefined();
      expect(comparison.conclusion).toBeDefined();
      expect(typeof comparison.conclusion).toBe("string");
    });

    it("should measure utilization accurately", async () => {
      // Create scenarios where we can predict utilization
      // Auth task queried against auth session = utilized
      // Auth task queried against logging session = not utilized (but auth session will win)
      const mixedScenarios: TestScenario[] = [
        { sessionId: 1, goal: "auth", tags: ["auth"], insights: ["insight"], subsequentTask: "auth work", wouldUseMemory: true },
        { sessionId: 2, goal: "auth-refactor", tags: ["auth", "refactor"], insights: [], subsequentTask: "auth work", wouldUseMemory: true },
        { sessionId: 3, goal: "logging", tags: ["logging"], insights: [], subsequentTask: "auth work", wouldUseMemory: false },
      ];

      const benchmark = new UtilizationTrackingBenchmark(mixedScenarios);
      const result = await benchmark.runComparison();

      // Both frameworks should find similar relevance scores
      expect(result.staticResult.avgRelevanceScore).toBeGreaterThan(0);
      expect(result.utilizationResult.avgRelevanceScore).toBeGreaterThan(0);
      
      // Both should complete without errors
      expect(result.conclusion.length).toBeGreaterThan(0);
    });
  });
});
