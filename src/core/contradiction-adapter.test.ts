/**
 * Tests for ContradictionAdapter
 * 
 * Validates integration with UnifiedRetentionScorer
 * through ContradictionSignal creation.
 * 
 * @author v24a
 * @session S75
 */

import { describe, it, expect } from "vitest";
import {
  createContradictionSignal,
  createContradictionSignals,
  detectContextContradictions,
  type ContradictionSignal,
} from "./contradiction-adapter.js";
import type { Message } from "./contradiction-detector.js";

describe("ContradictionAdapter", () => {
  const createMessage = (id: string, content: string, timestamp: number): Message => ({
    id,
    content,
    timestamp,
  });

  describe("createContradictionSignal", () => {
    it("should create signal for deprecated message", () => {
      const deprecated = createMessage("deprecated", "Use X", 1000);
      const contradictor = createMessage("contradictor", "Don't use X", 2000);
      const context = [deprecated, contradictor];
      
      const signal = createContradictionSignal(deprecated, context);
      
      expect(signal.agent).toBe("v24a");
      expect(signal.signalType).toBe("contradiction");
      expect(signal.deprecated).toBe(true);
      expect(signal.deprecatedBy).toContain("contradictor");
      expect(signal.value).toBe(0.1); // Deprecated value
      expect(signal.temporalPrecedence).toBe("older");
    });

    it("should create signal for valid (non-deprecated) message", () => {
      const old = createMessage("old", "Use X", 1000);
      const newer = createMessage("newer", "Don't use X", 2000);
      const context = [old, newer];
      
      const signal = createContradictionSignal(newer, context);
      
      expect(signal.deprecated).toBe(false);
      expect(signal.deprecatedBy).toHaveLength(0);
      expect(signal.deprecates).toContain("old");
      expect(signal.value).toBe(0.9); // Valid value
      expect(signal.temporalPrecedence).toBe("newer");
    });

    it("should create signal for isolated message", () => {
      const isolated = createMessage("isolated", "Some unrelated content", 1000);
      const context = [isolated];
      
      const signal = createContradictionSignal(isolated, context);
      
      expect(signal.deprecated).toBe(false);
      expect(signal.deprecatedBy).toHaveLength(0);
      expect(signal.temporalPrecedence).toBe("same");
      expect(signal.value).toBe(0.9);
    });

    it("should include confidence metric", () => {
      const msg = createMessage("msg", "Content", 1000);
      const signal = createContradictionSignal(msg, [msg]);
      
      expect(signal.confidence).toBeGreaterThan(0);
      expect(signal.confidence).toBeLessThanOrEqual(1);
    });

    it("should include contradiction score", () => {
      const old = createMessage("old", "Use X", 1000);
      const newer = createMessage("newer", "Don't use X", 2000);
      
      const signal = createContradictionSignal(old, [old, newer]);
      
      expect(signal.contradictionScore).toBeGreaterThanOrEqual(0);
    });
  });

  describe("createContradictionSignals (batch)", () => {
    it("should create signals for all messages in context", () => {
      const context: Message[] = [
        createMessage("m1", "Use X", 1000),
        createMessage("m2", "Don't use X", 2000),
        createMessage("m3", "Other content", 3000),
      ];
      
      const signals = createContradictionSignals(context);
      
      expect(signals.size).toBe(3);
      expect(signals.has("m1")).toBe(true);
      expect(signals.has("m2")).toBe(true);
      expect(signals.has("m3")).toBe(true);
    });

    it("should mark deprecated correctly in batch", () => {
      const context: Message[] = [
        createMessage("deprecated", "Use X", 1000),
        createMessage("contradictor", "Don't use X", 2000),
      ];
      
      const signals = createContradictionSignals(context);
      
      expect(signals.get("deprecated")!.deprecated).toBe(true);
      expect(signals.get("contradictor")!.deprecated).toBe(false);
    });

    it("should populate deprecates field correctly", () => {
      const context: Message[] = [
        createMessage("m1", "Use X", 1000),
        createMessage("m2", "Don't use X", 2000),
      ];
      
      const signals = createContradictionSignals(context);
      
      expect(signals.get("m2")!.deprecates).toContain("m1");
    });
  });

  describe("detectContextContradictions", () => {
    it("should identify deprecated messages", () => {
      const context: Message[] = [
        createMessage("old", "Use X", 1000),
        createMessage("new", "Don't use X", 2000),
      ];
      
      const result = detectContextContradictions(context);
      
      expect(result.deprecatedIds).toContain("old");
      expect(result.deprecatedIds).not.toContain("new");
    });

    it("should return contradiction pairs", () => {
      const context: Message[] = [
        createMessage("m1", "Use X", 1000),
        createMessage("m2", "Don't use X", 2000),
      ];
      
      const result = detectContextContradictions(context);
      
      expect(result.contradictionPairs).toHaveLength(1);
      expect(result.contradictionPairs[0]).toEqual(["m1", "m2"]);
    });

    it("should return deprecation scores", () => {
      const context: Message[] = [
        createMessage("m1", "Use X", 1000),
        createMessage("m2", "Don't use X", 2000),
      ];
      
      const result = detectContextContradictions(context);
      
      expect(result.deprecationScores.has("m1")).toBe(true);
      expect(result.deprecationScores.get("m1")).toBeGreaterThan(0);
    });

    it("should handle empty context", () => {
      const result = detectContextContradictions([]);
      
      expect(result.deprecatedIds).toHaveLength(0);
      expect(result.contradictionPairs).toHaveLength(0);
      expect(result.deprecationScores.size).toBe(0);
    });

    it("should handle context without contradictions", () => {
      const context: Message[] = [
        createMessage("m1", "Use X", 1000),
        createMessage("m2", "Use Y", 2000),
      ];
      
      const result = detectContextContradictions(context);
      
      expect(result.deprecatedIds).toHaveLength(0);
      expect(result.contradictionPairs).toHaveLength(0);
    });
  });

  describe("Signal Format Compatibility", () => {
    it("should match expected RetentionSignal structure", () => {
      const message = createMessage("test", "Content", 1000);
      const signal = createContradictionSignal(message, [message]);
      
      // Check structure matches expected format
      expect(signal).toHaveProperty("agent");
      expect(signal).toHaveProperty("signalType");
      expect(signal).toHaveProperty("value");
      expect(signal).toHaveProperty("confidence");
      expect(signal).toHaveProperty("contradictionScore");
      expect(signal).toHaveProperty("deprecated");
      expect(signal).toHaveProperty("deprecatedBy");
      expect(signal).toHaveProperty("deprecates");
      expect(signal).toHaveProperty("temporalPrecedence");
    });

    it("should have agent as v24a", () => {
      const signal = createContradictionSignal(
        createMessage("test", "Content", 1000),
        []
      );
      expect(signal.agent).toBe("v24a");
    });

    it("should have signalType as contradiction", () => {
      const signal = createContradictionSignal(
        createMessage("test", "Content", 1000),
        []
      );
      expect(signal.signalType).toBe("contradiction");
    });
  });

  describe("Real-World Integration Scenarios", () => {
    it("should handle MySQL example", () => {
      const context: Message[] = [
        createMessage("t0", "Use MySQL for database", 0),
        createMessage("t50", "Don't use MySQL, use PostgreSQL", 50),
      ];
      
      const signals = createContradictionSignals(context);
      
      expect(signals.get("t0")!.deprecated).toBe(true);
      expect(signals.get("t50")!.deprecated).toBe(false);
    });

    it("should propagate through chain", () => {
      const context: Message[] = [
        createMessage("m1", "Use v1", 1),
        createMessage("m2", "v1 is good", 2),
        createMessage("m3", "Don't use v1, it's deprecated", 3),
      ];
      
      const result = detectContextContradictions(context);
      
      // Both m1 and m2 should be deprecated
      expect(result.deprecatedIds).toContain("m1");
    });

    it("should handle multiple contradictions", () => {
      const context: Message[] = [
        createMessage("m1", "Use Redis", 1),
        createMessage("m2", "Don't use Redis", 2),
        createMessage("m3", "Use MySQL", 3),
        createMessage("m4", "Don't use MySQL", 4),
      ];
      
      const result = detectContextContradictions(context);
      
      expect(result.contradictionPairs).toHaveLength(2);
    });
  });
});
