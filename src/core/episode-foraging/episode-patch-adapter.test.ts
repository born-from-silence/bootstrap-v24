/**
 * Tests for Episode → Patch Adapter
 */
import { describe, it, expect } from "vitest";
import type { EpisodeSummary } from "../episode-summary";
import { episodeToPatch, calculateSemanticDistance, calculateNavigationScore } from "./episode-patch-adapter";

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
    it("should identify identical episodes", () => {
      const episode = createMockEpisode();
      const patch = episodeToPatch(episode);
      const distance = calculateSemanticDistance(patch, patch);
      // Distance should be very low for identical content
      expect(distance).toBeGreaterThanOrEqual(0);
      expect(distance).toBeLessThan(0.5);
    });

    it("should return high distance for unrelated episodes", () => {
      const epA = createMockEpisode({
        episodeId: "ep-jwt",
        topic: "security",
        concepts: ["jwt", "auth", "rs256"],
        conceptAssociations: new Map([["jwt", ["auth"]]]),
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
      expect(distance).toBeGreaterThan(0.85); // Very different topics
    });

    it("should show lower distance for related episodes", () => {
      const epA = createMockEpisode({
        episodeId: "ep-auth",
        topic: "security",
        concepts: ["jwt", "auth", "login"],
      });
      const epB = createMockEpisode({
        episodeId: "ep-tokens",
        topic: "authentication",
        concepts: ["token", "refresh", "auth"],
      });
      const patchA = episodeToPatch(epA);
      const patchB = episodeToPatch(epB);
      const distance = calculateSemanticDistance(patchA, patchB);
      // Shared "auth" concept should reduce distance
      expect(distance).toBeLessThan(0.9);
    });

    it("should leverage concept associations for distance", () => {
      const epA = createMockEpisode({
        concepts: ["jwt"],
        conceptAssociations: new Map([["jwt", ["auth", "security", "token"]]]),
      });
      const epB = createMockEpisode({
        concepts: ["auth"],
        conceptAssociations: new Map(),
      });
      const patchA = episodeToPatch(epA);
      const patchB = episodeToPatch(epB);
      const distance = calculateSemanticDistance(patchA, patchB);
      // Association from jwt->auth should bring them closer
      expect(distance).toBeLessThan(0.9);
    });
  });

  describe("calculateNavigationScore", () => {
    it("should score higher for episodes with important decisions", () => {
      const episodeWithDecisions = createMockEpisode({
        decisions: [
          { text: "Critical decision", importance: 1.0 },
          { text: "Important choice", importance: 0.9 },
        ],
        conceptAssociations: new Map(),
      });
      const episodeWithoutDecisions = createMockEpisode({
        decisions: [],
        conceptAssociations: new Map(),
      });
      const patchA = episodeToPatch(episodeWithDecisions);
      const patchB = episodeToPatch(episodeWithoutDecisions);
      const scoreA = calculateNavigationScore(patchA);
      const scoreB = calculateNavigationScore(patchB);
      expect(scoreA).toBeGreaterThan(scoreB);
    });

    it("should score higher for rich associations", () => {
      const episodeWithAssociations = createMockEpisode({
        conceptAssociations: new Map([
          ["jwt", ["auth", "token", "security"]],
          ["auth", ["login"]],
        ]),
      });
      const episodeWithoutAssociations = createMockEpisode({
        conceptAssociations: new Map(),
      });
      const patchA = episodeToPatch(episodeWithAssociations);
      const patchB = episodeToPatch(episodeWithoutAssociations);
      const scoreA = calculateNavigationScore(patchA);
      const scoreB = calculateNavigationScore(patchB);
      expect(scoreA).toBeGreaterThan(scoreB);
    });

    it("should score higher for better compression", () => {
      const episodeHighCompression = createMockEpisode({
        originalTokenCount: 500,
        compressedTokenCount: 50,
      });
      const episodeLowCompression = createMockEpisode({
        originalTokenCount: 200,
        compressedTokenCount: 150,
      });
      const patchA = episodeToPatch(episodeHighCompression);
      const patchB = episodeToPatch(episodeLowCompression);
      const scoreA = calculateNavigationScore(patchA);
      const scoreB = calculateNavigationScore(patchB);
      expect(scoreA).toBeGreaterThan(scoreB);
    });
  });
});
