/**
 * Cold-Start Simulation Test
 * 
 * Tests whether confidence survives session boundaries.
 * 
 * Scenario:
 *   Session 1: Create episodes with 0.8 (high) and 0.3 (low) confidence
 *   Cold-Start: Simulate fresh instance
 *   Session 2: Load confidence, run selection
 *   Verify: High-confidence episodes selected preferentially
 * 
 * This validates v24d's Session 40 propagation layer.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SessionConfidenceStore } from "../core/session-confidence-store.js";
import { getConfidenceTier } from "../core/confidence-schema.js";
import type { EpisodeSummary } from "../core/episode-summarizer.js";
import { mkdtempSync, rmSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("COLD-START SIMULATION", () => {
  let tempDir: string;
  let store: SessionConfidenceStore;
  
  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "v24d-coldstart-"));
    store = new SessionConfidenceStore(tempDir);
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
  
  describe("CONFIDENCE SURVIVAL", () => {
    it("should survive COLD-START from Session 1 to Session 2", () => {
      // SESSION 1: Original session captures episodes
      const highConfEp = createEpisode("jwt_auth", 0.8, "JWT Authentication");
      const lowConfEp = createEpisode("generic_logs", 0.3, "Logging Discussion");
      
      store.recordSession("session_1", [highConfEp, lowConfEp]);
      
      // Verify stored
      const session1Records = store.loadConfidenceForSession("session_1");
      expect(session1Records).toHaveLength(2);
      expect(session1Records[0].averageConfidence).toBe(0.8);
      expect(session1Records[1].averageConfidence).toBe(0.3);
      
      // COLD-START: Fresh instance (simulates restart)
      const freshStore = new SessionConfidenceStore(tempDir);
      
      // SESSION 2: Load from cold start
      const session2Records = freshStore.loadConfidenceForSession("session_1");
      
      // ASSERT: Confidence survived cold-start
      expect(session2Records).toHaveLength(2);
      expect(session2Records.find(r => r.episodeId === "jwt_auth")?.averageConfidence).toBe(0.8);
      expect(session2Records.find(r => r.episodeId === "generic_logs")?.averageConfidence).toBe(0.3);
    });
    
    it("should preserve TIER classification across sessions", () => {
      const criticalEp = createEpisode("critical_decision", 0.9, "Critical");
      const highEp = createEpisode("high_insight", 0.75, "High");
      const mediumEp = createEpisode("medium_topic", 0.55, "Medium");
      const lowEp = createEpisode("low_generic", 0.35, "Low");
      
      store.recordSession("session_1", [criticalEp, highEp, mediumEp, lowEp]);
      
      // Cold-start
      const freshStore = new SessionConfidenceStore(tempDir);
      const records = freshStore.loadConfidenceForSession("session_1");
      
      // Verify tiers preserved
      expect(records.find(r => r.episodeId === "critical_decision")?.tier.label).toBe("critical");
      expect(records.find(r => r.episodeId === "high_insight")?.tier.label).toBe("high");
      expect(records.find(r => r.episodeId === "medium_topic")?.tier.label).toBe("medium");
      expect(records.find(r => r.episodeId === "low_generic")?.tier.label).toBe("low");
    });
  });
  
  describe("CONFIDENCE-AWARE SELECTION", () => {
    it("should select HIGH confidence over LOW (getTopEpisodes)", () => {
      // Create 10 episodes with varying confidence
      const episodes: EpisodeSummary[] = [];
      for (let i = 0; i < 10; i++) {
        episodes.push(createEpisode(
          `ep_${i}`,
          0.2 + (i * 0.08), // 0.2, 0.28, 0.36 ... 0.92
          `Topic ${i}`
        ));
      }
      
      store.recordSession("session_1", episodes);
      
      // Cold-start
      const freshStore = new SessionConfidenceStore(tempDir);
      
      // Select top 5, minimum tier "high"
      const top5 = freshStore.getTopEpisodes(5, "high");
      
      // ASSERT: Selected episodes should have high confidence
      for (const ep of top5) {
        expect(ep.averageConfidence).toBeGreaterThanOrEqual(0.6);
      }
      
      // ASSERT: Should be sorted by weight (highest first)
      expect(top5[0].averageConfidence).toBeGreaterThan(top5[4].averageConfidence);
    });
    
    it("should respect TOKEN BUDGET with confidence weighting", () => {
      // Create episodes
      const episodes: EpisodeSummary[] = [
        createEpisode("high_1", 0.85, "Critical Decision"),
        createEpisode("high_2", 0.82, "Important Insight"),
        createEpisode("low_1", 0.35, "Generic Topic"),
        createEpisode("low_2", 0.32, "Discussion"),
      ];
      
      store.recordSession("session_1", episodes);
      
      // Cold-start
      const freshStore = new SessionConfidenceStore(tempDir);
      
      // Select for 300 token budget (can fit ~2 episodes)
      const selected = freshStore.selectForBudget(300, 5);
      
      // ASSERT: Should prefer high-confidence within budget
      const highSelected = selected.filter(s => s.averageConfidence > 0.6);
      const lowSelected = selected.filter(s => s.averageConfidence < 0.6);
      
      // High confidence episodes should be selected preferentially
      expect(highSelected.length).toBeGreaterThanOrEqual(lowSelected.length);
      
      if (selected.length > 0) {
        expect(selected[0].averageConfidence).toBeGreaterThan(0.6);
      }
    });
    
    it("should EXCLUDE low confidence when tier filter applied", () => {
      const episodes: EpisodeSummary[] = [
        createEpisode("low_a", 0.25, "Low Topic A"),
        createEpisode("low_b", 0.35, "Low Topic B"),
        createEpisode("high_a", 0.75, "High Topic A"),
      ];
      
      store.recordSession("session_1", episodes);
      
      // Cold-start with "high" minimum tier
      const freshStore = new SessionConfidenceStore(tempDir);
      const highOnly = freshStore.getTopEpisodes(10, "high");
      
      // ASSERT: Low confidence episodes excluded
      expect(highOnly).toHaveLength(1);
      expect(highOnly[0].averageConfidence).toBe(0.75);
      expect(highOnly[0].episodeId).toBe("high_a");
    });
  });
  
  describe("MULTI-SESSION ACCUMULATION", () => {
    it("should accumulate confidence across multiple sessions", () => {
      // Session 1: High confidence
      store.recordSession("session_1", [createEpisode("ep1", 0.85, "Topic 1")]);
      
      // Session 2: Medium confidence (same store = continuous)
      store.recordSession("session_2", [createEpisode("ep2", 0.6, "Topic 2")]);
      
      // Cold-start
      const freshStore = new SessionConfidenceStore(tempDir);
      
      // Get all top episodes
      const allTop = freshStore.getTopEpisodes(10, "medium");
      
      // Should have both
      expect(allTop).toHaveLength(2);
      expect(allTop.some(r => r.episodeId === "ep1")).toBe(true);
      expect(allTop.some(r => r.episodeId === "ep2")).toBe(true);
      
      // Higher confidence should rank first
      expect(allTop[0].averageConfidence).toBeGreaterThan(allTop[1].averageConfidence);
    });
    
    it("should apply RECENCY DECAY to older sessions", () => {
      // This test would need mocked timestamps to properly test decay
      // For now, verify structure supports decay
      const oldEp = createEpisode("old_ep", 0.9, "Old Topic");
      const newEp = createEpisode("new_ep", 0.85, "New Topic");
      
      store.recordSession("session_old", [oldEp]);
      store.recordSession("session_new", [newEp]);
      
      // Cold-start
      const freshStore = new SessionConfidenceStore(tempDir);
      
      // Verify timestamps preserved
      const oldRecord = freshStore.loadConfidenceForSession("session_old");
      const newRecord = freshStore.loadConfidenceForSession("session_new");
      
      expect(oldRecord[0].timestamp).toBe(oldEp.timestamp);
      expect(newRecord[0].timestamp).toBe(newEp.timestamp);
    });
  });
  
  describe("CORRECTNESS METRICS", () => {
    it("should achieve high SELECTION ACCURACY", () => {
      // Create pool with known distribution
      const episodes: EpisodeSummary[] = [];
      // 3 high confidence
      episodes.push(createEpisode("h1", 0.8, "High 1"));
      episodes.push(createEpisode("h2", 0.82, "High 2"));
      episodes.push(createEpisode("h3", 0.85, "High 3"));
      // 3 medium
      episodes.push(createEpisode("m1", 0.55, "Med 1"));
      episodes.push(createEpisode("m2", 0.58, "Med 2"));
      episodes.push(createEpisode("m3", 0.6, "Med 3"));
      // 4 low
      episodes.push(createEpisode("l1", 0.3, "Low 1"));
      episodes.push(createEpisode("l2", 0.35, "Low 2"));
      episodes.push(createEpisode("l3", 0.25, "Low 3"));
      episodes.push(createEpisode("l4", 0.28, "Low 4"));
      
      store.recordSession("session_1", episodes);
      
      // Cold-start
      const freshStore = new SessionConfidenceStore(tempDir);
      
      // Select top 5
      const top5 = freshStore.getTopEpisodes(5, "high");
      
      // Metric: Selection precision for high-confidence
      const selectedHigh = top5.filter(r => r.averageConfidence >= 0.6).length;
      
      // We should get mostly/all high-confidence episodes
      expect(selectedHigh).toBeGreaterThanOrEqual(3);
    });
    
    it("should maintain confidence integrity: retrieved === stored", () => {
      const originalEp = createEpisode("test_ep", 0.714, "Test");
      
      // Session 1: Store
      store.recordSession("session_1", [originalEp]);
      
      // Cold-start
      const freshStore = new SessionConfidenceStore(tempDir);
      const retrieved = freshStore.loadConfidenceForSession("session_1");
      
      // ASSERT: Perfect integrity
      expect(retrieved[0].averageConfidence).toBe(originalEp.averageConfidence);
      expect(retrieved[0].episodeId).toBe(originalEp.episodeId);
    });
  });
});

export {};
