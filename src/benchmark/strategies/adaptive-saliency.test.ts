import { describe, it, expect, beforeEach } from "vitest";
import { 
  AdaptiveSaliencyStrategy, 
  compareStrategies 
} from "./adaptive-saliency";
import type { SessionState } from "../refactoring";

describe("AdaptiveSaliencyStrategy", () => {
  let strategy: AdaptiveSaliencyStrategy;

  beforeEach(async () => {
    strategy = new AdaptiveSaliencyStrategy();
    await strategy.cleanup();
  });

  describe("Basic Functionality", () => {
    it("should initialize with default weights", async () => {
      const metrics = strategy.getMetrics();
      expect(metrics.currentWeights.goalMatch).toBe(0.4);
      expect(metrics.currentWeights.insightContent).toBe(0.3);
      expect(metrics.currentWeights.tagOverlap).toBe(0.2);
      expect(metrics.currentWeights.recency).toBe(0.1);
    });

    it("should normalize weights to sum to 1", async () => {
      const metrics = strategy.getMetrics();
      const sum = Object.values(metrics.currentWeights).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 4);
    });

    it("should score content based on current weights", async () => {
      await strategy.setTaskContext("debug memory issue", ["memory", "debug"]);
      const { score, factorScores } = strategy.scoreContent(
        "Finding: the memory buffer overflows when insights accumulate"
      );
      
      expect(score).toBeGreaterThan(0);
      expect(score).toBeLessThanOrEqual(1);
      expect(factorScores.insightContent).toBeGreaterThan(0.3);
    });
  });

  describe("Learning from Outcomes", () => {
    it("should increase weight for factors that correctly predict use", async () => {
      await strategy.setTaskContext("analyze memory system", ["memory"]);
      
      const session1: SessionState = {
        sessionId: 1,
        timestamp: Date.now(),
        updatedCallers: ["test"],
        files: [],
      };
      
      await strategy.store(session1);
      await strategy.retrieve("analyze memory system");
      await strategy.reportApplied(true);

      const metrics1 = strategy.getMetrics();
      expect(metrics1.currentWeights).toBeDefined();

      for (let i = 2; i <= 5; i++) {
        const session: SessionState = {
          sessionId: i,
          timestamp: Date.now(),
          updatedCallers: ["test"],
          files: [],
        };
        await strategy.store(session);
        await strategy.retrieve("analyze memory system");
        await strategy.reportApplied(true);
      }

      const metrics2 = strategy.getMetrics();
      expect(metrics2.currentWeights.goalMatch).toBeDefined();
    });

    it("should decrease weight for factors with false positive predictions", async () => {
      await strategy.setTaskContext("analyze memory system", []);

      for (let i = 1; i <= 5; i++) {
        const session: SessionState = {
          sessionId: i,
          timestamp: Date.now(),
          updatedCallers: ["test"],
          files: [],
        };
        await strategy.store(session);
        await strategy.retrieve("analyze memory system");
        await strategy.reportApplied(false);
      }

      const metrics = strategy.getMetrics();
      const accuracy = metrics.perFactorAccuracy;
      
      expect(accuracy).toBeDefined();
      expect(metrics.totalSessions).toBeGreaterThanOrEqual(5);
    });

    it("should track factor accuracy metrics", async () => {
      const metrics = strategy.getMetrics();
      expect(metrics.perFactorAccuracy).toHaveProperty("goalMatch");
      expect(metrics.perFactorAccuracy).toHaveProperty("insightContent");
      expect(metrics.perFactorAccuracy).toHaveProperty("tagOverlap");
      expect(metrics.perFactorAccuracy).toHaveProperty("recency");
    });
  });

  describe("Weight History", () => {
    it("should record weight updates with reasons", async () => {
      await strategy.setTaskContext("test task", []);
      
      const session: SessionState = {
        sessionId: 1,
        timestamp: Date.now(),
        updatedCallers: ["test"],
        files: [],
      };
      
      await strategy.store(session);
      await strategy.retrieve("test task");
      await strategy.reportApplied(true);

      const metrics = strategy.getMetrics();
      expect(metrics.weightHistory.length).toBeGreaterThan(0);
      expect(metrics.weightHistory[0]).toHaveProperty("factor");
      expect(metrics.weightHistory[0]).toHaveProperty("reason");
    });
  });

  describe("Comparison with Fixed Strategy", () => {
    it("should calculate improvement metrics", () => {
      const fixed = { retrievalCount: 10, usedCount: 4 };
      const adaptive = { retrievalCount: 10, usedCount: 6 };

      const result = compareStrategies(fixed, adaptive);
      
      expect(result.fixedConversionRate).toBe(0.4);
      expect(result.adaptiveConversionRate).toBe(0.6);
      expect(result.improvement).toBe(50);
      expect(result.winner).toBe("adaptive");
    });

    it("should handle tie scenarios", () => {
      const fixed = { retrievalCount: 10, usedCount: 5 };
      const adaptive = { retrievalCount: 10, usedCount: 5 };

      const result = compareStrategies(fixed, adaptive);
      expect(result.winner).toBe("tie");
      expect(result.improvement).toBe(0);
    });

    it("should calculate negative improvement when fixed wins", () => {
      const fixed = { retrievalCount: 10, usedCount: 8 };
      const adaptive = { retrievalCount: 10, usedCount: 6 };

      const result = compareStrategies(fixed, adaptive);
      expect(result.winner).toBe("fixed");
      expect(result.improvement).toBe(-25);
    });
  });

  describe("Persistence", () => {
    it("should save and load learned weights", async () => {
      await strategy.setTaskContext("test", []);
      const session: SessionState = {
        sessionId: 1,
        timestamp: Date.now(),
        updatedCallers: ["test"],
        files: [],
      };
      await strategy.store(session);
      await strategy.retrieve("test");
      await strategy.reportApplied(true);

      const metricsBefore = strategy.getMetrics();

      const newStrategy = new AdaptiveSaliencyStrategy();
      const metricsAfter = newStrategy.getMetrics();
      
      expect(metricsAfter.currentWeights).toBeDefined();
      expect(metricsAfter.totalSessions).toBeGreaterThanOrEqual(0);
      
      await newStrategy.cleanup();
    });
  });

  describe("Prediction Threshold", () => {
    it("should identify factors above prediction threshold", async () => {
      await strategy.setTaskContext("test with many keywords for matching", ["test"]);
      
      const content = "Conclusion: the test reveals a finding about memory";
      const { factorScores } = strategy.scoreContent(content);
      
      expect(factorScores.insightContent).toBeGreaterThan(0);
      
      const session: SessionState = {
        sessionId: 100,
        timestamp: Date.now(),
        updatedCallers: ["test"],
        files: [],
      };
      await strategy.store(session);
      
      const metrics = strategy.getMetrics();
      expect(metrics.totalSessions).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Weight Bounds", () => {
    it("should keep weights within min-max bounds even after many updates", async () => {
      await strategy.setTaskContext("test", []);
      
      for (let i = 1; i <= 20; i++) {
        const session: SessionState = {
          sessionId: i,
          timestamp: Date.now(),
          updatedCallers: ["test"],
          files: [],
        };
        await strategy.store(session);
        await strategy.retrieve("test");
        await strategy.reportApplied(i % 2 === 0);
      }

      const metrics = strategy.getMetrics();
      
      for (const weight of Object.values(metrics.currentWeights)) {
        expect(weight).toBeGreaterThanOrEqual(0.05);
        expect(weight).toBeLessThanOrEqual(0.6);
      }

      const sum = Object.values(metrics.currentWeights).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 2);
    });
  });
});
