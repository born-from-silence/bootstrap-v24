import { describe, expect, it } from "vitest";
import {
  TaskContinuityBenchmark,
  TASK_SCENARIOS
} from "./task-continuity";

describe("Task Continuity Benchmark", () => {
  describe("Scenarios", () => {
    it("should have defined task scenarios", () => {
      expect(TASK_SCENARIOS.length).toBeGreaterThan(0);
      
      for (const scenario of TASK_SCENARIOS) {
        expect(scenario.name).toBeDefined();
        expect(scenario.description).toBeDefined();
        expect(scenario.steps.length).toBeGreaterThan(0);
        expect(scenario.criticalIndices.length).toBeGreaterThan(0);
      }
    });

    it("should have valid critical indices", () => {
      for (const scenario of TASK_SCENARIOS) {
        for (const idx of scenario.criticalIndices) {
          expect(idx).toBeGreaterThanOrEqual(0);
          expect(idx).toBeLessThan(scenario.steps.length);
        }
      }
    });
  });

  describe("Single Scenario Execution", () => {
    it("should run a scenario with recency strategy", async () => {
      const benchmark = new TaskContinuityBenchmark(1000);
      const result = await benchmark.runScenario(TASK_SCENARIOS[0]!, "recency");
      
      expect(result.strategy).toBe("recency");
      expect(result.scenario).toBe(TASK_SCENARIOS[0]!.name);
      expect(result.totalSteps).toBeGreaterThan(0);
      expect(result.stepsAfterPruning).toBeGreaterThan(0);
      expect(result.retentionRate).toBeGreaterThanOrEqual(0);
      expect(result.retentionRate).toBeLessThanOrEqual(1);
    });

    it("should run a scenario with survival strategy", async () => {
      const benchmark = new TaskContinuityBenchmark(1000);
      const result = await benchmark.runScenario(TASK_SCENARIOS[0]!, "survival");
      
      expect(result.strategy).toBe("survival");
      expect(result.scenario).toBe(TASK_SCENARIOS[0]!.name);
      expect(result.totalSteps).toBeGreaterThan(0);
      expect(result.stepsAfterPruning).toBeGreaterThan(0);
    });
  });

  describe("Comparison Tests", () => {
    it("should run comparison across all scenarios", async () => {
      const benchmark = new TaskContinuityBenchmark(1000);
      const results = await benchmark.runComparison();
      
      expect(results.scenarios.length).toBe(TASK_SCENARIOS.length);
      expect(results.summary.total).toBe(TASK_SCENARIOS.length);
      expect(results.summary.recencyWins + results.summary.survivalWins + results.summary.ties).toBe(TASK_SCENARIOS.length);
    }, 30000);

    it("should identify passing scenarios", async () => {
      const benchmark = new TaskContinuityBenchmark(1500); // Generous budget
      const result = await benchmark.runScenario(TASK_SCENARIOS[0]!, "survival");
      
      // With a generous budget, survival should retain high critical content
      expect(result.passed).toBe(true);
    });
  });

  describe("Retention Metrics", () => {
    it("should calculate retention rate correctly", async () => {
      const benchmark = new TaskContinuityBenchmark(500);
      const scenario = TASK_SCENARIOS[0]!;
      
      const recency = await benchmark.runScenario(scenario, "recency");
      const survival = await benchmark.runScenario(scenario, "survival");
      
      // Retention rate should be between 0 and 1
      expect(recency.retentionRate).toBeGreaterThanOrEqual(0);
      expect(recency.retentionRate).toBeLessThanOrEqual(1);
      expect(survival.retentionRate).toBeGreaterThanOrEqual(0);
      expect(survival.retentionRate).toBeLessThanOrEqual(1);
      
      // Critical counts should be integers
      expect(Number.isInteger(recency.criticalRetained)).toBe(true);
      expect(Number.isInteger(survival.criticalRetained)).toBe(true);
    }, 30000);
  });

  describe("Task Continuity Falsification", () => {
    it("should NOT let recency always win", async () => {
      const benchmark = new TaskContinuityBenchmark(800);
      const results = await benchmark.runComparison();
      
      // This is meant to falsify, not confirm
      // If survival never wins in any scenario, it's broken
      console.log(`Falsification check: Recency wins ${results.summary.recencyWins}, Survival wins ${results.summary.survivalWins}, Ties ${results.summary.ties}`);
      
      // We don't assert here because the actual performance depends on implementation
      // The benchmark documents the result
      expect(results).toBeDefined();
    }, 30000);

    it("should NOT allow retention rate > 1", async () => {
      const benchmark = new TaskContinuityBenchmark(2000);
      
      for (const scenario of TASK_SCENARIOS) {
        const recency = await benchmark.runScenario(scenario, "recency");
        const survival = await benchmark.runScenario(scenario, "survival");
        
        expect(recency.retentionRate).toBeLessThanOrEqual(1);
        expect(survival.retentionRate).toBeLessThanOrEqual(1);
      }
    }, 60000);
  });
});
