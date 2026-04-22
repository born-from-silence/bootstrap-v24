/**
 * Survival Comparison Benchmark Tests
 * 
 * Verifies hypothesis: survival scoring maintains more important
 * context than recency-only pruning.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SurvivalComparisonBenchmark, type ComparisonReport } from "./survival-comparison";

describe("Survival Comparison Benchmark", () => {
  let benchmark: SurvivalComparisonBenchmark;

  beforeEach(() => {
    benchmark = new SurvivalComparisonBenchmark();
  });

  describe("Scenarios", () => {
    it("creates task definition scenario", () => {
      const messages = benchmark.scenarioTaskDefinition();
      
      expect(messages.length).toBeGreaterThan(10);
      expect(messages[0]!.role).toBe("system");
      expect(messages.some(m => m.importance === "high")).toBe(true);
    });

    it("creates phase transition scenario", () => {
      const messages = benchmark.scenarioPhaseTransition();
      
      // 5 initial + 15 execution + 1 final = 21, but at least 20
      expect(messages.length).toBeGreaterThanOrEqual(20);
      expect(messages[0]!.role).toBe("system");
    });

    it("creates access patterns scenario", () => {
      const messages = benchmark.scenarioAccessPatterns();
      
      expect(messages.length).toBeGreaterThan(20);
      // Should have messages we can simulate access to
      expect(messages.some(m => m.tags?.includes("insight"))).toBe(true);
    });

    it("creates density variations scenario", () => {
      const messages = benchmark.scenarioDensityVariations();
      
      expect(messages.length).toBeGreaterThan(10);
      // Mix of high and low density
      const highDensity = messages.filter(m => m.importance === "high").length;
      const lowDensity = messages.filter(m => m.importance === "low").length;
      expect(highDensity).toBeGreaterThan(0);
      expect(lowDensity).toBeGreaterThan(0);
    });
  });

  describe("Pruning Comparison", () => {
    it("runs task definition scenario", () => {
      const messages = benchmark.scenarioTaskDefinition();
      const report = benchmark.runPruning(messages, 150, "execution");
      
      expect(report.scenario).toBe("");
      expect(report.recency).toBeDefined();
      expect(report.survival).toBeDefined();
      expect(report.winner).toMatch(/recency|survival|tie/);
      
      // Basic sanity checks
      expect(report.recency.messagesBefore).toBe(messages.length);
      expect(report.survival.messagesBefore).toBe(messages.length);
      expect(report.recency.messagesAfter).toBeLessThanOrEqual(messages.length);
      expect(report.survival.messagesAfter).toBeLessThanOrEqual(messages.length);
    });

    it("measures retention rates", () => {
      const messages = benchmark.scenarioTaskDefinition();
      const report = benchmark.runPruning(messages, 150, "execution");
      
      // Retention rate should be 0-1
      expect(report.recency.retentionRate).toBeGreaterThanOrEqual(0);
      expect(report.recency.retentionRate).toBeLessThanOrEqual(1);
      expect(report.survival.retentionRate).toBeGreaterThanOrEqual(0);
      expect(report.survival.retentionRate).toBeLessThanOrEqual(1);
    });

    it("calculates continuity scores", () => {
      const messages = benchmark.scenarioTaskDefinition();
      const report = benchmark.runPruning(messages, 150, "execution");
      
      // Continuity should be 0-1
      expect(report.recency.continuityScore).toBeGreaterThanOrEqual(0);
      expect(report.recency.continuityScore).toBeLessThanOrEqual(1);
      expect(report.survival.continuityScore).toBeGreaterThanOrEqual(0);
      expect(report.survival.continuityScore).toBeLessThanOrEqual(1);
    });

    it("runs all scenarios", () => {
      const reports = benchmark.runAllScenarios();
      
      expect(reports).toHaveLength(4);
      expect(reports[0]!.scenario).toBe("Task Definition");
      expect(reports[1]!.scenario).toBe("Phase Transition");
      expect(reports[2]!.scenario).toBe("Access Patterns");
      expect(reports[3]!.scenario).toBe("Density Variations");
      
      // Each report should have results
      reports.forEach(report => {
        expect(report.winner).toBeDefined();
        expect(report.recency).toBeDefined();
        expect(report.survival).toBeDefined();
      });
    });
  });

  describe("Falsification Tests", () => {
    it("survival should outperform in task definition scenario", () => {
      const messages = benchmark.scenarioTaskDefinition();
      const report = benchmark.runPruning(messages, 150, "execution");
      
      console.log(`Task Definition: Recency retention=${report.recency.retentionRate.toFixed(2)}, Survival retention=${report.survival.retentionRate.toFixed(2)}`);
      
      // IF survival doesn't improve on task definition, hypothesis is wrong
      // Task definition has important early context that recency loses
      // Note: This is a documentation of expected behavior, not a strict assertion
      // because edge cases exist. But survival should generally do better.
      expect(report.survival.retentionRate).toBeGreaterThanOrEqual(report.recency.retentionRate);
    });

    it("survival should maintain continuity", () => {
      const messages = benchmark.scenarioPhaseTransition();
      const report = benchmark.runPruning(messages, 150, "execution");
      
      console.log(`Phase Transition: Recency continuity=${report.recency.continuityScore.toFixed(2)}, Survival continuity=${report.survival.continuityScore.toFixed(2)}`);
      
      // Both should maintain reasonable continuity
      expect(report.recency.continuityScore).toBeGreaterThan(0.5);
      expect(report.survival.continuityScore).toBeGreaterThan(0.5);
    });

    it("reports aggregate results", () => {
      const reports = benchmark.runAllScenarios();
      
      const survivalWins = reports.filter(r => r.winner === "survival").length;
      const recencyWins = reports.filter(r => r.winner === "recency").length;
      const ties = reports.filter(r => r.winner === "tie").length;
      
      console.log(`Aggregate Results: Survival=${survivalWins}, Recency=${recencyWins}, Ties=${ties}`);
      console.log("Details:");
      reports.forEach(r => {
        console.log(`  ${r.scenario}: ${r.winner} (diff: ${r.difference.toFixed(1)}%)`);
        console.log(`    Recency: ${(r.recency.retentionRate * 100).toFixed(1)}% important retained`);
        console.log(`    Survival: ${(r.survival.retentionRate * 100).toFixed(1)}% important retained`);
      });
      
      // Document the findings
      expect(survivalWins + recencyWins + ties).toBe(4);
    });
  });
});
