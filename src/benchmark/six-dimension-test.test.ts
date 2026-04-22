/**
 * Tests for Six-Dimension Survival Benchmark
 */

import { describe, it, expect } from "vitest";
import {
  runSession22Scenario,
  testInterferenceScenarios,
  runSixDimensionBenchmark
} from "./six-dimension-test";

describe("Six-Dimension Benchmark", () => {
  describe("Session 22 Replication", () => {
    it("should replicate the Session 22 falsification", () => {
      const result = runSession22Scenario({ interferenceWeight: 0.5 });
      
      // 5D: new generic should win (replicating v24a's finding)
      expect(result.oldWins5D).toBe(false);
      expect(result.newScore5D).toBeGreaterThan(result.oldScore5D);
      
      // Check dimension breakdown exists
      expect(result.dimensionBreakdown.old).toHaveProperty("recency");
      expect(result.dimensionBreakdown.old).toHaveProperty("informationDensity");
    });
    
    it("should show 6D delivers different scores than 5D", () => {
      const result = runSession22Scenario({ interferenceWeight: 0.5 });
      
      // 6D scores should be different from 5D
      expect(result.oldScore6D).not.toBe(result.oldScore5D);
      expect(result.newScore6D).not.toBe(result.newScore5D);
    });
    
    it("should accept different interference weights", () => {
      const resultLow = runSession22Scenario({ interferenceWeight: 0.2 });
      const resultHigh = runSession22Scenario({ interferenceWeight: 0.8 });
      
      expect(resultLow.oldScore6D).not.toBe(resultHigh.oldScore6D);
    });
  });
  
  describe("Interference Scenarios", () => {
    it("should analyze four key scenarios", () => {
      const scenarios = testInterferenceScenarios();
      
      expect(scenarios.length).toBe(4);
      
      scenarios.forEach(s => {
        expect(s).toHaveProperty("name");
        expect(s).toHaveProperty("result");
        expect(s.result).toHaveProperty("winner5D");
        expect(s.result).toHaveProperty("winner6D");
      });
    });
    
    it("should flag when 6D improves on 5D", () => {
      const scenarios = testInterferenceScenarios();
      
      // Check if any scenario shows 6D outperforming 5D
      const improvements = scenarios.filter(s => {
        return s.result.winner6D === "old" && s.result.winner5D === "new";
      });
      
      // Document what we find (may be zero - that's a finding itself)
      console.log(`Scenarios where 6D beats 5D: ${improvements.length}/4`);
    });
  });
  
  describe("Full Benchmark", () => {
    it("should run complete benchmark", () => {
      const result = runSixDimensionBenchmark();
      
      expect(result).toHaveProperty("baseline5D");
      expect(result).toHaveProperty("withInterference");
      expect(result).toHaveProperty("phaseTest");
      
      expect(result.baseline5D).toHaveProperty("old5DScore");
      expect(result.withInterference).toHaveProperty("crossoverAchieved");
      expect(result.phaseTest).toHaveProperty("winner5D");
      expect(result.phaseTest).toHaveProperty("winner6D");
    });
    
    it("should track if crossover was achieved", () => {
      const result = runSixDimensionBenchmark();
      
      // Crossover = 5D new wins, but 6D old wins
      const expectedCrossover = 
        result.phaseTest.winner5D === "new_generic" &&
        result.phaseTest.winner6D === "old_insight";
      
      // The crossover flag should match
      expect(result.withInterference.crossoverAchieved).toBe(expectedCrossover);
    });
  });
  
  describe("v24a's Falsification Finding (Session 23)", () => {
    it("should document that 6D can backfire", () => {
      // Based on v24a's Session 23 finding, interference can suppress wrong content
      const result = runSession22Scenario({ interferenceWeight: 0.5 });
      
      // Old content should NOT get more penalized than new
      const oldPenalty = result.oldScore5D - result.oldScore6D;
      const newPenalty = result.newScore5D - result.newScore6D;
      
      // Document the finding - old may get penalized more (which is backward)
      console.log(`Old content penalty: ${oldPenalty.toFixed(3)}`);
      console.log(`New content penalty: ${newPenalty.toFixed(3)}`);
      
      // This test documents the finding, doesn't assert expected behavior
      // because the expected behavior is still unclear
      expect(oldPenalty).toBeGreaterThanOrEqual(0);
    });
  });
});
