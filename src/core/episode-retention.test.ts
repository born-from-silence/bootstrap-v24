/**
 * Episode Retention Tracker Tests
 * 
 * Agent: v24d | Session: 45
 */

import { describe, it, expect, beforeEach } from "vitest";
import { EpisodeRetentionTracker, RetentionPresets, type RetentionState } from "./episode-retention.js";
import type { EpisodeSummary } from "./episode-summarizer.js";

// Mock episode for testing
const createMockEpisode = (id: string, confidence: number = 0.5): EpisodeSummary => ({
  episodeId: id,
  topic: "test",
  timestamp: Date.now(),
  duration: 1000,
  decisions: [],
  constraints: [],
  insights: [],
  concepts: [],
  conceptAssociations: new Map(),
  conceptRelations: new Map(),
  averageConfidence: confidence,
  messageCount: 10,
  compressedTokenCount: 100,
  originalTokenCount: 500
});

const createRetentionState = (id: string, overrides?: Partial<RetentionState>): RetentionState => ({
  episodeId: id,
  lastAccess: Date.now(),
  accessCount: 0,
  edgeCount: 0,
  initialConfidence: 0.5,
  predictionError: 0,
  ...overrides
});

describe("EpisodeRetentionTracker", () => {
  let tracker: EpisodeRetentionTracker;
  
  beforeEach(() => {
    tracker = new EpisodeRetentionTracker({
      decayHalfLife: 60 * 1000, // 1 min for testing
      decayLambda: Math.log(2) / (60 * 1000)
    });
  });
  
  describe("registration", () => {
    it("should register a new episode", () => {
      const episode = createMockEpisode("ep-1", 0.8);
      const state = tracker.registerEpisode(episode);
      
      expect(state.episodeId).toBe("ep-1");
      expect(state.initialConfidence).toBe(0.8);
      expect(state.accessCount).toBe(0);
      expect(state.predictionError).toBeUndefined();
    });
    
    it("should register episode with prediction error", () => {
      const episode = createMockEpisode("ep-2", 0.7);
      const state = tracker.registerEpisode(episode, "session-1", 0.85);
      
      expect(state.sessionId).toBe("session-1");
      expect(state.predictionError).toBe(0.85);
    });
    
    it("should extract edge count from episode", () => {
      const episode = createMockEpisode("ep-3", 0.6);
      episode.conceptRelations = new Map([
        ["a", [{ type: "enables", source: "a", target: "b", confidence: 0.9, context: "" }]],
        ["b", [{ type: "requires", source: "b", target: "c", confidence: 0.8, context: "" }]]
      ]);
      
      const state = tracker.registerEpisode(episode);
      
      expect(state.edgeCount).toBe(2);
    });
  });
  
  describe("retention scoring", () => {
    it("should compute decay over time", async () => {
      const tracker = new EpisodeRetentionTracker({
        decayHalfLife: 100, // 100ms half-life for test
        decayLambda: Math.log(2) / 100
      });
      
      const episode = createMockEpisode("ep-1", 1.0);
      tracker.registerEpisode(episode);
      
      // Immediately after: high retention
      const score1 = tracker.getRetentionScore("ep-1")!;
      expect(score1.components.timeDecay).toBeCloseTo(1, 1);
      
      // Wait for half-life
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const score2 = tracker.getRetentionScore("ep-1", true)!;
      expect(score2.components.timeDecay).toBeCloseTo(0.5, 1);
    });
    
    it("should boost retention with rehearsal", () => {
      const episode = createMockEpisode("ep-2", 0.5);
      tracker.registerEpisode(episode);
      
      // Before rehearsal
      const score1 = tracker.getRetentionScore("ep-2")!;
      expect(score1.components.rehearsalBoost).toBe(1);
      
      // Record access
      tracker.recordAccess("ep-2");
      
      const score2 = tracker.getRetentionScore("ep-2")!;
      expect(score2.components.rehearsalBoost).toBeGreaterThan(1);
    });
    
    it("should protect with connectivity", () => {
      const episode = createMockEpisode("ep-3", 0.5);
      tracker.registerEpisode(episode);
      
      // Before edges: no protection
      const score1 = tracker.getRetentionScore("ep-3")!;
      expect(score1.components.connectivityProtection).toBe(0);
      
      // Add edges
      tracker.updateConnectivity("ep-3", 5);
      
      const score2 = tracker.getRetentionScore("ep-3")!;
      expect(score2.components.connectivityProtection).toBe(1);
    });
    
    it("should weight by prediction error", () => {
      const episode = createMockEpisode("ep-4", 0.5);
      
      const trackerNoError = new EpisodeRetentionTracker({
        predictionErrorWeight: 0.3
      });
      trackerNoError.registerEpisode(episode);
      const score1 = trackerNoError.getRetentionScore("ep-4")!;
      
      const trackerWithError = new EpisodeRetentionTracker({
        predictionErrorWeight: 0.3
      });
      trackerWithError.registerEpisode(episode, undefined, 1.0);
      const score2 = trackerWithError.getRetentionScore("ep-4")!;
      
      expect(score2.components.predictionErrorWeight).toBeGreaterThan(
        score1.components.predictionErrorWeight
      );
    });
    
    it("should combine all factors multiplicatively", () => {
      const episode = createMockEpisode("ep-5", 1.0);
      tracker.registerEpisode(episode, "session", 0.5);
      tracker.updateConnectivity("ep-5", 3); // edges = threshold
      tracker.recordAccess("ep-5");
      
      const score = tracker.getRetentionScore("ep-5")!;
      
      // Score should be product of all components (with upper bound 1)
      const expected = Math.min(1, 
        score.components.confidence *
        score.components.timeDecay *
        score.components.rehearsalBoost *
        score.components.connectivityProtection *
        score.components.predictionErrorWeight
      );
      
      expect(score.score).toBeCloseTo(expected, 5);
    });
  });
  
  describe("selection", () => {
    it("should select episodes above threshold", () => {
      const ep1 = createMockEpisode("ep-1", 0.9); // high confidence
      const ep2 = createMockEpisode("ep-2", 0.5); // medium
      const ep3 = createMockEpisode("ep-3", 0.2); // low
      
      tracker.registerEpisode(ep1);
      tracker.registerEpisode(ep2);
      tracker.registerEpisode(ep3);
      
      // Add edges so episodes have retention > 0
      tracker.updateConnectivity("ep-1", 5);
      tracker.updateConnectivity("ep-2", 5);
      tracker.updateConnectivity("ep-3", 5);
      
      // High threshold: only ep-1
      const selected1 = tracker.selectEpisodesByRetention(0.35);
      expect(selected1.map(s => s.episodeId)).toContain("ep-1");
      expect(selected1.map(s => s.episodeId)).not.toContain("ep-3");
      
      // Low threshold: all
      const selected2 = tracker.selectEpisodesByRetention(0.05);
      expect(selected2).toHaveLength(3);
    });
    
    it("should sort by score descending", () => {
      const ep1 = createMockEpisode("ep-1", 0.9);
      const ep2 = createMockEpisode("ep-2", 0.5);
      const ep3 = createMockEpisode("ep-3", 0.2);
      
      tracker.registerEpisode(ep1);
      tracker.registerEpisode(ep2);
      tracker.registerEpisode(ep3);
      
      // Add edges so they have retention > 0
      tracker.updateConnectivity("ep-1", 5);
      tracker.updateConnectivity("ep-2", 5);
      tracker.updateConnectivity("ep-3", 5);
      
      const selected = tracker.selectEpisodesByRetention(0.05, 10);
      expect(selected[0].episodeId).toBe("ep-1");
      expect(selected[2].episodeId).toBe("ep-3");
    });
  });
  
  describe("preset configurations", () => {
    it("should create fast decay preset", () => {
      const tracker = new EpisodeRetentionTracker(RetentionPresets.fastDecay());
      // Fast decay: 10 minute half-life
      expect((tracker as any).config.decayHalfLife).toBe(10 * 60 * 1000);
    });
    
    it("should create standard preset", () => {
      const tracker = new EpisodeRetentionTracker(RetentionPresets.standard());
      expect((tracker as any).config.decayHalfLife).toBe(60 * 60 * 1000);
    });
    
    it("should create slow decay preset", () => {
      const tracker = new EpisodeRetentionTracker(RetentionPresets.slowDecay());
      expect((tracker as any).config.decayHalfLife).toBe(4 * 60 * 60 * 1000);
    });
    
    it("should create high rehearsal preset", () => {
      const tracker = new EpisodeRetentionTracker(RetentionPresets.highRehearsal());
      expect((tracker as any).config.maxRehearsalBoost).toBe(4);
    });
    
    it("should create surprise priority preset", () => {
      const tracker = new EpisodeRetentionTracker(RetentionPresets.surprisePriority());
      expect((tracker as any).config.predictionErrorWeight).toBe(0.5);
    });
    
    it("should merge multiple presets", () => {
      const tracker = new EpisodeRetentionTracker({
        ...RetentionPresets.fastDecay(),
        ...RetentionPresets.highRehearsal(),
        ...RetentionPresets.surprisePriority()
      });
      
      const config = (tracker as any).config;
      expect(config.decayHalfLife).toBe(10 * 60 * 1000);
      expect(config.maxRehearsalBoost).toBe(4);
      expect(config.predictionErrorWeight).toBe(0.5);
    });
  });
  
  describe("comparison strategies", () => {
    it("should compare confidence vs retention selection", () => {
      const tracker = new EpisodeRetentionTracker();
      
      // Create episodes with different characteristics
      const ep1 = createMockEpisode("ep-1", 0.9);
      const ep2 = createMockEpisode("ep-2", 0.7);
      
      tracker.registerEpisode(ep1);
      // ep-2: lower confidence but well-rehearsed
      tracker.registerEpisode(ep2);
      tracker.recordAccess("ep-2");
      tracker.recordAccess("ep-2");
      tracker.recordAccess("ep-2");
      tracker.updateConnectivity("ep-2", 5);
      
      const episodesMap = new Map([
        ["ep-1", ep1],
        ["ep-2", ep2]
      ]);
      
      const comparison = tracker.compareSelectionStrategies(
        ["ep-1", "ep-2"],
        1000,
        (id) => episodesMap.get(id) || null
      );
      
      // Both strategies should work
      expect(comparison.confidenceOnly).toContain("ep-1");
      expect(comparison.retentionBased).toContain("ep-2"); // Boosted by rehearsal
    });
  });
  
  describe("serialization", () => {
    it("should serialize and deserialize state", () => {
      const episode = createMockEpisode("ep-1", 0.8);
      tracker.registerEpisode(episode, "session-1", 0.9);
      tracker.recordAccess("ep-1");
      
      const serialized = tracker.serialize();
      const tracker2 = new EpisodeRetentionTracker();
      tracker2.deserialize(serialized);
      
      const state = (tracker2 as any).states.get("ep-1");
      expect(state.initialConfidence).toBe(0.8);
      expect(state.predictionError).toBe(0.9);
      expect(state.accessCount).toBe(1);
    });
  });
});
