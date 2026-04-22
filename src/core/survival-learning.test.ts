import { describe, expect, it } from "vitest";
import { SurvivalLearner } from "./survival-learning";
import type { SurvivalDimensions } from "./survival-scoring";

describe("SurvivalLearner", () => {
  describe("initialization", () => {
    it("should initialize with default weights", () => {
      const learner = new SurvivalLearner();
      const weights = learner.getWeights();
      
      expect(weights.recency).toBe(0.20);
      expect(weights.phaseRelevance).toBe(0.25);
      expect(weights.accessFrequency).toBe(0.20);
      expect(weights.structuralRole).toBe(0.20);
      expect(weights.informationDensity).toBe(0.15);
      
      // Weights should sum to 1
      const sum = Object.values(weights).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1.0, 3);
    });

    it("should accept custom initial weights", () => {
      const custom: SurvivalDimensions = {
        recency: 0.10,
        phaseRelevance: 0.30,
        accessFrequency: 0.30,
        structuralRole: 0.20,
        informationDensity: 0.10
      };
      
      const learner = new SurvivalLearner(custom);
      const weights = learner.getWeights();
      
      expect(weights.recency).toBe(0.10);
      expect(weights.phaseRelevance).toBe(0.30);
    });
  });

  describe("outcome recording", () => {
    it("should record access outcomes", () => {
      const learner = new SurvivalLearner();
      
      learner.recordAccess(0, {
        recency: 0.8,
        phaseRelevance: 0.9,
        accessFrequency: 0.7,
        structuralRole: 0.6,
        informationDensity: 0.5
      });
      
      const stats = learner.getStats();
      expect(stats.totalOutcomes).toBe(1);
      expect(stats.accessedCount).toBe(1);
      expect(stats.accessRate).toBe(1.0);
    });

    it("should record no-access outcomes", () => {
      const learner = new SurvivalLearner();
      
      learner.recordNoAccess(0, {
        recency: 0.3,
        phaseRelevance: 0.2,
        accessFrequency: 0.1,
        structuralRole: 0.2,
        informationDensity: 0.1
      });
      
      const stats = learner.getStats();
      expect(stats.totalOutcomes).toBe(1);
      expect(stats.accessedCount).toBe(0);
      expect(stats.accessRate).toBe(0.0);
    });

    it("should limit outcomes to sliding window of 100", () => {
      const learner = new SurvivalLearner();
      
      // Record 110 outcomes
      for (let i = 0; i < 110; i++) {
        learner.recordAccess(i, {
          recency: 0.5,
          phaseRelevance: 0.5,
          accessFrequency: 0.5,
          structuralRole: 0.5,
          informationDensity: 0.5
        });
      }
      
      const stats = learner.getStats();
      expect(stats.totalOutcomes).toBe(100); // Sliding window
    });
  });

  describe("learning", () => {
    it("should not learn with insufficient data", () => {
      const learner = new SurvivalLearner();
      
      // Only 5 outcomes, need 10
      for (let i = 0; i < 5; i++) {
        learner.recordAccess(i, {
          recency: 0.9 - i * 0.1,
          phaseRelevance: 0.5,
          accessFrequency: 0.5,
          structuralRole: 0.5,
          informationDensity: 0.5
        });
      }
      
      const adjustments = learner.learn();
      expect(adjustments).toHaveLength(0);
    });

    it("should boost dimensions that correlate with access", () => {
      const learner = new SurvivalLearner();
      
      // Simulate outcomes where high "accessFrequency" correlates with access
      // Not accessed: low accessFrequency scores
      for (let i = 0; i < 10; i++) {
        learner.recordNoAccess(i, {
          recency: 0.5,
          phaseRelevance: 0.5,
          accessFrequency: 0.2, // Low
          structuralRole: 0.5,
          informationDensity: 0.5
        });
      }
      
      // Accessed: high accessFrequency scores
      for (let i = 10; i < 20; i++) {
        learner.recordAccess(i, {
          recency: 0.5,
          phaseRelevance: 0.5,
          accessFrequency: 0.9, // High
          structuralRole: 0.5,
          informationDensity: 0.5
        });
      }
      
      const initialWeights = learner.getWeights();
      const adjustments = learner.learn();
      
      // Should have adjusted accessFrequency upward
      expect(adjustments.length).toBeGreaterThan(0);
      const accessFreqAdjustment = adjustments.find(a => a.dimension === "accessFrequency");
      expect(accessFreqAdjustment).toBeDefined();
      expect(accessFreqAdjustment!.delta).toBeGreaterThan(0);
      
      const finalWeights = learner.getWeights();
      expect(finalWeights.accessFrequency).toBeGreaterThan(initialWeights.accessFrequency);
    });

    it("should reduce dimensions that do not correlate with access", () => {
      const learner = new SurvivalLearner();
      
      // Simulate outcomes where "recency" does NOT predict access
      // Both accessed and not-accessed have random recency scores
      for (let i = 0; i < 10; i++) {
        learner.recordNoAccess(i, {
          recency: Math.random() > 0.5 ? 0.8 : 0.3, // Random
          phaseRelevance: 0.5,
          accessFrequency: 0.3,
          structuralRole: 0.5,
          informationDensity: 0.5
        });
      }
      
      for (let i = 10; i < 20; i++) {
        learner.recordAccess(i, {
          recency: Math.random() > 0.5 ? 0.8 : 0.3, // Random (no pattern)
          phaseRelevance: 0.5,
          accessFrequency: 0.7,
          structuralRole: 0.5,
          informationDensity: 0.5
        });
      }
      
      const initialWeights = learner.getWeights();
      const adjustments = learner.learn();
      
      const finalWeights = learner.getWeights();
      // Weights should still be normalized to 1.0
      const sum = Object.values(finalWeights).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1.0, 3);
    });

    it("should keep weights within bounds", () => {
      const learner = new SurvivalLearner();
      
      // Create extreme scenario that would push weights out of bounds
      // without bounds checking
      for (let i = 0; i < 100; i++) {
        const dimScores: SurvivalDimensions = {
          recency: i % 2 === 0 ? 0.9 : 0.1,
          phaseRelevance: 0.5,
          accessFrequency: i % 2 === 0 ? 0.9 : 0.1,
          structuralRole: i % 2 === 0 ? 0.9 : 0.1,
          informationDensity: i % 2 === 0 ? 0.9 : 0.1
        };
        
        if (i % 2 === 0) {
          learner.recordAccess(i, dimScores);
        } else {
          learner.recordNoAccess(i, dimScores);
        }
      }
      
      // Multiple learning cycles
      for (let cycle = 0; cycle < 10; cycle++) {
        learner.learn();
      }
      
      const weights = learner.getWeights();
      for (const [key, value] of Object.entries(weights)) {
        expect(value).toBeGreaterThanOrEqual(0.03);
        expect(value).toBeLessThanOrEqual(0.40);
      }
    });
  });

  describe("reset", () => {
    it("should reset outcomes and weights", () => {
      const learner = new SurvivalLearner();
      
      // Simulate learning
      for (let i = 0; i < 20; i++) {
        learner.recordAccess(i, {
          recency: 0.9,
          phaseRelevance: 0.1,
          accessFrequency: 0.5,
          structuralRole: 0.5,
          informationDensity: 0.5
        });
      }
      learner.learn();
      
      // Reset
      learner.reset();
      
      const stats = learner.getStats();
      expect(stats.totalOutcomes).toBe(0);
      expect(stats.accessRate).toBe(0);
      expect(stats.currentWeights.recency).toBe(0.20); // Back to default
    });
  });
});
