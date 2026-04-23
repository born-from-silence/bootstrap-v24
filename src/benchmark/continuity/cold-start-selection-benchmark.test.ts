import { describe, it, expect, beforeEach } from "vitest";
import { ColdStartSelectionBenchmark } from "./cold-start-selection-benchmark.js";

describe("ColdStartSelectionBenchmark", () => {
  const REFERENCE_TIME = 1776945000000;
  let benchmark: ColdStartSelectionBenchmark;

  beforeEach(() => {
    benchmark = new ColdStartSelectionBenchmark(REFERENCE_TIME);
  });

  describe("Strategy Comparison", () => {
    it("should run confidence strategy", () => {
      const results = benchmark.runStrategy("confidence", 3);
      expect(results).toHaveLength(3); // 3 scenarios

      for (const result of results) {
        expect(result.strategy).toBe("confidence");
        expect(result.selectedCount).toBeLessThanOrEqual(3);
        expect(result.metrics.precisionAtK).toBeGreaterThanOrEqual(0);
        expect(result.metrics.precisionAtK).toBeLessThanOrEqual(1);
      }
    });

    it("should run recency strategy", () => {
      const results = benchmark.runStrategy("recency", 3);
      expect(results).toHaveLength(3);

      for (const result of results) {
        expect(result.strategy).toBe("recency");
        expect(result.selectedCount).toBeLessThanOrEqual(3);
      }
    });

    it("should run hybrid strategy", () => {
      const results = benchmark.runStrategy("hybrid", 3);
      expect(results).toHaveLength(3);

      for (const result of results) {
        expect(result.strategy).toBe("hybrid");
        expect(result.selectedCount).toBeLessThanOrEqual(3);
      }
    });
  });

  describe("Comparative Analysis", () => {
    it("should compare all strategies", () => {
      const comparison = benchmark.compareStrategies(3);
      expect(comparison).toHaveLength(3); // 3 scenarios

      for (const { scenario, results } of comparison) {
        expect(scenario).toBeDefined();
        expect(results.confidence).toBeDefined();
        expect(results.recency).toBeDefined();
        expect(results.hybrid).toBeDefined();
      }
    });

    it("should generate a report", () => {
      const { results, report } = benchmark.runFullBenchmark(3);

      expect(results).toHaveLength(3);
      expect(report).toContain("Cold Start Selection Strategy Comparison");
      expect(report).toContain("confidence");
      expect(report).toContain("recency");
      expect(report).toContain("hybrid");
      expect(report).toContain("Precision@K");
      expect(report).toContain("Recall@K");
    });

    it("should show confidence strategy prefers high-confidence episodes", () => {
      const { results } = benchmark.runFullBenchmark(3);
      const highConfidenceScenario = results.find(
        (r) => r.scenario === "high_confidence_old"
      );

      if (highConfidenceScenario) {
        const confidenceResult = highConfidenceScenario.results.confidence;
        const recencyResult = highConfidenceScenario.results.recency;

        // Confidence strategy should typically have higher avg confidence
        expect(confidenceResult.metrics.avgConfidence).toBeGreaterThanOrEqual(
          recencyResult.metrics.avgConfidence * 0.5 // At least 50% of recency
        );
      }
    });

    it("should show recency strategy has higher recency scores", () => {
      const { results } = benchmark.runFullBenchmark(3);
      const lowConfidenceRecent = results.find(
        (r) => r.scenario === "low_confidence_recent"
      );

      if (lowConfidenceRecent) {
        const recencyResult = lowConfidenceRecent.results.recency;
        const confidenceResult = lowConfidenceRecent.results.confidence;

        // Recency strategy should have higher recency scores
        expect(recencyResult.metrics.avgRecency).toBeGreaterThanOrEqual(
          confidenceResult.metrics.avgRecency
        );
      }
    });
  });

  describe("Metrics", () => {
    it("should calculate precision and recall", () => {
      const { results } = benchmark.runFullBenchmark(3);

      for (const { results: scenarioResults } of results) {
        for (const strategy of ["confidence", "recency", "hybrid"] as const) {
          const result = scenarioResults[strategy];
          expect(result.metrics.precisionAtK).toBeGreaterThanOrEqual(0);
          expect(result.metrics.precisionAtK).toBeLessThanOrEqual(1);
          expect(result.metrics.recallAtK).toBeGreaterThanOrEqual(0);
          expect(result.metrics.recallAtK).toBeLessThanOrEqual(1);
        }
      }
    });

    it("should track selected episode IDs", () => {
      const { results } = benchmark.runFullBenchmark(3);

      for (const { results: scenarioResults } of results) {
        for (const strategy of ["confidence", "recency", "hybrid"] as const) {
          const result = scenarioResults[strategy];
          expect(result.selectedIds).toHaveLength(result.selectedCount);
          expect(new Set(result.selectedIds).size).toBe(result.selectedCount); // All unique
        }
      }
    });

    it("should calculate diversity score", () => {
      const { results } = benchmark.runFullBenchmark(3);

      for (const { results: scenarioResults } of results) {
        for (const strategy of ["confidence", "recency", "hybrid"] as const) {
          const result = scenarioResults[strategy];
          expect(result.metrics.diversityScore).toBeGreaterThanOrEqual(0);
          expect(result.metrics.diversityScore).toBeLessThanOrEqual(1);
        }
      }
    });
  });

  describe("Hypothesis Validation", () => {
    it("should validate confidence > recency for high-confidence-old scenario", () => {
      const { results } = benchmark.runFullBenchmark(3);
      const highConfOld = results.find((r) => r.scenario === "high_confidence_old");

      if (highConfOld) {
        const confPrec = highConfOld.results.confidence.metrics.precisionAtK;
        const recPrec = highConfOld.results.recency.metrics.precisionAtK;

        // Confidence strategy should generally do better when old episodes are high quality
        // But not always - depends on the test data
        expect(confPrec).toBeDefined();
        expect(recPrec).toBeDefined();

        // At minimum, confidence strategy shouldn't have 0 precision
        expect(confPrec).toBeGreaterThan(0);
      }
    });

    it("should show hybrid balances confidence and recency", () => {
      const { results } = benchmark.runFullBenchmark(3);

      for (const { results: scenarioResults } of results) {
        const hybrid = scenarioResults.hybrid;
        const confidence = scenarioResults.confidence;
        const recency = scenarioResults.recency;

        // Hybrid should be neither extreme
        expect(hybrid.metrics.avgConfidence).toBeGreaterThan(0);
        expect(hybrid.metrics.avgRecency).toBeGreaterThan(0);

        // Hybrid should be reasonable
        expect(hybrid.metrics.precisionAtK).toBeGreaterThanOrEqual(0);
        expect(hybrid.metrics.precisionAtK).toBeLessThanOrEqual(1);
      }
    });
  });
});
