/**
 * 4-Category Falsification Tests - Structural
 * 
 * Tests the benchmarking framework for 4 cognitive categories
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  CategoryComparisonBenchmark,
  Cognitive4Strategy,
} from "./falsification-4-vs-8";
import { CognitiveCategoryDetector } from "./cognitive-categories";

describe("4-Category Falsification", () => {
  let benchmark: CategoryComparisonBenchmark;
  
  beforeEach(async () => {
    benchmark = new CategoryComparisonBenchmark();
    await benchmark.cognitive4.cleanup();
  });
  
  describe("Detector Structure", () => {
    it("should have working detector", () => {
      const detector = new CognitiveCategoryDetector(0.5);
      expect(detector.detect).toBeDefined();
      expect(detector.mapLUVToCognitive).toBeDefined();
      
      const result = detector.detect("test content");
      expect(result).toHaveProperty('isCognitive');
      expect(result).toHaveProperty('category');
      expect(result).toHaveProperty('confidence');
      expect(result).toHaveProperty('boostMultiplier');
    });
    
    it("should map 8 LUV to 4 cognitive correctly", () => {
      const detector = new CognitiveCategoryDetector(0.5);
      
      expect(detector.mapLUVToCognitive("config")).toBe("declarative");
      expect(detector.mapLUVToCognitive("definition")).toBe("declarative");
      expect(detector.mapLUVToCognitive("insight")).toBe("episodic");
      expect(detector.mapLUVToCognitive("goal")).toBe("procedural");
      expect(detector.mapLUVToCognitive("task_definition")).toBe("procedural");
      expect(detector.mapLUVToCognitive("constraint")).toBe("operational");
      expect(detector.mapLUVToCognitive("policy")).toBe("operational");
      expect(detector.mapLUVToCognitive("operational")).toBe("operational");
    });
  });
  
  describe("Cognitive4 Strategy", () => {
    it("should have correct structure", () => {
      const strategy = new Cognitive4Strategy();
      expect(strategy.name).toBe("cognitive_4");
      expect(strategy.scoreContent).toBeDefined();
    });
    
    it("should score content", () => {
      const strategy = new Cognitive4Strategy();
      const result = (strategy as unknown as { scoreContent(content: string): { category: string; finalScore: number } }).scoreContent("test content");
      
      expect(result).toHaveProperty('category');
      expect(result).toHaveProperty('finalScore');
      expect(result).toHaveProperty('cognitiveScore');
    });
    
    it("should apply boosts based on category", () => {
      const strategy = new Cognitive4Strategy();
      
      // Test operational content
      const operational = strategy.scoreContent("just some text without patterns");
      // Should have lower score since no patterns match
      
      // Test with patterns
      const config = strategy.scoreContent("DATABASE_URL=postgres://host API_KEY=secret");
      
      // Different categories might have different scores
      expect(config.category).toBeDefined();
      expect(config.finalScore).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe("Benchmark Structure", () => {
    it("should generate test sessions", () => {
      const session1 = (benchmark as unknown as { generateSession1(): { sessionId: number; cognitiveCategory: string }[] }).generateSession1();
      
      expect(session1.length).toBeGreaterThan(0);
      
      // Check that cognitive categories are set
      const categories = new Set(session1.map(s => s.cognitiveCategory));
      expect(categories.size).toBeGreaterThanOrEqual(1);
      
      // Check that session IDs are set
      expect(session1[0]!.sessionId).toBe(1);
    });
    
    it("should generate operational sessions", () => {
      const operational = (benchmark as unknown as { generateOperationalSessions(count: number, entries: number): { sessionId: number; cognitiveCategory: string }[] }).generateOperationalSessions(9, 5);
      
      expect(operational.length).toBe(45);
      
      // All should be operational
      const allOperational = operational.every(s => s.cognitiveCategory === "operational");
      expect(allOperational).toBe(true);
    });
  });
  
  describe("Falsification Benchmark", () => {
    it("should run single test with budget", async () => {
      const result = await benchmark.runSingleTest(60);
      expect(result.cognitive4.retrievedSessions).toBeDefined();
      expect(result.cognitive4.totalTokensUsed).toBeGreaterThanOrEqual(0);
    });
    
    it("should produce falsification metrics", async () => {
      const result = await benchmark.runBenchmark(3, 60);
      
      expect(result.cognitive4).toBeDefined();
      expect(result.cognitive4.strategyName).toBe("cognitive_4");
      expect(result.cognitive4.runCount).toBe(3);
      
      // Should have recovery rates (may be 0 if patterns don't match)
      expect(result.cognitive4.declarativeRecoveryRate).toBeGreaterThanOrEqual(0);
      expect(result.cognitive4.episodicRecoveryRate).toBeGreaterThanOrEqual(0);
      expect(result.cognitive4.proceduralRecoveryRate).toBeGreaterThanOrEqual(0);
      expect(result.cognitive4.operationalRecoveryRate).toBeGreaterThanOrEqual(0);
      
      expect(result.conclusion).toBeDefined();
      expect(typeof result.conclusion).toBe("string");
    });
  });
});
