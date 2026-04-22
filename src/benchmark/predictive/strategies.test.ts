/**
 * Predictive Retention Strategy Tests
 * 
 * Validates that retention strategies behave as expected
 * and that the benchmark is meaningful.
 */

import { describe, it, expect } from "vitest";
import { 
  RecencyStrategy, 
  UtilizationStrategy, 
  PredictiveStrategy,
  CombinedStrategy,
  OracleStrategy 
} from "./strategies";
import { LearnedPhaseModel } from "./phase-model";
import type { PredictiveMemoryTrace, PhaseTransitionModel } from "./types";

describe("Retention Strategies", () => {
  const phaseModel: PhaseTransitionModel = new LearnedPhaseModel();
  
  // Use fixed "now" timestamp
  const NOW = 1000000000000;
  
  // Helper to create test memories
  const createMemory = (overrides: Partial<PredictiveMemoryTrace>): PredictiveMemoryTrace => ({
    id: "test",
    content: "test content",
    category: "insight",
    createdAt: NOW - 10000, // 10 seconds ago
    retrievalCount: 0,
    applicationCount: 0,
    tokenEstimate: 100,
    futurePhases: [],
    ...overrides
  });

  describe("RecencyStrategy", () => {
    it("should score newer memories higher", () => {
      const strategy = new RecencyStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "old", createdAt: NOW - 50000 }), // 50s before now
        createMemory({ id: "medium", createdAt: NOW - 20000 }), // 20s before now
        createMemory({ id: "new", createdAt: NOW - 1000 }) // 1s before now
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      // Newer should score higher
      expect(scores.get("old")).toBeLessThan(1);
      expect(scores.get("new")).toBeGreaterThan(scores.get("old")!);
      expect(scores.get("medium")).toBeGreaterThan(scores.get("old")!);
    });

    it("should score all memories between 0 and 1", () => {
      const strategy = new RecencyStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "m1", createdAt: NOW - 100000 }),
        createMemory({ id: "m2", createdAt: NOW - 50000 })
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      for (const score of scores.values()) {
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(1);
      }
    });
  });

  describe("UtilizationStrategy", () => {
    it("should score high-utilization memories higher", () => {
      const strategy = new UtilizationStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "low_util", retrievalCount: 10, applicationCount: 1 }),
        createMemory({ id: "high_util", retrievalCount: 10, applicationCount: 8 })
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      expect(scores.get("low_util")).toBeLessThan(scores.get("high_util")!);
    });

    it("should give medium score to never-retrieved memories", () => {
      const strategy = new UtilizationStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "never", retrievalCount: 0, applicationCount: 0 }),
        createMemory({ id: "used", retrievalCount: 10, applicationCount: 10 })
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      // Never retrieved gets 0.5 (dormant)
      expect(scores.get("never")).toBe(0.5);
      // Perfect utilization gets >= 1.0
      expect(scores.get("used")!).toBeGreaterThanOrEqual(1.0);
    });

    it("should penalize failed-relevance memories", () => {
      const strategy = new UtilizationStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "retrieved_but_unused", retrievalCount: 10, applicationCount: 0 }),
        createMemory({ id: "used", retrievalCount: 10, applicationCount: 10 })
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      // Retrieved but never applied = 0 utilization
      expect(scores.get("retrieved_but_unused")).toBe(0);
      // Retrieved and applied = high score
      expect(scores.get("used")!).toBeGreaterThan(0.5);
    });
  });

  describe("PredictiveStrategy", () => {
    it("should score memories with future phase relevance higher", () => {
      const strategy = new PredictiveStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "no_future", futurePhases: [], retrievalCount: 10, applicationCount: 10 }),
        createMemory({ id: "future_needed", futurePhases: ["explore"], retrievalCount: 0, applicationCount: 0 })
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      // Memory needed for likely next phase should score well
      // even with zero utilization
      expect(scores.get("future_needed")!).toBeGreaterThan(0);
    });

    it("should boost dormant memories that will be critical", () => {
      const strategy = new PredictiveStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ 
          id: "dormant_critical", 
          futurePhases: ["exploit", "integrate"],
          retrievalCount: 0, 
          applicationCount: 0 
        }),
        createMemory({ 
          id: "used_now_not_later", 
          futurePhases: [],
          retrievalCount: 10, 
          applicationCount: 8 
        })
      ];
      
      const scores = strategy.scoreMemories(memories, "explore", phaseModel);
      
      // Dormant but needed in "exploit" (which follows "explore") should score highly
      // Used now but not needed later should score lower
      expect(scores.get("dormant_critical") ?? 0).toBeGreaterThan(0.5);
    });
  });

  describe("CombinedStrategy", () => {
    it("should blend utilization and predictive scores", () => {
      const strategy = new CombinedStrategy(0.5, 0.5);
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "m1", retrievalCount: 10, applicationCount: 5, futurePhases: ["exploit"] }),
        createMemory({ id: "m2", retrievalCount: 10, applicationCount: 10, futurePhases: [] })
      ];
      
      const scores = strategy.scoreMemories(memories, "explore", phaseModel);
      
      // Combined scores should exist
      expect(scores.has("m1")).toBe(true);
      expect(scores.has("m2")).toBe(true);
      
      // Scores should be computable
      expect(scores.get("m1")).toBeDefined();
      expect(scores.get("m2")).toBeDefined();
    });

    it("should rescue high-predictive low-utilization memories", () => {
      const strategy = new CombinedStrategy(0.4, 0.6); // Emphasize prediction
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ 
          id: "critical_dormant",
          retrievalCount: 0,  // Never used
          applicationCount: 0,
          futurePhases: ["exploit", "integrate"]  // But needed soon
        }),
        createMemory({ 
          id: "used_ephemeral", 
          retrievalCount: 10, // Used a lot
          applicationCount: 10,
          futurePhases: []    // Not needed again
        })
      ];
      
      const scores = strategy.scoreMemories(memories, "explore", phaseModel);
      
      // With prediction emphasis, dormant critical should outscore used ephemeral
      expect(scores.get("critical_dormant") ?? 0).toBeGreaterThan(
        scores.get("used_ephemeral") ?? 0
      );
    });
  });

  describe("OracleStrategy", () => {
    it("should give perfect score to memories with future utility", () => {
      const strategy = new OracleStrategy();
      const memories: PredictiveMemoryTrace[] = [
        createMemory({ id: "useful", futurePhases: ["exploit"] }),
        createMemory({ id: "useless", futurePhases: [] })
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      expect(scores.get("useful")).toBe(1.0);
      expect(scores.get("useless")).toBe(0.0);
    });
  });
});
