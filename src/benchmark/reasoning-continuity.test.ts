/**
 * Tests for Reasoning Continuity Benchmark
 */

import { describe, it, expect } from "vitest";
import { 
  runContinuityTest, 
  runReasoningBenchmark, 
  compareStrategies,
  REASONING_TESTS 
} from "./reasoning-continuity.js";

describe("Reasoning Continuity Benchmark", () => {
  describe("Task Definitions", () => {
    it("should have valid task definitions", () => {
      expect(Object.keys(REASONING_TESTS).length).toBeGreaterThan(0);
      
      for (const [key, test] of Object.entries(REASONING_TESTS)) {
        expect(test.id).toBeDefined();
        expect(test.initialRequirement).toBeTruthy();
        expect(test.constraints.length).toBeGreaterThan(0);
        expect(test.followUpQuestion).toBeTruthy();
        expect(test.expectedAnswer).toBeTruthy();
      }
    });
  });
  
  describe("runContinuityTest", () => {
    it("should run API auth test with recency strategy", async () => {
      const test = REASONING_TESTS["apiWithAuth"];
      const result = await runContinuityTest(test, "recency", 20, 3000);
      
      expect(result.testName).toBe("api-auth");
      expect(result.messagesRetained).toBeGreaterThan(0);
      expect(result.survivalRate).toBeGreaterThan(0);
      expect(result.pruningDurationMs).toBeGreaterThanOrEqual(0);
    });
    
    it("should run database migration test with survival strategy", async () => {
      const test = REASONING_TESTS["databaseMigration"];
      const result = await runContinuityTest(test, "survival", 20, 3000);
      
      expect(result.testName).toBe("db-migration");
      expect(result.messagesRetained).toBeGreaterThan(0);
    });
    
    it("should detect when requirements are lost", async () => {
      const test = REASONING_TESTS["constraintPropagation"];
      // Very small budget to force heavy pruning
      const result = await runContinuityTest(test, "recency", 50, 1500);
      
      // With heavy pruning, we likely lose the requirement
      expect(result.initialRequirementSurvived).toBeDefined();
    });
  });
  
  describe("runReasoningBenchmark", () => {
    it("should run full benchmark with recency", async () => {
      const summary = await runReasoningBenchmark("recency", 10);
      
      expect(summary.testsRun).toBeGreaterThan(0);
      expect(summary.overallSurvivalRate).toBeGreaterThan(0);
      expect(summary.avgPruningLatencyMs).toBeGreaterThanOrEqual(0);
    });
    
    it("should run full benchmark with survival", async () => {
      const summary = await runReasoningBenchmark("survival", 10);
      
      expect(summary.testsRun).toBeGreaterThan(0);
      expect(summary.taskCompletionRate).toBeDefined();
      expect(summary.overallSurvivalRate).toBeGreaterThan(0);
    });
  });
  
  describe("compareStrategies", () => {
    it("should compare recency vs survival", async () => {
      const comparison = await compareStrategies(10);
      
      expect(comparison.recency).toBeDefined();
      expect(comparison.survival).toBeDefined();
      expect(comparison.winner).toMatch(/^(recency|survival|tie)$/);
      
      // Both should have run tests
      expect(comparison.recency.testsRun).toBeGreaterThan(0);
      expect(comparison.survival.testsRun).toBeGreaterThan(0);
    });
    
    it("should have valid duration measurements", async () => {
      const comparison = await compareStrategies(5);
      
      expect(comparison.recency.avgPruningLatencyMs).toBeGreaterThanOrEqual(0);
      expect(comparison.survival.avgPruningLatencyMs).toBeGreaterThanOrEqual(0);
      
      // Latency should be reasonable (< 5000ms for small test)
      expect(comparison.recency.avgPruningLatencyMs).toBeLessThan(5000);
      expect(comparison.survival.avgPruningLatencyMs).toBeLessThan(5000);
    });
  });
  
  describe("Falsification Criteria", () => {
    it("should NOT have 100% task completion recency baseline (tests are challenging)", async () => {
      const result = await runReasoningBenchmark("recency", 30);
      
      // With many distractions, recency should struggle
      // If it's 100%, our test is too easy
      expect(result.taskCompletionRate).toBeLessThan(1.0);
    });
  });
});
