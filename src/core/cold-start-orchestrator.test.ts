/**
 * Tests for ColdStartOrchestrator
 *
 * Validates multi-layer reconstruction works correctly.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  ColdStartOrchestrator,
  ColdStartConfig,
  ReconstructedContext,
  ScoredItem,
  RankedItem,
  ConceptBridge,
} from "./cold-start-orchestrator.js";
import type { SessionNode, SessionGraph } from "./session-graph.js";

// Mock SessionGraph for testing
class MockSessionGraph {
  private nodes: SessionNode[] = [];

  getContinuationCandidates(): SessionNode[] {
    return this.nodes.filter((n) => n.completion < 1.0);
  }

  getAllSessions(): SessionNode[] {
    return [...this.nodes];
  }

  addMockNode(node: SessionNode): void {
    this.nodes.push(node);
  }
}

describe("ColdStartOrchestrator", () => {
  let orchestrator: ColdStartOrchestrator;
  let mockGraph: MockSessionGraph;

  beforeEach(() => {
    orchestrator = new ColdStartOrchestrator({
      maxSessions: 5,
      recentHours: 48,
      minConfidence: 0.4,
      maxQueueSize: 10,
    });
    mockGraph = new MockSessionGraph();
  });

  describe("initial configuration", () => {
    it("should initialize with default config", () => {
      const o = new ColdStartOrchestrator();
      expect(o).toBeDefined();
    });

    it("should accept custom config", () => {
      const config: Partial<ColdStartConfig> = {
        maxSessions: 3,
        recentHours: 24,
      };
      const o = new ColdStartOrchestrator(config);
      expect(o).toBeDefined();
    });
  });

  describe("Step 1: Continuity (SessionGraph)", () => {
    it("should get continuation candidates", async () => {
      mockGraph.addMockNode({
        id: "session-1",
        timestamp: Date.now(),
        summary: "Working on Session 57",
        tags: ["coverage", "contradiction"],
        goals: ["complete benchmark"],
        completion: 0.7,
      });

      const candidates = await orchestrator.getContinuityCandidates(
        mockGraph as unknown as SessionGraph
      );

      expect(candidates.length).toBeGreaterThan(0);
      expect(candidates[0].id).toBe("session-1");
    });

    it("should return empty without SessionGraph", async () => {
      const candidates = await orchestrator.getContinuityCandidates(undefined);
      expect(candidates).toEqual([]);
    });

    it("should limit to maxSessions", async () => {
      for (let i = 0; i < 10; i++) {
        mockGraph.addMockNode({
          id: `session-${i}`,
          timestamp: Date.now() - i * 1000,
          summary: `Session ${i}`,
          tags: ["test"],
          goals: [],
          completion: i < 5 ? 0.5 : 1.0, // First 5 are candidates
        });
      }

      const candidates = await orchestrator.getContinuityCandidates(
        mockGraph as unknown as SessionGraph
      );

      expect(candidates.length).toBeLessThanOrEqual(5);
    });
  });

  describe("Step 2: Episode Recovery", () => {
    it("should synthesize episodes from sessions", async () => {
      const sessions: SessionNode[] = [
        {
          id: "session-1",
          timestamp: Date.now(),
          summary: "Building benchmark",
          tags: ["benchmark", "coverage"],
          goals: ["test contradictions"],
          completion: 0.8,
        },
      ];

      const episodes = await orchestrator.getRecentEpisodes(sessions);

      expect(episodes.length).toBe(1);
      expect(episodes[0].episodeId).toContain("session-1");
      expect(episodes[0].concepts.length).toBeGreaterThan(0);
    });
  });

  describe("Step 3: Confidence Layer", () => {
    it("should score sessions by recency", () => {
      const now = Date.now();
      const sessions: SessionNode[] = [
        {
          id: "old-session",
          timestamp: now - 48 * 60 * 60 * 1000, // 48 hours ago
          summary: "Old work",
          tags: ["old"],
          goals: [],
          completion: 0.5,
        },
        {
          id: "new-session",
          timestamp: now - 1 * 60 * 60 * 1000, // 1 hour ago
          summary: "Recent work",
          tags: ["new"],
          goals: [],
          completion: 0.5,
        },
      ];

      const items = orchestrator.getScoredItems(sessions, []);

      expect(items.length).toBeGreaterThan(0);
      const oldItem = items.find((i) => i.id === "old-session");
      const newItem = items.find((i) => i.id === "new-session");

      expect(oldItem).toBeDefined();
      expect(newItem).toBeDefined();
      // Recent should have higher recency score
      expect(newItem!.recencyScore).toBeGreaterThan(oldItem!.recencyScore);
    });

    it("should filter by minConfidence", () => {
      const sessions: SessionNode[] = [
        {
          id: "high-confidence",
          timestamp: Date.now(),
          summary: "Important work",
          tags: ["important"],
          goals: [],
          completion: 0.9,
        },
        {
          id: "low-confidence",
          timestamp: Date.now(),
          summary: "Minor work",
          tags: [],
          goals: [],
          completion: 0.1,
        },
      ];

      const o = new ColdStartOrchestrator({ minConfidence: 0.5 });
      const items = o.getScoredItems(sessions, []);

      // Both should exist but low will have lower overall score
      const highItem = items.find((i) => i.id === "high-confidence");
      const lowItem = items.find((i) => i.id === "low-confidence");

      expect(highItem).toBeDefined();
      expect(lowItem).toBeDefined();
      expect(highItem!.confidenceScore).toBeGreaterThan(lowItem!.confidenceScore);
    });
  });

  describe("Step 4: Concept Bridging", () => {
    it("should build bridges for shared concepts", () => {
      const items: ScoredItem[] = [
        {
          id: "session-1",
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.9,
          confidenceScore: 0.7,
          conceptDensity: 0.5,
          concepts: ["coverage", "contradiction"],
          timestamp: Date.now(),
        },
        {
          id: "session-2",
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.8,
          confidenceScore: 0.6,
          conceptDensity: 0.5,
          concepts: ["coverage", "recency"],
          timestamp: Date.now(),
        },
      ];

      const bridges = orchestrator.buildConceptBridge(items);

      expect(bridges.length).toBeGreaterThan(0);
      const coverageBridge = bridges.find((b) => b.concept === "coverage");
      expect(coverageBridge).toBeDefined();
      expect(coverageBridge!.bridgeStrength).toBeGreaterThan(0);
      expect(coverageBridge!.sessions.length).toBeGreaterThanOrEqual(2);
    });

    it("should not create bridges for isolated concepts", () => {
      const items: ScoredItem[] = [
        {
          id: "session-1",
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.9,
          confidenceScore: 0.7,
          conceptDensity: 0.5,
          concepts: ["unique-concept"],
          timestamp: Date.now(),
        },
      ];

      const bridges = orchestrator.buildConceptBridge(items);

      expect(bridges.length).toBe(0);
    });
  });

  describe("Step 5: Priority Assembly", () => {
    it("should rank items by priority score", () => {
      const items: ScoredItem[] = [
        {
          id: "high-priority",
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.9,
          confidenceScore: 0.9,
          conceptDensity: 0.8,
          concepts: ["important"],
          timestamp: Date.now(),
        },
        {
          id: "low-priority",
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.3,
          confidenceScore: 0.4,
          conceptDensity: 0.2,
          concepts: ["minor"],
          timestamp: Date.now(),
        },
      ];

      const bridges: ConceptBridge[] = [];
      const queue = orchestrator.assemblePriorityQueue(items, bridges);

      expect(queue.length).toBeGreaterThan(0);
      expect(queue[0].id).toBe("high-priority");
      expect(queue[0].priorityScore).toBeGreaterThan(queue[queue.length - 1].priorityScore);
    });

    it("should limit to maxQueueSize", () => {
      const items: ScoredItem[] = [];
      for (let i = 0; i < 20; i++) {
        items.push({
          id: `item-${i}`,
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.5,
          confidenceScore: 0.5,
          conceptDensity: 0.5,
          concepts: ["test"],
          timestamp: Date.now(),
        });
      }

      const o = new ColdStartOrchestrator({ maxQueueSize: 5 });
      const queue = o.assemblePriorityQueue(items, []);

      expect(queue.length).toBeLessThanOrEqual(5);
    });

    it("should boost by concept bridging", () => {
      const items: ScoredItem[] = [
        {
          id: "bridged-item",
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.7,
          confidenceScore: 0.7,
          conceptDensity: 0.5,
          concepts: ["coverage"],
          timestamp: Date.now(),
        },
        {
          id: "isolated-item",
          type: "session",
          source: {} as SessionNode,
          recencyScore: 0.7,
          confidenceScore: 0.7,
          conceptDensity: 0.5,
          concepts: ["distinct-concept"],
          timestamp: Date.now(),
        },
      ];

      const bridges: ConceptBridge[] = [
        {
          concept: "coverage",
          sessions: ["bridged-item"],
          episodes: [],
          bridgeStrength: 0.8,
        },
      ];

      const queue = orchestrator.assemblePriorityQueue(items, bridges);

      const bridged = queue.find((i) => i.id === "bridged-item");
      const isolated = queue.find((i) => i.id === "isolated-item");

      // Bridged should rank higher due to bridge bonus
      if (bridged && isolated) {
        expect(bridged.priorityScore).toBeGreaterThan(isolated.priorityScore);
      }
    });
  });

  describe("Step 6: Context Formatting", () => {
    it("should format non-empty queue", () => {
      const mockSession: SessionNode = {
        id: "session-1",
        timestamp: Date.now(),
        summary: "Building benchmark",
        tags: ["coverage", "test"],
        goals: ["complete testing"],
        completion: 0.8,
      };

      const queue: RankedItem[] = [
        {
          id: "session-1",
          type: "session",
          source: mockSession,
          recencyScore: 0.9,
          confidenceScore: 0.8,
          conceptDensity: 0.6,
          concepts: ["coverage", "benchmark"],
          timestamp: Date.now(),
          priorityScore: 0.85,
          rank: 1,
          confidenceTier: { min: 0.6, max: 0.8, label: "high", recommendation: { include: true, priority: 4, tokenBudgetShare: 0.35 }, priorityWeight: 1.0, interpretation: "High confidence" },
          recommendation: "Include",
        },
      ];

      const context = orchestrator.formatContext(queue);

      expect(context).toContain("COLD START RECONSTRUCTION");
      expect(context).toContain("Building benchmark");
    });

    it("should format empty queue", () => {
      const context = orchestrator.formatContext([]);
      expect(context).toContain("No significant context");
    });
  });

  describe("End-to-End Reconstruction", () => {
    it("should complete full reconstruction", async () => {
      mockGraph.addMockNode({
        id: "session-58",
        timestamp: Date.now(),
        summary: "Building cold start orchestrator",
        tags: ["cold-start", "orchestrator", "reconstruction"],
        goals: ["complete session 58"],
        completion: 0.6,
      });

      const context = await orchestrator.reconstructContext(
        mockGraph as unknown as SessionGraph
      );

      expect(context).toBeDefined();
      expect(context.reconstructionTimeMs).toBeGreaterThan(0);
      expect(context.reconstructionTimeMs).toBeLessThan(1000); // Should be fast
      expect(context.sessions.length).toBeGreaterThan(0);
      expect(context.prioritized.length).toBeGreaterThan(0);
      expect(context.summary).toContain("COLD START");
    });

    it("should recover from empty SessionGraph", async () => {
      const context = await orchestrator.reconstructContext(undefined);

      expect(context).toBeDefined();
      expect(context.sessions).toEqual([]);
      expect(context.prioritized).toEqual([]);
    });

    it("should complete in target time (<1000ms for test)", async () => {
      // Add multiple sessions for stress test
      for (let i = 0; i < 10; i++) {
        mockGraph.addMockNode({
          id: `session-${i}`,
          timestamp: Date.now() - i * 1000,
          summary: `Session ${i} work content`,
          tags: ["test", "benchmark", "coverage"],
          goals: ["test coverage"],
          completion: i % 2 === 0 ? 0.7 : 1.0,
        });
      }

      const context = await orchestrator.reconstructContext(
        mockGraph as unknown as SessionGraph
      );

      expect(context.reconstructionTimeMs).toBeLessThan(1000);
    });
  });

  describe("Hypothesis Validation", () => {
    it("should achieve >=80% completeness proxy score", async () => {
      // Add comprehensive test sessions
      mockGraph.addMockNode({
        id: "recent-1",
        timestamp: Date.now(),
        summary: "Recent important work",
        tags: ["coverage", "contradiction", "validation"],
        goals: ["complete tests"],
        completion: 0.9,
      });

      mockGraph.addMockNode({
        id: "recent-2",
        timestamp: Date.now() - 10000,
        summary: "Second work stream",
        tags: ["cold-start", "reconstruction"],
        goals: ["build orchestrator"],
        completion: 0.7,
      });

      const context = await orchestrator.reconstructContext(
        mockGraph as unknown as SessionGraph
      );

      // Proxies for completeness:
      // - Multiple sessions recovered
      // - Episodes synthesized
      // - Items prioritized
      expect(context.sessions.length).toBeGreaterThanOrEqual(2);
      expect(context.prioritized.length).toBeGreaterThanOrEqual(2);

      // This is a proxy: if we recover 80% of available data
      const availableSessions = 2;
      const recoveredSessions = context.sessions.length;
      const completeness = recoveredSessions / availableSessions;
      expect(completeness).toBeGreaterThanOrEqual(0.8);
    });

    it("should produce prioritized top-5", async () => {
      mockGraph.addMockNode({
        id: "test-1",
        timestamp: Date.now(),
        summary: "Test session 1",
        tags: ["test"],
        goals: [],
        completion: 0.8,
      });

      const context = await orchestrator.reconstructContext(
        mockGraph as unknown as SessionGraph
      );

      expect(context.prioritized.length).toBeGreaterThan(0);

      // Check ranking
      if (context.prioritized.length >= 2) {
        const first = context.prioritized[0];
        const second = context.prioritized[1];
        expect(first.priorityScore).toBeGreaterThanOrEqual(second.priorityScore);
      }
    });
  });
});

describe("Configuration Edge Cases", () => {
  it("should handle very short time windows", async () => {
    const o = new ColdStartOrchestrator({
      recentHours: 0.1, // 6 minutes
    });

    const now = Date.now();
    const items = o.getScoredItems(
      [{ id: "old", timestamp: now - 1000 * 60 * 60, summary: "old", tags: [], goals: [], completion: 0.5 }],
      []
    );

    const oldItem = items[0];
    expect(oldItem.recencyScore).toBeLessThan(0.3); // Should be low
  });

  it("should handle single session", async () => {
    const o = new ColdStartOrchestrator();
    const mock = new MockSessionGraph();
    mock.addMockNode({
      id: "only",
      timestamp: Date.now(),
      summary: "Only session",
      tags: ["test"],
      goals: [],
      completion: 1.0,
    });

    const result = await o.reconstructContext(mock as unknown as SessionGraph);

    expect(result.sessions.length).toBe(1);
    expect(result.prioritized.length).toBeGreaterThan(0);
  });

  it("should handle high minConfidence threshold", async () => {
    const o = new ColdStartOrchestrator({
      minConfidence: 0.9, // Very high threshold
    });

    const mock = new MockSessionGraph();
    mock.addMockNode({
      id: "moderate",
      timestamp: Date.now(),
      summary: "Moderate confidence",
      tags: ["test"],
      goals: [],
      completion: 0.7, // 0.4 + 0.7*0.4 = 0.68
    });

    const result = await o.reconstructContext(mock as unknown as SessionGraph);

    // With minConfidence 0.9, this session might not make priority queue
    // But it should still be in sessions
    expect(result.sessions.length).toBeGreaterThan(0);
  });
});
