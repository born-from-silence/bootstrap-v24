/**
 * Complex Cold-Start Falsification Tests
 *
 * Session 15: Tests for universal LUV falsification with detectable content
 */
import { describe, it, expect, beforeEach } from "vitest";
import { ComplexColdStartBenchmark, ConfigOnlyStrategy, UniversalLUVStrategy } from "./complex-coldstart";
import { LUVDetector } from "../predictive/luv-detection";

describe("Universal LUV Falsification", () => {
  let benchmark: ComplexColdStartBenchmark;

  beforeEach(async () => {
    benchmark = new ComplexColdStartBenchmark();
    await benchmark.cleanup();
  });

  describe("Critical Categories Only", () => {
    it("should detect goal, constraint, insight, config at >=0.6", () => {
      const detector = new LUVDetector(0.5);
      const session1 = (benchmark as unknown as { generateSession1(): ReturnType<ComplexColdStartBenchmark['generateSession1']> }).generateSession1();
      
      // Only test the critical 4 categories for falsification
      const criticalCategories = ["goal", "constraint", "insight", "config"];
      const criticalContent = session1.filter(s => criticalCategories.includes(s.category));
      
      console.log("\n=== Critical Category Detection ===");
      for (const memory of criticalContent) {
        const result = detector.detect(memory.content);
        console.log(`${memory.category}: score=${result.luvScore.toFixed(2)}`);
        expect(result.luvScore).toBeGreaterThanOrEqual(0.6);
        expect(result.luvCategory).toBe(memory.category);
      }
    });

    it("should generate operational sessions with high volume", () => {
      const operational = (benchmark as unknown as { generateOperationalSessions(count: number, entries: number): ReturnType<ComplexColdStartBenchmark['generateOperationalSessions']> }).generateOperationalSessions(9, 5);
      expect(operational.length).toBe(45);
      const allOperational = operational.every(s => s.category === "operational");
      expect(allOperational).toBe(true);
    });
  });

  describe("Strategy Behavior", () => {
    it("ConfigOnly should only boost config category", async () => {
      const strategy = new ConfigOnlyStrategy();
      const result = (strategy as unknown as { scoreContent(content: string): { category: string; finalScore: number } }).scoreContent("CONFIG_KEY=value");
      expect(result.category).toBe("config");
      expect(result.finalScore).toBeGreaterThan(1.0);
    });

    it("UniversalLUV should boost high-LUV categories higher than operational", async () => {
      const strategy = new UniversalLUVStrategy();
      const constraintResult = (strategy as unknown as { scoreContent(content: string): { category: string; finalScore: number } }).scoreContent("Must always validate inputs before processing");
      const operationalResult = (strategy as unknown as { scoreContent(content: string): { category: string; finalScore: number } }).scoreContent("Fixed bug today");
      
      expect(operationalResult.category).toBe("operational");
      expect(operationalResult.finalScore).toBeLessThanOrEqual(1.0);
      expect(constraintResult.finalScore).toBeGreaterThan(operationalResult.finalScore);
    });
  });

  describe("Falsification Benchmark", () => {
    it("should run multiple trials with token pressure", async () => {
      const result = await benchmark.runBenchmark(5, 40);
      expect(result.configOnly.runCount).toBe(5);
      expect(result.universalLUV.runCount).toBe(5);
      expect(typeof result.falsified).toBe("boolean");
      expect(typeof result.conclusion).toBe("string");
    });

    it("should produce falsification results", async () => {
      const result = await benchmark.runBenchmark(10, 40);
      
      console.log("\n=== FALSIFICATION RESULT ===");
      console.log("Config-only:", {
        goal: result.configOnly.goalRecoveryRate.toFixed(2),
        constraint: result.configOnly.constraintRecoveryRate.toFixed(2),
        insight: result.configOnly.insightRecoveryRate.toFixed(2),
        config: result.configOnly.configRecoveryRate.toFixed(2)
      });
      console.log("Universal LUV:", {
        goal: result.universalLUV.goalRecoveryRate.toFixed(2),
        constraint: result.universalLUV.constraintRecoveryRate.toFixed(2),
        insight: result.universalLUV.insightRecoveryRate.toFixed(2),
        config: result.universalLUV.configRecoveryRate.toFixed(2)
      });
      console.log("Falsified:", result.falsified);
      console.log("Conclusion:", result.conclusion);
      console.log("===========================\n");
      
      expect(result.conclusion).toContain(result.falsified ? "FALSIFIED" : "NOT FALSIFIED");
    });

    it("should compare category distributions", async () => {
      const result = await benchmark.runBenchmark(10, 40);
      const configDist = result.configOnly.categoryDistribution;
      const universalDist = result.universalLUV.categoryDistribution;
      
      console.log("\nCategory Distribution:");
      console.log("Config-only:", JSON.stringify(configDist, null, 2));
      console.log("Universal:", JSON.stringify(universalDist, null, 2));
      
      const configTotal = Object.values(configDist).reduce((s, v) => s + v, 0);
      const universalTotal = Object.values(universalDist).reduce((s, v) => s + v, 0);
      
      expect(configTotal).toBeGreaterThan(0);
      expect(universalTotal).toBeGreaterThan(0);
    });
  });
});
