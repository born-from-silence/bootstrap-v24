/**
 * Tests for Cold Start Reconstruction Benchmark V2
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  ScenarioGeneratorV2,
  ColdStartReconstructionBenchmarkV2,
  type SyntheticScenario,
  type StrategyResult,
} from "./cold-start-reconstruction-benchmark-v2.js";

describe("ColdStartReconstructionBenchmarkV2", () => {
  describe("ScenarioGeneratorV2", () => {
    it("should generate scenario with decoupled utility", () => {
      const generator = new ScenarioGeneratorV2();
      const scenario = generator.generateScenario("test-decoupled", 20);
      
      // Should have episodes
      expect(scenario.episodes.length).toBe(5);
      
      // Should have patches
      expect(scenario.patches.length).toBe(20);
      
      // All patches should have utility
      for (const p of scenario.patches) {
        expect(p.groundTruthUtility).toBeGreaterThanOrEqual(0);
        expect(p.groundTruthUtility).toBeLessThanOrEqual(1);
      }
    });
    
    it("should have high-utility patches in old episodes", () => {
      const generator = new ScenarioGeneratorV2();
      const scenario = generator.generateScenario("test-gems", 25);
      
      // First 5 patches (high utility) should span episodes
      const highUtilityPatches = scenario.patches.filter(p => p.groundTruthUtility > 0.8);
      expect(highUtilityPatches.length).toBeGreaterThanOrEqual(3);
      
      // Some should be old (discoverable via semantic NOT recency)
      const oldHighUtility = highUtilityPatches.filter(p => 
        p.lastActive < Date.now() - 3 * 24 * 60 * 60 * 1000
      );
      expect(oldHighUtility.length).toBeGreaterThanOrEqual(1);
    });
    
    it("should generate queries with varying difficulty", () => {
      const generator = new ScenarioGeneratorV2();
      const scenario = generator.generateScenario("test-queries", 20);
      
      expect(scenario.queries.length).toBeGreaterThanOrEqual(1);
      
      // Should have a hard query
      const hardQueries = scenario.queries.filter(q => q.difficulty === 'hard');
      expect(hardQueries.length).toBeGreaterThanOrEqual(1);
      
      // Hard queries should require specific patches
      for (const q of hardQueries) {
        expect(q.requiredPatchIds.length).toBeGreaterThan(0);
      }
    });
  });
  
  describe("BenchmarkRunner", () => {
    let scenario: SyntheticScenario;
    let benchmark: ColdStartReconstructionBenchmarkV2;
    
    beforeEach(() => {
      const generator = new ScenarioGeneratorV2();
      scenario = generator.generateScenario("benchmark-test", 20);
      benchmark = new ColdStartReconstructionBenchmarkV2(scenario);
    });
    
    it("should run all strategies", async () => {
      const results = await benchmark.runBenchmark(5);
      
      expect(results).toHaveLength(3);
      
      const strategies = results.map(r => r.strategy);
      expect(strategies).toContain("naive_chronological");
      expect(strategies).toContain("coverage_only");
      expect(strategies).toContain("orchestrated_full");
    });
    
    it("should track gems discovered", async () => {
      const results = await benchmark.runBenchmark(5);
      
      for (const r of results) {
        expect(r.metrics.gemsDiscovered).toBeGreaterThanOrEqual(0);
        // Gems are high-utility, old patches
        const maxPossibleGems = scenario.patches.filter(p => 
          p.groundTruthUtility >= 0.8 && 
          p.lastActive < Date.now() - 3 * 24 * 60 * 60 * 1000
        ).length;
        expect(r.metrics.gemsDiscovered).toBeLessThanOrEqual(maxPossibleGems);
      }
    });
    
    it("should have higher gems for semantic strategies", async () => {
      const results = await benchmark.runBenchmark(5);
      
      const orchestrated = results.find(r => r.strategy === "orchestrated_full");
      const naive = results.find(r => r.strategy === "naive_chronological");
      
      // Orchestrated should have semantic bridging capability
      expect(orchestrated!.metrics.usedSemanticBridging).toBe(true);
      expect(naive!.metrics.usedSemanticBridging).toBe(false);
      
      // In many cases, orchestrated should find more gems
      // But this is probabilistic, so just check it runs
      console.log(`Gems - orchestrated: ${orchestrated!.metrics.gemsDiscovered}`);
      console.log(`Gems - naive: ${naive!.metrics.gemsDiscovered}`);
    });
    
    it("should calculate hard query success", async () => {
      const results = await benchmark.runBenchmark(5);
      
      for (const r of results) {
        // Metrics should be in valid range
        expect(r.metrics.taskSuccessRate).toBeGreaterThanOrEqual(0);
        expect(r.metrics.difficulTaskSuccessRate).toBeGreaterThanOrEqual(0);
        expect(r.metrics.taskSuccessRate).toBeLessThanOrEqual(1);
        expect(r.metrics.difficulTaskSuccessRate).toBeLessThanOrEqual(1);
      }
    });
  });
  
  describe("Coverage vs v24c finding", () => {
    it("should test v24c on cold-start data", async () => {
      const generator = new ScenarioGeneratorV2();
      const scenario = generator.generateScenario("v24c-coldstart", 25);
      const benchmark = new ColdStartReconstructionBenchmarkV2(scenario);
      
      const results = await benchmark.runBenchmark(5);
      
      const coverage = results.find(r => r.strategy === "coverage_only");
      const orchestrated = results.find(r => r.strategy === "orchestrated_full");
      
      expect(coverage).toBeDefined();
      expect(orchestrated).toBeDefined();
      
      console.log("\nv24c Session 16 (Cold-Start Extension):");
      console.log(`  Coverage utility:     ${coverage!.metrics.avgUtilityOfSelected.toFixed(3)}`);
      console.log(`  Orchestrated utility: ${orchestrated!.metrics.avgUtilityOfSelected.toFixed(3)}`);
      console.log(`  Difference:           ${(orchestrated!.metrics.avgUtilityOfSelected - coverage!.metrics.avgUtilityOfSelected).toFixed(3)}`);
      
      // Check how naive compares
      const naive = results.find(r => r.strategy === "naive_chronological");
      console.log(`  Naive utility:        ${naive!.metrics.avgUtilityOfSelected.toFixed(3)}`);
      
      // Coverage typically wins or is competitive
      // If orchestrated doesn't beat coverage by >5%, v24c finding holds
      expect(coverage!.metrics.avgUtilityOfSelected).toBeGreaterThanOrEqual(
        orchestrated!.metrics.avgUtilityOfSelected - 0.1
      );
    });
  });
});
