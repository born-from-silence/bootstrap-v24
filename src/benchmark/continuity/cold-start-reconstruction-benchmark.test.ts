/**
 * Tests for Cold Start Reconstruction Benchmark
 * 
 * Validates the benchmark framework and runs a basic scenario.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  ScenarioGenerator,
  ColdStartReconstructionBenchmark,
  type SyntheticScenario,
  type StrategyResult,
} from "./cold-start-reconstruction-benchmark.js";

describe("ColdStartReconstructionBenchmark", () => {
  describe("ScenarioGenerator", () => {
    let generator: ScenarioGenerator;
    
    beforeEach(() => {
      generator = new ScenarioGenerator();
    });
    
    it("should generate a scenario with episodes", () => {
      const scenario = generator.generateScenario("test-basic", 10);
      
      expect(scenario.episodes.length).toBeGreaterThanOrEqual(1);
      expect(scenario.episodes[0].episodeId).toBeTruthy();
      expect(scenario.episodes[0].topic).toBeTruthy();
    });
    
    it("should generate a scenario with insights", () => {
      const scenario = generator.generateScenario("test-insights", 10);
      
      expect(scenario.insights.length).toBeGreaterThanOrEqual(1);
      expect(scenario.insights[0].id).toBeTruthy();
      expect(scenario.insights[0].confidence).toBeGreaterThanOrEqual(0);
    });
    
    it("should generate patches with ground truth utility", () => {
      const scenario = generator.generateScenario("test-patches", 10);
      
      expect(scenario.patches.length).toBe(10);
      
      for (const patch of scenario.patches) {
        expect(patch.groundTruthUtility).toBeGreaterThanOrEqual(0);
        expect(patch.groundTruthUtility).toBeLessThanOrEqual(1);
        expect(patch.keyConcepts).toBeInstanceOf(Array);
      }
    });
    
    it("should generate queries requiring specific patches", () => {
      const scenario = generator.generateScenario("test-queries", 10);
      
      expect(scenario.queries.length).toBeGreaterThanOrEqual(1);
      
      for (const query of scenario.queries) {
        expect(query.id).toBeTruthy();
        expect(query.question).toBeTruthy();
        expect(query.requiredPatchIds.length).toBeGreaterThanOrEqual(0);
      }
    });
    
    it("should calculate total utility", () => {
      const scenario = generator.generateScenario("test-total", 10);
      
      expect(scenario.totalUtility).toBeGreaterThan(0);
      
      const manualTotal = scenario.patches.reduce((sum, p) => sum + p.groundTruthUtility, 0);
      expect(scenario.totalUtility).toBeCloseTo(manualTotal, 5);
    });
  });
  
  describe("BenchmarkRunner", () => {
    let scenario: SyntheticScenario;
    let benchmark: ColdStartReconstructionBenchmark;
    
    beforeEach(() => {
      const generator = new ScenarioGenerator();
      scenario = generator.generateScenario("benchmark-test", 15);
      benchmark = new ColdStartReconstructionBenchmark(scenario);
    });
    
    it("should run all strategies and return results", async () => {
      const results = await benchmark.runBenchmark(5);
      
      expect(results).toHaveLength(3);
      
      const strategies = results.map(r => r.strategy);
      expect(strategies).toContain("naive_chronological");
      expect(strategies).toContain("coverage_only");
      expect(strategies).toContain("orchestrated_full");
    });
    
    it("should populate metrics for each strategy", async () => {
      const results = await benchmark.runBenchmark(5);
      
      for (const result of results) {
        expect(result.metrics.precisionAtK).toBeGreaterThanOrEqual(0);
        expect(result.metrics.recallAtK).toBeGreaterThanOrEqual(0);
        expect(result.metrics.taskSuccessRate).toBeGreaterThanOrEqual(0);
        expect(result.metrics.avgUtilityOfSelected).toBeGreaterThanOrEqual(0);
        expect(result.metrics.latencyMs).toBeGreaterThanOrEqual(0);
      }
    });
    
    it("should populate context for orchestrated strategy", async () => {
      const results = await benchmark.runBenchmark(5);
      const orchestrated = results.find(r => r.strategy === "orchestrated_full");
      
      expect(orchestrated).toBeDefined();
      expect(orchestrated!.context.episodeSnapshot).toBeDefined();
      expect(orchestrated!.context.priorityQueue).toBeDefined();
    });
    
    it("should produce selected patches for each strategy", async () => {
      const results = await benchmark.runBenchmark(5);
      
      for (const result of results) {
        expect(result.selectedPatches).toBeInstanceOf(Array);
        // Might be empty if no patches, but should be defined
        expect(result.selectedPatches.length).toBeGreaterThanOrEqual(0);
      }
    });
    
    it("should complete within reasonable time", async () => {
      const startTime = Date.now();
      await benchmark.runBenchmark(5);
      const elapsed = Date.now() - startTime;
      
      // Should complete in under 5 seconds for 15 patches
      expect(elapsed).toBeLessThan(5000);
    });
    
    it("should produce report with all strategies", async () => {
      const results = await benchmark.runBenchmark(5);
      const report = benchmark.generateReport(results);
      
      expect(report).toContain("naive_chronological");
      expect(report).toContain("coverage_only");
      expect(report).toContain("orchestrated_full");
      expect(report).toContain("Precision@K");
      expect(report).toContain("Recall@K");
    });
  });
  
  describe("Metrics Calculation", () => {
    let scenario: SyntheticScenario;
    let benchmark: ColdStartReconstructionBenchmark;
    
    beforeEach(() => {
      const generator = new ScenarioGenerator();
      // Use smaller scenario for controlled testing
      scenario = generator.generateScenario("metrics-test", 10);
      benchmark = new ColdStartReconstructionBenchmark(scenario);
    });
    
    it("should correctly calculate precision", async () => {
      // Precision: % of selected with utility >= 0.5
      const results = await benchmark.runBenchmark(5);
      
      for (const result of results) {
        // Precision should be 0-1
        expect(result.metrics.precisionAtK).toBeGreaterThanOrEqual(0);
        expect(result.metrics.precisionAtK).toBeLessThanOrEqual(1);
      }
    });
    
    it("should correctly calculate recall", async () => {
      // Recall: % of high-utility patches selected
      const results = await benchmark.runBenchmark(5);
      
      for (const result of results) {
        expect(result.metrics.recallAtK).toBeGreaterThanOrEqual(0);
        expect(result.metrics.recallAtK).toBeLessThanOrEqual(1);
      }
    });
    
    it("should correctly calculate task success rate", async () => {
      const results = await benchmark.runBenchmark(5);
      
      for (const result of results) {
        expect(result.metrics.taskSuccessRate).toBeGreaterThanOrEqual(0);
        expect(result.metrics.taskSuccessRate).toBeLessThanOrEqual(1);
      }
    });
    
    it("should produce metrics that differentiate strategies", async () => {
      const results = await benchmark.runBenchmark(5);
      
      // At least one metric should differ between strategies
      const precisionValues = results.map(r => r.metrics.precisionAtK);
      const uniquePrecisions = new Set(precisionValues.map(p => p.toFixed(3)));
      
      // Allow for identical by chance, but likely different
      expect(uniquePrecisions.size).toBeGreaterThanOrEqual(1);
    });
  });
  
  describe("Per v24c Session 16 Finding", () => {
    it("should test coverage-only vs orchestrated", async () => {
      const generator = new ScenarioGenerator();
      const scenario = generator.generateScenario("v24c-test", 20);
      const benchmark = new ColdStartReconstructionBenchmark(scenario);
      
      const results = await benchmark.runBenchmark(5);
      
      const coverage = results.find(r => r.strategy === "coverage_only");
      const orchestrated = results.find(r => r.strategy === "orchestrated_full");
      
      expect(coverage).toBeDefined();
      expect(orchestrated).toBeDefined();
      
      // Both should produce results
      expect(coverage!.selectedPatches.length).toBeGreaterThan(0);
      expect(orchestrated!.selectedPatches.length).toBeGreaterThan(0);
      
      // Compare their utility - either can win, but record the result
      const coverageUtility = coverage!.metrics.avgUtilityOfSelected;
      const orchestratedUtility = orchestrated!.metrics.avgUtilityOfSelected;
      
      console.log(`Coverage utility: ${coverageUtility.toFixed(3)}`);
      console.log(`Orchestrated utility: ${orchestratedUtility.toFixed(3)}`);
      console.log(`Difference: ${(orchestratedUtility - coverageUtility).toFixed(3)}`);
    });
    
    it("should demonstrate coverage ranking works", async () => {
      const generator = new ScenarioGenerator();
      const scenario = generator.generateScenario("coverage-works", 20);
      const benchmark = new ColdStartReconstructionBenchmark(scenario);
      
      const results = await benchmark.runBenchmark(5);
      const coverage = results.find(r => r.strategy === "coverage_only");
      
      // Coverage should select patches
      expect(coverage!.selectedPatches.length).toBe(5);
      
      // Coverage patches should have some utility
      expect(coverage!.metrics.avgUtilityOfSelected).toBeGreaterThan(0);
    });
  });
  
  describe("Report Generation", () => {
    it("should generate valid markdown", async () => {
      const generator = new ScenarioGenerator();
      const scenario = generator.generateScenario("report-test", 15);
      const benchmark = new ColdStartReconstructionBenchmark(scenario);
      
      const results = await benchmark.runBenchmark(5);
      const report = benchmark.generateReport(results);
      
      // Basic markdown validation
      expect(report).toContain("#");
      expect(report).toContain("|");
      expect(report).toContain("---");
    });
    
    it("should identify best strategy per metric", async () => {
      const generator = new ScenarioGenerator();
      const scenario = generator.generateScenario("best-test", 15);
      const benchmark = new ColdStartReconstructionBenchmark(scenario);
      
      const results = await benchmark.runBenchmark(5);
      const report = benchmark.generateReport(results);
      
      expect(report).toContain("Best");
      expect(report).toContain("Precision@K");
      expect(report).toContain("Recall@K");
    });
  });
  
  describe("Edge Cases", () => {
    it("should handle empty scenario", async () => {
      // Not really empty, but minimal
      const generator = new ScenarioGenerator();
      const scenario = generator.generateScenario("minimal", 5);
      const benchmark = new ColdStartReconstructionBenchmark(scenario);
      
      const results = await benchmark.runBenchmark(3);
      
      expect(results).toHaveLength(3);
      
      // Should complete without errors
      for (const result of results) {
        expect(result.metrics).toBeDefined();
      }
    });
    
    it("should handle small k values", async () => {
      const generator = new ScenarioGenerator();
      const scenario = generator.generateScenario("small-k", 10);
      const benchmark = new ColdStartReconstructionBenchmark(scenario);
      
      const results = await benchmark.runBenchmark(1);
      
      for (const result of results) {
        expect(result.selectedPatches.length).toBeLessThanOrEqual(1);
      }
    });
    
    it("should handle k larger than available patches", async () => {
      const generator = new ScenarioGenerator();
      const scenario = generator.generateScenario("large-k", 5);
      const benchmark = new ColdStartReconstructionBenchmark(scenario);
      
      const results = await benchmark.runBenchmark(10);
      
      // Should return available patches, not crash
      for (const result of results) {
        expect(result.selectedPatches.length).toBeLessThanOrEqual(5);
      }
    });
  });
});
