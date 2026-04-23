/**
 * Tests for Episode → Patch Adapter
 * 
 * Validates:
 * - EpisodeSummary converts correctly to MemoryPatch
 * - Semantic distance calculation distinguishes related/unrelated content
 * - Navigation scores reflect episode quality
 */

import { describe, it, expect } from "vitest";
import type { EpisodeSummary, Decision, Insight } from "../episode-summarizer";
import { 
  episodeToPatch, 
  calculateSemanticDistance, 
  calculateNavigationScore 
} from "./episode-patch-adapter";

const createMockEpisode = (overrides: Partial<EpisodeSummary> = {}): EpisodeSummary => ({
  episodeId: "ep-1",
  topic: "auth",
  timestamp: Date.now() - 3600000,
  duration: 300000,
  decisions: [],
  constraints: [],
  insights: [],
  concepts: ["jwt", "token", "auth"],
  conceptAssociations: new Map(),
  messageCount: 10,
  compressedTokenCount: 50,
  originalTokenCount: 200,
  ...overrides,
});

describe("Episode-to-Patch Adapter", () => {
  describe("episodeToPatch", () => {
    it("should convert basic episode to patch", () => {
      const episode = createMockEpisode();
      const patch = episodeToPatch(episode);

      expect(patch.id).toBe("episode-ep-1");
      expect(patch.episode).toBe("auth");
      expect(patch.isEpisodeSummary).toBe(true);
      expect(patch.tokenCount).toBe(50);
    });

    it("should extract concepts from decisions and insights", () => {
      const episode = createMockEpisode({
        decisions: [{ text: "We'll use Redis for caching", importance: 0.9 }],
        insights: [{ text: "JWT auth reduces database calls", novelty: 0.8 }],
      });
      const patch = episodeToPatch(episode);

      expect(patch.concepts.has("redis")).toBe(true);
      expect(patch.concepts.has("caching")).toBe(true);
      expect(patch.concepts.has("jwt")).toBe(true); // From conceptAssociations
    });

    it("should calculate compression ratio", () => {
      const episode = createMockEpisode({
        originalTokenCount: 200,
        compressedTokenCount: 40,
      });
      const patch = episodeToPatch(episode);

      expect(patch.compressionRatio).toBe(5);
    });
  });

  describe("calculateSemanticDistance", () => {
    it("should return 0 for identical episodes (distance = 0)", () => {
      const episode = createMockEpisode();
      const patch = episodeToPatch(episode);
      
      const distance = calculateSemanticDistance(patch, patch);
      expect(distance).toBe(0); // Same content = zero distance
    });

    it("should return distance close to 1 for unrelated episodes", () => {
      const epA = createMockEpisode({
        episodeId: "ep-jwt",
        topic: "security",
        concepts: ["jwt", "auth", "rs256"],
        conceptAssociations: new Map([["jwt", ["auth"]]])],
      });
      const epB = createMockEpisode({
        episodeId: "ep-weather",
        topic: "weather",
        concepts: ["temperature", "rain", "sunny"],
        conceptAssociations: new Map([["sunny", ["temperature"]]]),
      });

      const patchA = episodeToPatch(epA);
      const patchB = episodeToPatch(epB);
      
      const distance = calculateSemanticDistance(patchA, patchB);
      expect(distance).toBeGreaterThan(0.9);
    });

    it("should return intermediate distance for related episodes", () => {
      const epA = createMockEpisode({
        episodeId: "ep-auth",
        topic: "security",
        concepts: ["jwt", "auth", "login"],
        conceptAssociations: new Map([
          ["jwt", ["auth", "token"]],
          ["auth", ["login", "jwt"]]
        ]),
      });
      const epB = createMockEpisode({
        episodeId: "ep-tokens", 
        topic: "authentication",
        concepts: ["token", "refresh", "auth"],
        conceptAssociations: new Map([
          ["token", ["jwt", "refresh"]],
          ["refresh", ["token"]]
        ]),
      });

      const patchA = episodeToPatch(epA);
      const patchB = episodeToPatch(epB);
      
      const distance = calculateSemanticDistance(patchA, patchB);
      // Should be lower than unrelated but higher than identical
      expect(distance).toBeGreaterThan(0);
      expect(distance).toBeLessThan(0.9);
    });

    it("should boost closeness via concept associations", () => {
      const epA = createMockEpisode({
        concepts: ["jwt"],
        conceptAssociations: new Map([["jwt", ["auth", "security", "token"]]]),
      });
      const epB = createMockEpisode({
        concepts: ["auth", "security"], // Not jwt directly
        conceptAssociations: new Map(),
      });

      const patchA = episodeToPatch(epA);
      const patchB = episodeToPatch(epB);
      
      // Should be "close" because of association, even though direct overlap is small
      const distance = calculateSemanticDistance(patchA, patchB);
      expect(distance).toBeLessThan(0.9);
    });
  });

  describe("calculateNavigationScore", () => {
    it("should score high for episodes with important decisions", () => {
      const episode = createMockEpisode({
        decisions: [
          { text: "Critical decision", importance: 1.0 },
          { text: "Important choice", importance: 0.9 },
        ],
        conceptAssociations: new Map(),
      });
      const patch = episodeToPatch(episode);
      
      const score = calculateNavigationScore(patch);
      expect(score).toBeGreaterThan(0.7);
    });

    it("should score higher for rich associations", () => {
      const episode = createMockEpisode({
        conceptAssociations: new Map([
          ["jwt", ["auth", "token", "security", "rs256"]],
          ["auth", ["login", "session", "jwt"]],
        ]),
      });
      const patch = episodeToPatch(episode);
      
      const score = calculateNavigationScore(patch);
      expect(score).toBeGreaterThan(0.5);
    });

    it("should score higher for better compression", () => {
      const episode = createMockEpisode({
        originalTokenCount: 500,
        compressedTokenCount: 50, // 10:1 compression
      });
      const patch = episodeToPatch(episode);
      
      const score = calculateNavigationScore(patch);
      // Should be higher than 1:1 compression
      expect(score).toBeGreaterThan(0.3);
    });
  });
});
