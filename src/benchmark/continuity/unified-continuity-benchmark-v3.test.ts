/**
 * Unified Continuity Benchmark v3 Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  measureReasoningInfluence,
  measureChainContinuity,
  calculateContinuityScore,
  analyzeConservatism,
  type ReasoningContinuityMetrics,
} from "./unified-continuity-benchmark-v3.js";
import type { EpisodeSummary } from "../../core/episode-summarizer.js";

describe("Unified Continuity Benchmark v3", () => {
  describe("measureReasoningInfluence", () => {
    it("should return 0 for empty episodes", () => {
      expect(measureReasoningInfluence([])).toBe(0);
    });

    it("should score episodes with decisions higher", () => {
      const withDecisions: EpisodeSummary = {
        episodeId: "test-1", topic: "auth", timestamp: Date.now(), duration: 60000,
        decisions: [{ text: "we'll use JWT", importance: 0.9 }],
        constraints: [], insights: [], concepts: ["jwt", "auth"],
        conceptAssociations: new Map(), messageCount: 5, compressedTokenCount: 10, originalTokenCount: 50,
      conceptRelations: new Map(),
      averageConfidence: 0.5,
      };
      const withNothing: EpisodeSummary = {
        episodeId: "test-2", topic: "general", timestamp: Date.now(), duration: 60000,
        decisions: [], constraints: [], insights: [], concepts: [],
        conceptAssociations: new Map(), messageCount: 5, compressedTokenCount: 10, originalTokenCount: 50,
      conceptRelations: new Map(),
      averageConfidence: 0.5,
      };
      expect(measureReasoningInfluence([withDecisions])).toBeGreaterThan(measureReasoningInfluence([withNothing]));
    });
  });

  describe("measureChainContinuity", () => {
    it("should return 1.0 for single episode", () => {
      expect(measureChainContinuity([{ episodeId: "single", topic: "test", timestamp: Date.now(), duration: 60000,
        decisions: [], constraints: [], insights: [], concepts: [], conceptAssociations: new Map(),
        messageCount: 5, compressedTokenCount: 10, originalTokenCount: 50,
          conceptRelations: new Map(),
          averageConfidence: 0.5 }])).toBe(1.0);
    });
  });

  describe("calculateContinuityScore", () => {
    it("should calculate geometric mean", () => {
      const result = calculateContinuityScore(1.0, 1.0, 1.0);
      expect(result.combinedScore).toBeGreaterThan(0.99);
    });
  });

  describe("analyzeConservatism", () => {
    it("should analyze rich episodes", () => {
      const testEpisodes = [{
        episodeId: "e1", topic: "auth", timestamp: Date.now(), duration: 60000,
        decisions: [{ text: "d1", importance: 0.9 }, { text: "d2", importance: 0.8 }],
        constraints: [], insights: [{ text: "i1", novelty: 0.9 }],
        concepts: ["jwt"], conceptAssociations: new Map(),
        messageCount: 10, compressedTokenCount: 25, originalTokenCount: 100,
      conceptRelations: new Map(),
      averageConfidence: 0.7,
      }];
      const results = [{ episodes: testEpisodes, preservationRate: 0.93 }];
      const result = analyzeConservatism(results);
      expect(result.conclusion).toContain("suitable");
      expect(result.evidence).toContain("93.0%");
    });
  });
});
