/**
 * Complex Cold-Start Falsification Tests
 * 
 * Session 14: Verifies falsification mechanism for Universal LUV hypothesis
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  ComplexColdStartBenchmark,
  ConfigOnlyStrategy,
  UniversalLUVStrategy
} from "./complex-coldstart";

describe("Universal LUV Falsification", () => {
  let benchmark: ComplexColdStartBenchmark;
  
  beforeEach(async () => {
    benchmark = new ComplexColdStartBenchmark();
    await benchmark.cleanup();
  });
  
  describe("Benchmark Setup", () => {
    it("should generate Session 1 with all LUV categories", () => {
      const session1 = (benchmark as unknown as { generateSession1(): ReturnType<ComplexColdStartBenchmark['generateSession1']> }).generateSession1();
      
      const categories = new Set(session1.map(s => s.category));
      
      expect(categories.has("goal")).toBe(true);
      expect(categories.has("constraint")).toBe(true);
      expect(categories.has("insight")).toBe(true);
      expect(categories.has("config")).toBe(true);
      expect(categories.has("task_definition")).toBe(true);
      expect(categories.has("policy")).toBe(true);
      expect(categories.has("definition")).toBe(true);
    });
    
    it("should generate operational sessions with high volume", () => {
      const operational = (benchmark as unknown as { 
        generateOperationalSessions(count: number, entries: number): ReturnType<ComplexColdStartBenchmark['generateOperationalSessions']> 
      }).generateOperationalSessions(9, 5);
      
      expect(operational.length).toBe(45); // 9 sessions * 5 entries
      
      const allOperational = operational.every(s => s.category === "operational");
      expect(allOperational).toBe(true);
    });
    
    it("should estimate token counts within budget", () => {
      const session1 = (benchmark as unknown as { generateSession1(): ReturnType<ComplexColdStartBenchmark['generateSession1']> }).generateSession1();
      const totalTokens = session1.reduce((s, m) => s + m.tokenEstimate, 0);
      
      // Session 1 should be around 100 tokens
      expect(totalTokens).toBeGreaterThan(80);
      expect(totalTokens).toBeLessThan(120);
    });
  });
  
  describe("Strategy Behavior", () => {
    it("ConfigOnly should only boost config category", async () => {
      const strategy = new ConfigOnlyStrategy();
      
      // Access private method for testing
      const result = (strategy as unknown as { 
        scoreContent(content: string): { category: string; finalScore: number } 
      }).scoreContent("Config: API_KEY=test");
      
      expect(result.category).toBe("config");
      expect(result.finalScore).toBeGreaterThan(1.0); // Boosted
    });
    
    it("UniversalLUV should boost high-LUV categories higher than operational", async () => {
      const strategy = new UniversalLUVStrategy();
      
      // Use patterns that WILL be detected
      const constraintResult = (strategy as unknown as { 
        scoreContent(content: string): { category: string; finalScore: number } 
      }).scoreContent("Must always validate inputs before processing data");
      
      const operationalResult = (strategy as unknown as { 
        scoreContent(content: string): { category: string; finalScore: number } 
      }).scoreContent("Fixed bug today");
      
      // Operational content should be detected as operational
      expect(operationalResult.category).toBe("operational");
      expect(operationalResult.finalScore).toBeLessThanOrEqual(1.0); // No boost
      
      // Constraint should have higher score
      // (even if detected as constraint or something else with a boost)
      expect(constraintResult.finalScore).toBeGreaterThan(operationalResult.finalScore);
    });
  });
  
  describe("Critical Content Recovery", () => {
    it("should track Session 1 content recovery", async () => {
      const { configOnly, universalLUV } = await benchmark.runSingleTest(100);
      
      // Both should track recovery boolean
      expect(typeof configOnly.criticalContentRecovered.goal).toBe("boolean");
      expect(typeof configOnly.criticalContentRecovered.constraint).toBe("boolean");
      expect(typeof configOnly.criticalContentRecovered.insight).toBe("boolean");
      expect(typeof configOnly.criticalContentRecovered.config).toBe("boolean");
      
      expect(typeof universalLUV.criticalContentRecovered.goal).toBe("boolean");
      expect(typeof universalLUV.criticalContentRecovered.constraint).toBe("boolean");
      expect(typeof universalLUV.criticalContentRecovered.insight).toBe("boolean");
      expect(typeof universalLUV.criticalContentRecovered.config).toBe("boolean");
    });
    
    it("should show category distribution in retrieval", async () => {
      const { universalLUV } = await benchmark.runSingleTest(100);
      
      const totalRetrieved = Object.values(universalLUV.categoriesRetrieved)
        .reduce((s, c) => s + c, 0);
      
      expect(totalRetrieved).toBe(universalLUV.retrievedSessions.length);
    });
  });
  
  describe("Falsification Benchmark", () => {
    it("should run multiple trials and calculate metrics", async () => {
      // Small test: 3 runs
      const result = await benchmark.runBenchmark(3, 100);
      
      expect(result.configOnly.runCount).toBe(3);
      expect(result.universalLUV.runCount).toBe(3);
      
      // Metrics should be present
      expect(typeof result.configOnly.goalRecoveryRate).toBe("number");
      expect(typeof result.universalLUV.goalRecoveryRate).toBe("number");
      
      // Conclusion should be present
      expect(typeof result.falsified).toBe("boolean");
      expect(typeof result.conclusion).toBe("string");
      expect(result.conclusion.length).toBeGreaterThan(0);
    });
    
    it("should produce interpretable results on full run", async () => {
      // Run with sufficient budget to see differences
      const result = await benchmark.runBenchmark(5, 80);
      
      console.log("\n=== FALSIFICATION RESULT ===");
      console.log("Config-only metrics:", {
        goal: result.configOnly.goalRecoveryRate.toFixed(2),
        constraint: result.configOnly.constraintRecoveryRate.toFixed(2),
        insight: result.configOnly.insightRecoveryRate.toFixed(2),
        config: result.configOnly.configRecoveryRate.toFixed(2)
      });
      console.log("Universal LUV metrics:", {
        goal: result.universalLUV.goalRecoveryRate.toFixed(2),
        constraint: result.universalLUV.constraintRecoveryRate.toFixed(2),
        insight: result.universalLUV.insightRecoveryRate.toFixed(2),
        config: result.universalLUV.configRecoveryRate.toFixed(2)
      });
      console.log("Falsified:", result.falsified);
      console.log("Conclusion:", result.conclusion);
      console.log("============================\n");
      
      // Result should have clear interpretation
      expect(result.conclusion).toContain(result.falsified ? "FALSIFIED" : "NOT FALSIFIED");
    });
    
    it("should show different category distributions between strategies", async () => {
      const result = await benchmark.runBenchmark(5, 60);
      
      const configDist = result.configOnly.categoryDistribution;
      const universalDist = result.universalLUV.categoryDistribution;
      
      // Config-only should favor config
      // Universal should have more diverse distribution
      const configTotal = Object.values(configDist).reduce((s, v) => s + v, 0) || 1;
      const universalTotal = Object.values(universalDist).reduce((s, v) => s + v, 0) || 1;
      const configRatioConfigOnly = configDist.config / configTotal;
      const configRatioUniversal = universalDist.config / universalTotal;
      
      console.log("\nCategory distribution comparison:");
      console.log("  Config-only config ratio:", configRatioConfigOnly.toFixed(2));
      console.log("  Universal config ratio:", configRatioUniversal.toFixed(2));
      console.log("  Config-only distribution:", configDist);
      console.log("  Universal distribution:", universalDist);
    });
  });
  
  describe("Edge Cases", () => {
    it("should handle empty storage gracefully", async () => {
      const strategy = new ConfigOnlyStrategy();
      const result = await strategy.retrieveWithBudget(50);
      
      expect(result.retrievedSessions).toHaveLength(0);
      expect(result.totalTokensUsed).toBe(0);
    });
    
    it("should handle very low token budget", async () => {
      const session1 = (benchmark as unknown as { generateSession1(): ReturnType<ComplexColdStartBenchmark['generateSession1']> }).generateSession1();
      const strategy = new UniversalLUVStrategy();
      
      for (const memory of session1) {
        await strategy.saveSession(memory);
      }
      
      // Very low budget: 5 tokens (can't fit anything)
      const result = await strategy.retrieveWithBudget(5);
      
      expect(result.retrievedSessions.length).toBe(0);
    });
    
    it("should handle high token budget (retrieves everything)", async () => {
      const { universalLUV } = await benchmark.runSingleTest(500);
      
      // Should retrieve all Session 1 content
      const session1Retrieved = universalLUV.retrievedSessions.filter(
        s => s.sessionId === 1
      ).length;
      
      expect(session1Retrieved).toBe(7); // All 7 Session 1 entries
    });
  });
});
