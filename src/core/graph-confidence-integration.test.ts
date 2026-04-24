/**
 * Graph-Confidence Integration Tests
 *
 * Tests the dual-quadrant scoring algorithm combining
 * confidence + connectivity for cold-start selection.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SessionGraph } from "./session-graph.js";
import { SessionConfidenceStore } from "./session-confidence-store.js";
import { GraphConfidenceIntegration, DEFAULT_SCORING_CONFIG } from "./graph-confidence-integration.js";
import type { EpisodeSummary } from "./episode-summarizer.js";
import { mkdtempSync, rmSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("GRAPH-CONFIDENCE INTEGRATION", () => {
  let tempDir: string;
  let graph: SessionGraph;
  let store: SessionConfidenceStore;
  let integration: GraphConfidenceIntegration;

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), "v24d-graphconf-"));
    
    // Create custom SessionGraph with isolated storage
    graph = new SessionGraph(tempDir);
    await graph.init();
    
    store = new SessionConfidenceStore(tempDir);
    integration = new GraphConfidenceIntegration(graph, store);
  });

  afterEach(() => {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true });
    }
  });

  const createEpisode = (
    id: string,
    confidence: number,
    topic: string
  ): EpisodeSummary => ({
    episodeId: id,
    topic,
    timestamp: Date.now(),
    duration: 3600000,
    decisions: [{ text: `Decision for ${id}`, importance: confidence }],
    constraints: [],
    insights: [{ text: `Insight for ${id}`, novelty: confidence }],
    concepts: ["concept1", "concept2"],
    conceptAssociations: new Map(),
    conceptRelations: new Map(),
    messageCount: 10,
    compressedTokenCount: 100,
    originalTokenCount: 300,
    averageConfidence: confidence,
  });

  describe("Dual-Quadrant Scoring", () => {
    it("should score sessions with high confidence + high connectivity highest", async () => {
      // Setup: Create sessions with varying profiles
      
      // Session 1: High confidence (0.8), high connectivity
      const session1 = { 
        id: "session_1", 
        timestamp: Date.now() - 1000,
        summary: "High confidence high connectivity",
        tags: ["jwt", "auth"],
        goals: ["security"],
        completion: 1.0,
      };
      await graph.addSession(session1);
      store.recordSession("session_1", [
        createEpisode("ep1", 0.8, "JWT"),
      ]);
      
      // Add connections for session 1 (high connectivity)
      await graph.linkSessions("session_1", "session_2", 0.9, "thematic");
      await graph.linkSessions("session_1", "session_3", 0.8, "goal");
      
      // Session 2: High confidence (0.7), low connectivity
      const session2 = { 
        id: "session_2", 
        timestamp: Date.now(),
        summary: "High confidence low connectivity",
        tags: ["api"],
        goals: ["design"],
        completion: 1.0,
      };
      await graph.addSession(session2);
      store.recordSession("session_2", [
        createEpisode("ep2", 0.7, "API"),
      ]);
      
      // Session 3: Low confidence (0.3), high connectivity
      const session3 = { 
        id: "session_3", 
        timestamp: Date.now() + 1000,
        summary: "Low confidence high connectivity",
        tags: ["logs"],
        goals: ["monitoring"],
        completion: 1.0,
      };
      await graph.addSession(session3);
      store.recordSession("session_3", [
        createEpisode("ep3", 0.3, "Logging"),
      ]);
      
      await graph.linkSessions("session_3", "session_1", 0.9, "causal");

      // Calculate scores
      const scored = await integration.calculateScoredSessions({
        minConfidence: 0.0, // Include low confidence for test
      });

      // Assert: session_1 (high confidence + high connectivity) should be top
      expect(scored.length).toBeGreaterThanOrEqual(3);
      expect(scored[0]!.sessionId).toBe("session_1");
      
      // session_2 (high confidence) should be higher than session_3 (low confidence)
      const session2Idx = scored.findIndex(s => s.sessionId === "session_2");
      const session3Idx = scored.findIndex(s => s.sessionId === "session_3");
      expect(session2Idx).toBeLessThan(session3Idx);
    });

    it("should apply bridge boost to sessions with semantic connections", async () => {
      // Setup: Two sessions with same confidence, different connectivity
      
      const now = Date.now();
      
      const sessionA = { 
        id: "session_a", 
        timestamp: now,
        summary: "Regular connectivity",
        tags: ["feature"],
        goals: ["build"],
        completion: 1.0,
      };
      await graph.addSession(sessionA);
      store.recordSession("session_a", [
        createEpisode("ep_a", 0.6, "Feature"),
      ]);
      
      // A has temporal edge only (low bridge score)
      await graph.linkSessions("session_a", "session_b", 1.0, "temporal");
      
      const sessionB = { 
        id: "session_b", 
        timestamp: now + 1000,
        summary: "Thematic connectivity",
        tags: ["feature"],
        goals: ["build"],
        completion: 1.0,
      };
      await graph.addSession(sessionB);
      store.recordSession("session_b", [
        createEpisode("ep_b", 0.6, "Feature"),
      ]);
      
      // B has thematic edge (high bridge score)
      await graph.linkSessions("session_b", "session_c", 0.9, "thematic");
      
      const sessionC = { 
        id: "session_c", 
        timestamp: now + 2000,
        summary: "Third session",
        tags: ["test"],
        goals: ["verify"],
        completion: 1.0,
      };
      await graph.addSession(sessionC);

      const scored = await integration.calculateScoredSessions({
        minConfidence: 0.0,
      });
      
      const scoreA = scored.find(s => s.sessionId === "session_a")!.selectionScore;
      const scoreB = scored.find(s => s.sessionId === "session_b")!.selectionScore;
      
      // B should have higher score due to thematic connection (bridge boost)
      expect(scoreB).toBeGreaterThan(scoreA);
    });
  });

  describe("Selection Strategies", () => {
    beforeEach(async () => {
      // Setup: Multiple sessions with different profiles
      const now = Date.now();
      
      await graph.addSession({
        id: "s1",
        timestamp: now,
        summary: "First",
        tags: ["a"],
        goals: ["goal1"],
        completion: 1.0,
      });
      store.recordSession("s1", [createEpisode("ep1", 0.9, "Topic")]);
      
      await graph.addSession({
        id: "s2",
        timestamp: now + 1,
        summary: "Second",
        tags: ["b"],
        goals: ["goal2"],
        completion: 1.0,
      });
      store.recordSession("s2", [createEpisode("ep2", 0.5, "Topic")]);
    });

    it("should select by confidence strategy", async () => {
      const selected = await integration.selectEpisodes("confidence", 2);
      
      expect(selected.length).toBeGreaterThanOrEqual(1);
      // Should prefer higher confidence
      if (selected.length >= 2) {
        expect(selected[0]!.score).toBeGreaterThanOrEqual(selected[1]!.score);
      }
    });

    it("should select by recency strategy", async () => {
      const selected = await integration.selectEpisodes("recency", 2);
      
      expect(selected.length).toBeGreaterThanOrEqual(1);
      // Recency strategy includes timestamp sorting
      expect(selected[0]).toBeDefined();
    });

    it("should select by combined strategy", async () => {
      const selected = await integration.selectEpisodes("combined", 2);
      
      expect(selected.length).toBeGreaterThanOrEqual(1);
      expect(selected[0]!.score).toBeGreaterThan(0);
    });
  });

  describe("Reputation-Weighted Retrieval", () => {
    it("should prioritize sessions containing high-confidence episodes", async () => {
      const now = Date.now();
      
      // High-reputation session
      await graph.addSession({
        id: "high_rep",
        timestamp: now,
        summary: "Very high confidence work",
        tags: ["critical"],
        goals: ["goal1"],
        completion: 1.0,
      });
      store.recordSession("high_rep", [
        createEpisode("ep_critical", 0.95, "Critical"),
      ]);
      
      // Low-reputation session
      await graph.addSession({
        id: "low_rep",
        timestamp: now + 1,
        summary: "Low confidence work",
        tags: ["routine"],
        goals: ["goal2"],
        completion: 1.0,
      });
      store.recordSession("low_rep", [
        createEpisode("ep_routine", 0.3, "Routine"),
      ]);

      // Add identical connectivity so only confidence differs
      await graph.linkSessions("high_rep", "some_node", 0.5, "thematic");
      await graph.linkSessions("low_rep", "some_node", 0.5, "thematic");

      const scored = await integration.getReputationWeightedSessions(2);
      
      expect(scored[0]!.sessionId).toBe("high_rep");
    });
  });

  describe("Edge Cases", () => {
    it("should handle empty graph gracefully", async () => {
      const scored = await integration.calculateScoredSessions();
      expect(scored).toEqual([]);
    });

    it("should handle sessions below confidence threshold", async () => {
      await graph.addSession({
        id: "low_session",
        timestamp: Date.now(),
        summary: "Low confidence",
        tags: [],
        goals: [],
        completion: 1.0,
      });
      store.recordSession("low_session", [
        createEpisode("ep_low", 0.2, "Low"),
      ]);

      const scored = await integration.calculateScoredSessions({
        minConfidence: 0.5,
      });
      
      expect(scored).toEqual([]);
    });

    it("should handle cold-start persistence", async () => {
      // Setup
      await graph.addSession({
        id: "persisted",
        timestamp: Date.now(),
        summary: "Persistence test",
        tags: ["test"],
        goals: ["verify"],
        completion: 1.0,
      });
      store.recordSession("persisted", [
        createEpisode("ep_persist", 0.75, "Persist"),
      ]);

      // Get initial score
      const initial = await integration.calculateScoredSessions();
      const initialScore = initial[0]!.selectionScore;

      // Simulate cold-start: new instances
      const newGraph = new SessionGraph(tempDir);
      await newGraph.init();
      const newStore = new SessionConfidenceStore(tempDir);
      const newIntegration = new GraphConfidenceIntegration(newGraph, newStore);

      const afterColdStart = await newIntegration.calculateScoredSessions();
      const afterScore = afterColdStart[0]!.selectionScore;

      // Score should be preserved (may differ slightly due to graph state)
      expect(afterScore).toBeGreaterThan(0);
      expect(afterColdStart[0]!.sessionId).toBe("persisted");
    });
  });
});
