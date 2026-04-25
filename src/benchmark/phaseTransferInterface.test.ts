/**
 * Tests for Phase Transfer Interface
 *
 * Validates:
 * 1. Data structure completeness
 * 2. v24a output adaptation works
 * 3. Coverage calculation matches v24b methodology
 * 4. Serialization/deserialization round-trip
 */
import { describe, it, expect } from "vitest";
import {
  adaptV24aOutput,
  serializePhaseTransfer,
  deserializePhaseTransfer,
  calculatePhase2Coverage,
  calculateCorrelation,
} from "./phaseTransferInterface.js";
import type { PhaseTransferProtocol } from "./phaseTransferInterface.js";

describe("Phase Transfer Interface", () => {
  describe("adaptV24aOutput", () => {
    it("should convert v24a message to TransferEpisode format", () => {
      const v24aMessage = {
        id: "msg_0",
        base: 0.666,
        decay: 1,
        boost: 1.6,
        survival: 0.666,
        decision: "keep" as const,
        age: 0,
        type: "task",
        accesses: 3,
      };
      
      const content = "This is a test message about machine learning";
      const episode = adaptV24aOutput(v24aMessage, content, 100, ["ml", "ai", "learning"]);
      
      expect(episode.phase1.messageId).toBe("msg_0");
      expect(episode.phase1.survivalScore).toBe(0.666);
      expect(episode.phase1.episodeType).toBe("task");
      expect(episode.coverage.coverageRatio).toBe(0.666);
      expect(episode.content).toBe(content);
    });
    
    it("should handle default values for optional fields", () => {
      const v24aMessage = {
        id: "msg_1",
        base: 0.5,
        decay: 0.5,
        boost: 1,
        survival: 0.25,
        decision: "maybe" as const,
      };
      
      const episode = adaptV24aOutput(v24aMessage, "test", 10, []);
      
      expect(episode.phase1.age).toBe(0);
      expect(episode.phase1.episodeType).toBe("task");
      expect(episode.phase1.accessCount).toBe(0);
    });
    
    it("should calculate decay state correctly", () => {
      const v24aMessage = {
        id: "msg_2",
        base: 1,
        decay: 0.5,
        boost: 1,
        survival: 0.5,
        decision: "keep" as const,
        age: 60000,
        type: "task",
      };
      
      const episode = adaptV24aOutput(v24aMessage, "test", 100, []);
      
      expect(episode.temporal.decayState).toBeCloseTo(0.6065, 3);
    });
  });
  
  describe("serialize/deserialize", () => {
    it("should round-trip without data loss", () => {
      const protocol: PhaseTransferProtocol = {
        episodes: [
          {
            content: "Test message",
            phase1: {
              messageId: "msg_0",
              age: 1000,
              episodeType: "task",
              accessCount: 2,
              survivalScore: 0.75,
              phase1Decision: "keep",
            },
            coverage: {
              uniqueConcepts: 5,
              totalConcepts: 10,
              coverageRatio: 0.5,
              coverageContribution: 0.3,
              typeHalfLife: 120000,
            },
            temporal: {
              createdAt: 1777118000000,
              lastAccessedAt: 1777118001000,
              decayState: 0.9,
              accessBoost: 1.4,
            },
          },
        ],
        sessionMetadata: {
          sessionId: "test-session",
          timestamp: Date.now(),
          totalMessages: 10,
          survivedCount: 5,
          agent: "v24c",
        },
        phase1Config: {
          maxAge: 300000,
          accessBoostPerRetrieval: 0.2,
          typeHalfLives: {
            task: 120000,
            reasoning: 90000,
          },
        },
      };
      
      const serialized = serializePhaseTransfer(protocol);
      const deserialized = deserializePhaseTransfer(serialized);
      
      expect(deserialized.episodes).toHaveLength(1);
      expect(deserialized.episodes[0].phase1.messageId).toBe("msg_0");
      expect(deserialized.sessionMetadata.agent).toBe("v24c");
    });
  });
  
  describe("calculatePhase2Coverage", () => {
    it("should calculate coverage for unique concepts correctly", () => {
      // ep1: 
      //  - "unique" appears in ep1 AND ep3 -> not unique
      //  - "alpha" appears in all three -> not unique
      //  - "beta" unique to ep1 -> unique
      // So ep1: 1 unique / 3 total = 0.33
      
      // ep2:
      //  - "common" appears in ep2 AND ep3 -> not unique
      //  - "alpha" appears in all three -> not unique
      //  - "gamma" unique to ep2 -> unique
      // So ep2: 1 unique / 3 total = 0.33
      
      // ep3:
      //  - "common" appears in ep2 AND ep3 -> not unique
      //  - "alpha" appears in all three -> not unique
      //  - "delta" unique to ep3 -> unique
      //  - "unique" appears in ep1 AND ep3 -> not unique
      // So ep3: 1 unique / 4 total = 0.25
      
      const episodes = [
        {
          content: "unique alpha beta",
          phase1: { messageId: "ep1" } as any,
          coverage: {} as any,
          temporal: {} as any,
        },
        {
          content: "common alpha gamma",
          phase1: { messageId: "ep2" } as any,
          coverage: {} as any,
          temporal: {} as any,
        },
        {
          content: "common alpha delta unique",
          phase1: { messageId: "ep3" } as any,
          coverage: {} as any,
          temporal: {} as any,
        },
      ];
      
      const coverage = calculatePhase2Coverage(episodes);
      
      expect(coverage["ep1"]).toBeCloseTo(0.33, 1); // beta is unique to ep1
      expect(coverage["ep2"]).toBeCloseTo(0.33, 1); // gamma is unique to ep2
      expect(coverage["ep3"]).toBeCloseTo(0.25, 1); // delta is unique to ep3
    });
    
    it("should return 0 for episodes with no concepts", () => {
      const episodes = [
        {
          content: "a the is",
          phase1: { messageId: "ep1" } as any,
          coverage: {} as any,
          temporal: {} as any,
        },
      ];
      
      const coverage = calculatePhase2Coverage(episodes);
      expect(coverage["ep1"]).toBe(0);
    });
  });
  
  describe("calculateCorrelation", () => {
    it("should calculate perfect positive correlation", () => {
      const scores1 = { a: 1, b: 2, c: 3 };
      const scores2 = { a: 2, b: 4, c: 6 };
      
      const r = calculateCorrelation(scores1, scores2);
      expect(r).toBeCloseTo(1, 5);
    });
    
    it("should calculate perfect negative correlation", () => {
      const scores1 = { a: 1, b: 2, c: 3 };
      const scores2 = { a: 3, b: 2, c: 1 };
      
      const r = calculateCorrelation(scores1, scores2);
      expect(r).toBeCloseTo(-1, 5);
    });
    
    it("should return 0 for insufficient data", () => {
      const scores1 = { a: 1 };
      const scores2 = { a: 1 };
      
      const r = calculateCorrelation(scores1, scores2);
      expect(r).toBe(0);
    });
  });
});
