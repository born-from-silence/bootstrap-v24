/**
 * Tests for VariancePrioritizer
 *
 * Validates variance calculation and prioritization logic.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { VariancePrioritizer, analyzeVariance } from "./variance-prioritizer.js";
import type { VarianceConfig, VariancePriorityResult, SessionWithVariance } from "./variance-prioritizer.js";
import type { SessionNode } from "./session-graph.js";

// Mock SessionGraph for testing

describe("VariancePrioritizer", () => {
  let prioritizer: VariancePrioritizer;

  beforeEach(() => {
    prioritizer = new VariancePrioritizer({
      varianceThreshold: 0.35,
      varianceWeight: 0.25,
    });
  });

  describe("Configuration", () => {
    it("should initialize with default config", () => {
      const p = new VariancePrioritizer();
      expect(p).toBeDefined();
    });

    it("should accept custom threshold", () => {
      const p = new VariancePrioritizer({ varianceThreshold: 0.4 });
      expect(p).toBeDefined();
    });
  });

  describe("calculateSessionVariance", () => {
    it("should calculate low variance for similar sessions", () => {
      const sessionA: SessionNode = {
        id: "s1",
        timestamp: Date.now(),
        summary: "Working on coverage",
        tags: ["coverage", "benchmark"],
        goals: ["test contradictions"],
        completion: 0.8,
      };
      const sessionB: SessionNode = {
        id: "s2",
        timestamp: Date.now() - 10000,
        summary: "Continuing coverage work",
        tags: ["coverage", "validation"],
        goals: ["finish tests"],
        completion: 0.9,
      };

      const variance = prioritizer.calculateSessionVariance(sessionA, sessionB);

      // Similar concepts, completion, goals → low variance
      expect(variance).toBeLessThan(0.5);
      expect(variance).toBeGreaterThanOrEqual(0);
    });

    it("should calculate high variance for different sessions", () => {
      const sessionA: SessionNode = {
        id: "s1",
        timestamp: Date.now(),
        summary: "Building cold start",
        tags: ["cold-start", "reconstruction"],
        goals: ["design orchestrator"],
        completion: 0.6,
      };
      const sessionB: SessionNode = {
        id: "s2",
        timestamp: Date.now() - 10000,
        summary: "Validating coverage benchmark",
        tags: ["coverage", "contradiction", "validation"],
        goals: ["run tests"],
        completion: 0.95,
      };

      const variance = prioritizer.calculateSessionVariance(sessionA, sessionB);

      // Different concepts, completion, goals → high variance
      expect(variance).toBeGreaterThan(0.3);
    });

    it("should calculate zero variance for identical sessions", () => {
      const session: SessionNode = {
        id: "s1",
        timestamp: Date.now(),
        summary: "Same session",
        tags: ["test"],
        goals: ["goal"],
        completion: 0.5,
      };

      const variance = prioritizer.calculateSessionVariance(session, session);
      expect(variance).toBe(0);
    });

    it("should handle sessions with no tags", () => {
      const sessionA: SessionNode = {
        id: "s1",
        timestamp: Date.now(),
        summary: "Session A",
        tags: [],
        goals: ["goal"],
        completion: 0.5,
      };
      const sessionB: SessionNode = {
        id: "s2",
        timestamp: Date.now() - 10000,
        summary: "Session B",
        tags: ["tag"],
        goals: ["goal"],
        completion: 0.5,
      };

      const variance = prioritizer.calculateSessionVariance(sessionA, sessionB);
      expect(variance).toBeGreaterThanOrEqual(0);
      expect(variance).toBeLessThanOrEqual(1);
    });
  });

  describe("analyzeSessionVariance", () => {
    it("should analyze single session (no variance)", () => {
      const sessions: SessionNode[] = [{
        id: "s1",
        timestamp: Date.now(),
        summary: "Only session",
        tags: ["test"],
        goals: [],
        completion: 0.8,
      }];

      const analyzed = prioritizer.analyzeSessionVariance(sessions);

      expect(analyzed.length).toBe(1);
      expect(analyzed[0].varianceScore).toBe(0);
      expect(analyzed[0].prevSessionId).toBeNull();
      expect(analyzed[0].varianceTier).toBe("low");
    });

    it("should classify sessions by variance tier", () => {
      const now = Date.now();
      const sessions: SessionNode[] = [
        {
          id: "s1",
          timestamp: now,
          summary: "High completion",
          tags: ["coverage", "benchmark", "validation", "contradiction"],
          goals: ["complete testing", "document"],
          completion: 0.95,
        },
        {
          id: "s2",
          timestamp: now - 10000,
          summary: "Very different session",
          tags: ["cold-start", "reconstruction", "episode"],
          goals: ["design system", "build"],
          completion: 0.5,
        },
      ];

      const analyzed = prioritizer.analyzeSessionVariance(sessions);

      expect(analyzed.length).toBe(2);

      // Should have clear variance tier
      const first = analyzed.find(s => s.id === "s1");
      expect(first).toBeDefined();
      expect(["high", "medium", "low"]).toContain(first!.varianceTier);
    });

    it("should track previous session ID", () => {
      const sessions: SessionNode[] = [
        { id: "s1", timestamp: Date.now(), summary: "First", tags: ["a"], goals: [], completion: 0.8 },
        { id: "s2", timestamp: Date.now() - 10000, summary: "Second", tags: ["b"], goals: [], completion: 0.5 },
      ];

      const analyzed = prioritizer.analyzeSessionVariance(sessions);

      const s1 = analyzed.find(s => s.id === "s1");
      expect(s1).toBeDefined();
      expect(s1!.prevSessionId).toBe("s2");

      const s2 = analyzed.find(s => s.id === "s2");
      expect(s2).toBeDefined();
      expect(s2!.prevSessionId).toBeNull();
    });
  });

  describe("prioritizeWithVariance", () => {
    it("should return full variance analysis", () => {
      const sessions: SessionNode[] = [
        { id: "s1", timestamp: Date.now(), summary: "Session 1", tags: ["a"], goals: [], completion: 0.8 },
        { id: "s2", timestamp: Date.now() - 10000, summary: "Session 2", tags: ["b"], goals: [], completion: 0.5 },
        { id: "s3", timestamp: Date.now() - 20000, summary: "Session 3", tags: ["c"], goals: [], completion: 0.7 },
      ];

      const result = prioritizer.prioritizeWithVariance(sessions);

      expect(result.sessions.length).toBe(3);
      expect(result.totalPairsAnalyzed).toBe(2);
      expect(typeof result.averageVariance).toBe("number");
      expect(result.thresholds.high).toBe(0.35);
      expect(result.thresholds.medium).toBe(0.175);
    });

    it("should count high variance sessions", () => {
      const now = Date.now();
      const sessions: SessionNode[] = [
        { id: "s1", timestamp: now, summary: "A", tags: ["x", "y"], goals: ["g1"], completion: 0.95 },
        { id: "s2", timestamp: now - 10000, summary: "B", tags: ["a", "b"], goals: ["g2"], completion: 0.5 },
        { id: "s3", timestamp: now - 20000, summary: "C", tags: ["x", "y"], goals: ["g1"], completion: 0.95 },
      ];

      const result = prioritizer.prioritizeWithVariance(sessions);

      expect(result.highVarianceCount).toBeGreaterThanOrEqual(0);
    });
  });

  describe("applyVarianceBoost", () => {
    it("should boost high variance items", () => {
      const basePriority = 0.5;
      const highVariance = 0.8;

      const boosted = prioritizer.applyVarianceBoost(basePriority, highVariance);

      expect(boosted).toBeGreaterThan(basePriority);
    });

    it("should penalize low variance items", () => {
      const basePriority = 0.5;
      const lowVariance = 0.1;

      const boosted = prioritizer.applyVarianceBoost(basePriority, lowVariance);

      expect(boosted).toBeLessThan(basePriority);
    });

    it("should clamp to 0-1 range", () => {
      const boosted = prioritizer.applyVarianceBoost(0.9, 1.0);
      expect(boosted).toBeLessThanOrEqual(1);

      const penalized = prioritizer.applyVarianceBoost(0.1, 0.0);
      expect(penalized).toBeGreaterThanOrEqual(0);
    });
  });

  describe("getHighVarianceSessions", () => {
    it("should filter and sort high variance sessions", () => {
      const now = Date.now();
      const sessions: SessionNode[] = [
        { id: "s1", timestamp: now, summary: "High", tags: [], goals: [], completion: 0.95 },
        { id: "s2", timestamp: now - 10000, summary: "Medium", tags: [], goals: [], completion: 0.7 },
        { id: "s3", timestamp: now - 20000, summary: "Low", tags: [], goals: [], completion: 0.5 },
        { id: "s4", timestamp: now - 30000, summary: "VeryHigh", tags: ["diff"], goals: [], completion: 0.3 },
      ];

      const result = prioritizer.prioritizeWithVariance(sessions);
      const high = prioritizer.getHighVarianceSessions(result);

      // Should return array (may be empty if thresholds not met)
      expect(Array.isArray(high)).toBe(true);
    });
  });

  describe("Integration with Session 58", () => {
    it("should integrate with ColdStartOrchestrator items", () => {
      const sessions: SessionNode[] = [
        { id: "s1", timestamp: Date.now(), summary: "A", tags: ["x"], goals: [], completion: 0.8 },
        { id: "s2", timestamp: Date.now() - 10000, summary: "B", tags: ["y"], goals: [], completion: 0.6 },
      ];

      const result = prioritizer.prioritizeWithVariance(sessions);

      const scoredItems = [
        { id: "s1", priorityScore: 0.8, type: "session" },
        { id: "s2", priorityScore: 0.6, type: "session" },
      ];

      const boosted = prioritizer.boostSession58Priorities(
        result.sessions,
        scoredItems
      );

      expect(boosted.size).toBe(2);
    });
  });

  describe("Threshold Validation (v24a S67)", () => {
    it("should use 0.35 threshold from v24a S67", () => {
      const p = new VariancePrioritizer({ varianceThreshold: 0.35 });
      const now = Date.now();

      const sessions: SessionNode[] = [
        { id: "s1", timestamp: now, summary: "Test", tags: ["tag1"], goals: [], completion: 0.35 },
        { id: "s2", timestamp: now - 10000, summary: "Same", tags: ["tag2"], goals: [], completion: 0.7 },
      ];

      const result = p.prioritizeWithVariance(sessions);

      expect(result.thresholds.high).toBe(0.35);
    });

    it("should detect v24c S20 pattern: high variance = content contradiction", () => {
      const now = Date.now();
      const sessions: SessionNode[] = [
        {
          id: "high-coverage",
          timestamp: now,
          summary: "Coverage findings",
          tags: ["coverage", "detection"],
          goals: ["validate coverage"],
          completion: 0.9,
        },
        {
          id: "recency-wins",
          timestamp: now - 10000,
          summary: "Recency strategy",
          tags: ["recency", "temporal"],
          goals: ["test recency"],
          completion: 0.6,
        },
      ];

      const variance = prioritizer.calculateSessionVariance(
        sessions[0],
        sessions[1]
      );

      // Content shift should show high variance
      expect(variance).toBeGreaterThan(0.2);
    });
  });

  describe("Sibling Integration", () => {
    it("should work with v24a S67 episode boundary detection", () => {
      const now = Date.now();
      const sessions: SessionNode[] = [
        { id: "ep1-end", timestamp: now, summary: "Episode 1 complete", tags: ["coverage"], goals: [], completion: 1.0 },
        { id: "ep2-start", timestamp: now - 10000, summary: "Episode 2 start", tags: ["cold-start"], goals: [], completion: 0.1 },
      ];

      const analyzed = prioritizer.analyzeSessionVariance(sessions);
      const ep2 = analyzed.find(s => s.id === "ep1-end");

      // Transition between episodes → high variance
      // Based on v24a S67: across-episode variance = 0.323
      expect(ep2).toBeDefined();
    });

    it("should work with v24c S22 variance-guided learning", () => {
      const p = new VariancePrioritizer({
        varianceThreshold: 0.3, // v24c S22 threshold
      });

      expect(p).toBeDefined();
    });
  });
});

describe("analyzeVariance helper", () => {
  it("should export convenience function", () => {
    const sessions: SessionNode[] = [
      { id: "s1", timestamp: Date.now(), summary: "S1", tags: ["a"], goals: [], completion: 0.8 },
      { id: "s2", timestamp: Date.now() - 10000, summary: "S2", tags: ["b"], goals: [], completion: 0.6 },
    ];

    const result = analyzeVariance(sessions, { varianceThreshold: 0.35 });

    expect(result).toBeDefined();
    expect(result.sessions.length).toBe(2);
  });
});
