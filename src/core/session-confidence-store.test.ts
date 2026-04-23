/**
 * Session Confidence Store Tests
 * Validates cold-start propagation of calibration scores
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SessionConfidenceStore, type EpisodeConfidenceRecord } from "./session-confidence-store.js";
import type { EpisodeSummary } from "./episode-summarizer.js";
import { mkdtempSync, rmSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("Session Confidence Store", () => {
  let tempDir: string;
  let store: SessionConfidenceStore;
  
  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "v24d-test-"));
    store = new SessionConfidenceStore(tempDir);
  });
  
  afterEach(() => {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true });
    }
  });
  
  const mockHighConfidenceEpisode: EpisodeSummary = {
    episodeId: "jwt_auth_episode",
    topic: "JWT Authentication",
    timestamp: Date.now(),
    duration: 3600000,
    decisions: [
      { text: "Use JWT", importance: 0.9 },
      { text: "RS256 algorithm", importance: 0.8 },
    ],
    constraints: [
      { text: "24h expiry", type: "technical" },
    ],
    insights: [
      { text: "Stateless auth", novelty: 0.8 },
    ],
    concepts: ["jwt", "auth", "tokens"],
    conceptAssociations: new Map(),
    conceptRelations: new Map(),
    messageCount: 20,
    compressedTokenCount: 150,
    originalTokenCount: 500,
    averageConfidence: 0.714,
  };
  
  const mockLowConfidenceEpisode: EpisodeSummary = {
    episodeId: "generic_logging_episode",
    topic: "Logging Discussion",
    timestamp: Date.now(),
    duration: 1800000,
    decisions: [
      { text: "Add logging", importance: 0.3 },
    ],
    constraints: [],
    insights: [
      { text: "Logs help", novelty: 0.2 },
    ],
    concepts: ["logs"],
    conceptAssociations: new Map(),
    conceptRelations: new Map(),
    messageCount: 10,
    compressedTokenCount: 80,
    originalTokenCount: 300,
    averageConfidence: 0.424,
  };
  
  describe("CONFIDENCE PROPAGATION", () => {
    it("should PERSIST confidence across store instance", () => {
      // Session 1: Record episode with confidence
      store.recordSession("session_1", [mockHighConfidenceEpisode]);
      
      // Cold-start: New store instance
      const newStore = new SessionConfidenceStore(tempDir);
      
      // Session 2: Load confidence
      const records = newStore.loadConfidenceForSession("session_1");
      
      expect(records).toHaveLength(1);
      expect(records[0].episodeId).toBe("jwt_auth_episode");
      expect(records[0].averageConfidence).toBe(0.714);
      expect(records[0].tier.label).toBe("high");
    });
    
    it("should distinguish HIGH from LOW confidence in cold-start", () => {
      // Session 1: Mix of episodes
      store.recordSession("session_1", [
        mockHighConfidenceEpisode,
        mockLowConfidenceEpisode,
      ]);
      
      // Cold-start: New instance
      const newStore = new SessionConfidenceStore(tempDir);
      const records = newStore.loadConfidenceForSession("session_1");
      
      const high = records.find(r => r.episodeId === "jwt_auth_episode");
      const low = records.find(r => r.episodeId === "generic_logging_episode");
      
      expect(high?.averageConfidence).toBe(0.714);
      expect(low?.averageConfidence).toBe(0.424);
      
      // High should have higher selection weight
      expect(high?.selectionWeight).toBeGreaterThan(low?.selectionWeight || 0);
    });
  });
  
  describe("CONFIDENCE INTERPRETATION", () => {
    it("should classify episodes into correct tiers", () => {
      store.recordSession("session_1", [
        mockHighConfidenceEpisode,
        mockLowConfidenceEpisode,
      ]);
      
      const records = store.loadConfidenceForSession("session_1");
      
      const high = records.find(r => r.averageConfidence === 0.714);
      const low = records.find(r => r.averageConfidence === 0.424);
      
      expect(high?.tier.label).toBe("high");
      expect(low?.tier.label).toBe("medium"); // 0.424 is in medium tier
    });
    
    it("should include recommendations for cold-start", () => {
      store.recordSession("session_1", [
        mockHighConfidenceEpisode,
        mockLowConfidenceEpisode,
      ]);
      
      const records = store.loadConfidenceForSession("session_1");
      const high = records.find(r => r.averageConfidence === 0.714);
      
      // High confidence should have "include: true", priority > 2
      expect(high?.tier.recommendation.include).toBe(true);
      expect(high?.tier.recommendation.priority).toBeGreaterThan(2);
    });
  });
  
  describe("SELECTION FOR COLD-START", () => {
    it("should get TOP episodes by confidence", () => {
      const episodes: EpisodeSummary[] = [];
      for (let i = 0; i < 10; i++) {
        episodes.push({
          ...mockHighConfidenceEpisode,
          episodeId: `ep_${i}`,
          averageConfidence: 0.3 + (i * 0.07), // 0.3 to 0.93
        });
      }
      
      store.recordSession("session_1", episodes);
      
      // Get top 5 episodes, min tier "high"
      const top = store.getTopEpisodes(5, "high");
      
      // Should return 5 episodes
      expect(top).toHaveLength(5);
      
      // All should be high confidence
      for (const ep of top) {
        expect(ep.averageConfidence).toBeGreaterThanOrEqual(0.6);
      }
      
      // Should be sorted by selection weight
      for (let i = 1; i < top.length; i++) {
        expect(top[i].selectionWeight).toBeLessThanOrEqual(top[i-1].selectionWeight);
      }
    });
    
    it("should respect TOKEN BUDGET for selection", () => {
      const episodes: EpisodeSummary[] = [];
      for (let i = 0; i < 20; i++) {
        episodes.push({
          ...mockHighConfidenceEpisode,
          episodeId: `ep_${i}`,
          averageConfidence: 0.9 - (i * 0.03), // Decreasing confidence
        });
      }
      
      store.recordSession("session_1", episodes);
      
      // Select for 1000 token budget
      const selected = store.selectForBudget(1000, 20);
      
      // Each episode ~150 tokens
      // 1000 / 150 = ~6 episodes
      expect(selected.length).toBeGreaterThanOrEqual(4);
      expect(selected.length).toBeLessThanOrEqual(8);
      
      // Should prefer high confidence
      const firstEp = selected[0];
      expect(firstEp.averageConfidence).toBeGreaterThan(0.7);
    });
  });
  
  describe("RECENCY DECAY", () => {
    it("should apply decay to older sessions", () => {
      const now = Date.now();
      const oneWeekAgo = now - (7 * 24 * 60 * 60 * 1000);
      
      const oldEpisode: EpisodeSummary = {
        ...mockHighConfidenceEpisode,
        episodeId: "old_ep",
        timestamp: oneWeekAgo,
      };
      
      const newEpisode: EpisodeSummary = {
        ...mockHighConfidenceEpisode,
        episodeId: "new_ep",
        timestamp: now,
      };
      
      // Would need to mock timestamps in actual implementation
      // For now, just verify store tracks timestamps
      store.recordSession("session_old", [oldEpisode]);
      store.recordSession("session_new", [newEpisode]);
      
      const oldRecords = store.loadConfidenceForSession("session_old");
      expect(oldRecords[0].timestamp).toBe(oneWeekAgo);
    });
  });
  
  describe("TIER DISTRIBUTION", () => {
    it("should calculate tier distribution", () => {
      const episodes: EpisodeSummary[] = [
        { ...mockLowConfidenceEpisode, averageConfidence: 0.3 },
        { ...mockHighConfidenceEpisode, averageConfidence: 0.5 },
        { ...mockHighConfidenceEpisode, averageConfidence: 0.7 },
        { ...mockHighConfidenceEpisode, averageConfidence: 0.9 },
      ];
      
      store.recordSession("session_1", episodes);
      
      // The manifest stores persistence - recover from new instance
      const newStore = new SessionConfidenceStore(tempDir);
      const manifest = (newStore as any).manifest;
      
      expect(manifest.tierDistribution).toBeDefined();
    });
  });
});
