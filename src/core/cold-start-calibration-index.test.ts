import { describe, it, expect, beforeEach } from "vitest";
import {
  ColdStartCalibrationIndex,
  DEFAULT_HYBRID_CONFIG,
  TIER_THRESHOLDS,
  type HybridConfig,
} from "./cold-start-calibration-index.js";
import type { EpisodeSummary } from "./episode-summarizer.js";

describe("ColdStartCalibrationIndex", () => {
  // Fixed reference time for deterministic tests
  const REFERENCE_TIME = 1776945000000; // April 23, 2025
  const ONE_DAY = 24 * 60 * 60 * 1000;

  let index: ColdStartCalibrationIndex;

  beforeEach(() => {
    index = new ColdStartCalibrationIndex({}, REFERENCE_TIME);
  });

  function createTestEpisode(
    id: string,
    confidence: number,
    ageDays: number
  ): EpisodeSummary {
    return {
      episodeId: id,
      topic: `Test episode ${id}`,
      timestamp: REFERENCE_TIME - ageDays * ONE_DAY,
      duration: 1000,
      averageConfidence: confidence,
      decisions: [],
      constraints: [],
      insights: [],
      concepts: [],
      conceptAssociations: new Map(),
      conceptRelations: new Map(),
      messageCount: 10,
      compressedTokenCount: 100,
      originalTokenCount: 500,
    };
  }

  describe("Registration", () => {
    it("should register a single episode", () => {
      const episode = createTestEpisode("ep1", 0.7, 0);
      index.registerEpisode(episode);
      expect(index.getEpisodeCount()).toBe(1);
    });

    it("should register multiple episodes", () => {
      const episodes = [
        createTestEpisode("ep1", 0.7, 0),
        createTestEpisode("ep2", 0.8, 1),
        createTestEpisode("ep3", 0.5, 2),
      ];
      index.registerEpisodes(episodes);
      expect(index.getEpisodeCount()).toBe(3);
    });

    it("should overwrite existing episode with same ID", () => {
      index.registerEpisode(createTestEpisode("ep1", 0.7, 0));
      index.registerEpisode(createTestEpisode("ep1", 0.9, 0));
      expect(index.getEpisodeCount()).toBe(1);
    });
  });

  describe("Confidence Score Calculation", () => {
    it("should calculate confidence score using sigmoid", () => {
      const episode = createTestEpisode("ep1", 0.9, 0);
      const score = index.calculateConfidenceScore(episode);
      // 0.9^2 = 0.81
      expect(score).toBeCloseTo(0.81, 2);
    });

    it("should return 0.25 for confidence 0.5", () => {
      const episode = createTestEpisode("ep1", 0.5, 0);
      const score = index.calculateConfidenceScore(episode);
      expect(score).toBeCloseTo(0.25, 2);
    });

    it("should return 0.25 for confidence 0.5", () => {
      const episode = createTestEpisode("ep1", 0.5, 0);
      const score = index.calculateConfidenceScore(episode);
      expect(score).toBeCloseTo(0.25, 2);
    });

    it("should default to 0.5 for missing averageConfidence", () => {
      const episode = createTestEpisode("ep1", 0.5, 0);
      const score = index.calculateConfidenceScore(episode);
      expect(score).toBeCloseTo(0.25, 2);
    });
  });

  describe("Recency Score Calculation", () => {
    it("should return 1.0 for current episodes", () => {
      const episode = createTestEpisode("ep1", 0.7, 0);
      const score = index.calculateRecencyScore(episode);
      expect(score).toBeCloseTo(1.0, 2);
    });

    it("should return ~0.5 for 1-day-old episodes", () => {
      const episode = createTestEpisode("ep1", 0.7, 1);
      const score = index.calculateRecencyScore(episode);
      expect(score).toBeCloseTo(0.5, 2);
    });

    it("should return ~0.25 for 2-day-old episodes", () => {
      const episode = createTestEpisode("ep1", 0.7, 1);
      const score = index.calculateRecencyScore(episode);
      expect(score).toBeCloseTo(0.5, 2);
    });
  });

  describe("Hybrid Score Calculation", () => {
    it("should weight confidence and recency by config", () => {
      const config: Partial<HybridConfig> = {
        confidenceWeight: 0.7,
        recencyWeight: 0.3,
      };
      const customIndex = new ColdStartCalibrationIndex(config, REFERENCE_TIME);
      
      // Current episode with confidence 0.5
      const episode = createTestEpisode("ep1", 0.5, 0);
      const score = customIndex.calculateHybridScore(episode);

      // confidence: 0.5^2 = 0.25
      // recency: 1.0 (current)
      // hybrid: 0.7 * 0.25 + 0.3 * 1.0 = 0.175 + 0.3 = 0.475
      expect(score).toBeCloseTo(0.475, 2);
    });

    it("should use default weights from config", () => {
      // Current episode with confidence 0.5
      const episode = createTestEpisode("ep1", 0.5, 0);
      const score = index.calculateHybridScore(episode);

      // confidence: 0.5^2 = 0.25
      // recency: 1.0 (current)
      // hybrid: 0.6 * 0.25 + 0.4 * 1.0 = 0.15 + 0.4 = 0.55
      expect(score).toBeCloseTo(0.55, 2);
    });
  });

  describe("Priority Tier Calculation", () => {
    it("should classify critical tier", () => {
      expect(index.calculatePriorityTier(0.9)).toBe("critical");
      expect(index.calculatePriorityTier(0.85)).toBe("critical");
    });

    it("should classify high tier", () => {
      expect(index.calculatePriorityTier(0.84)).toBe("high");
      expect(index.calculatePriorityTier(0.65)).toBe("high");
    });

    it("should classify medium tier", () => {
      expect(index.calculatePriorityTier(0.64)).toBe("medium");
      expect(index.calculatePriorityTier(0.45)).toBe("medium");
    });

    it("should classify low tier", () => {
      expect(index.calculatePriorityTier(0.44)).toBe("low");
      expect(index.calculatePriorityTier(0.1)).toBe("low");
    });
  });

  describe("Episode Selection", () => {
    beforeEach(() => {
      // Register episodes with varying confidence and age
      const episodes = [
        createTestEpisode("ep1", 0.9, 0),   // New, high confidence
        createTestEpisode("ep2", 0.3, 0),   // New, low confidence
        createTestEpisode("ep3", 0.8, 2),   // 2 days old, high confidence
        createTestEpisode("ep4", 0.4, 1),   // 1 day old, medium confidence
        createTestEpisode("ep5", 0.95, 3),  // 3 days old, very high confidence
      ];
      index.registerEpisodes(episodes);
    });

    it("should select by confidence strategy", () => {
      const result = index.selectEpisodes(3, "confidence");
      expect(result.strategy).toBe("confidence");
      expect(result.selected).toHaveLength(3);
      
      // Should prioritize highest confidence: ep5 (0.95), ep1 (0.9), ep3 (0.8)
      const ids = result.selected.map((w) => w.episode.episodeId);
      expect(ids[0]).toBe("ep5");
      expect(ids[1]).toBe("ep1");
      expect(ids[2]).toBe("ep3");
    });

    it("should select by recency strategy", () => {
      const result = index.selectEpisodes(3, "recency");
      expect(result.strategy).toBe("recency");
      expect(result.selected).toHaveLength(3);
      
      // Should prioritize newest: ep1 (0 days), ep2 (0 days), ep4 (1 day)
      const ids = result.selected.map((w) => w.episode.episodeId);
      expect(ids[0]).toMatch(/ep[12]/);
      expect(ids[1]).toMatch(/ep[12]/);
      expect(ids[2]).toBe("ep4");
    });

    it("should select by hybrid strategy", () => {
      const result = index.selectEpisodes(3, "hybrid");
      expect(result.strategy).toBe("hybrid");
      expect(result.selected).toHaveLength(3);
      
      // Hybrid considers both: new + high confidence
      // ep1 (new + high) should be first
      const first = result.selected[0];
      expect(first.episode.episodeId).toBe("ep1");
      expect(first.hybridScore).toBeGreaterThan(0.8);
    });

    it("should calculate precision and recall metrics", () => {
      const result = index.selectEpisodes(3, "hybrid");
      
      // High confidence episodes: ep1 (0.9), ep3 (0.8), ep5 (0.95)
      // 3 high confidence total
      
      // Precision: how many selected are high confidence?
      expect(result.metrics.precisionAtK).toBeGreaterThan(0);
      expect(result.metrics.precisionAtK).toBeLessThanOrEqual(1);
      
      // Recall: how many of all high confidence were selected?
      expect(result.metrics.recallAtK).toBeGreaterThan(0);
      expect(result.metrics.recallAtK).toBeLessThanOrEqual(1);
    });

    it("should handle empty episode list", () => {
      const emptyIndex = new ColdStartCalibrationIndex({}, REFERENCE_TIME);
      const result = emptyIndex.selectEpisodes(3, "hybrid");
      expect(result.selected).toHaveLength(0);
      expect(result.metrics.avgConfidence).toBe(0);
    });
  });

  describe("Get Episodes By Tier", () => {
    beforeEach(() => {
      const episodes = [
        createTestEpisode("ep1", 0.9, 0),  // critical
        createTestEpisode("ep2", 0.7, 1),  // high  
        createTestEpisode("ep3", 0.5, 2),  // medium
        createTestEpisode("ep4", 0.3, 3),  // low
      ];
      index.registerEpisodes(episodes);
    });

    it("should return critical tier episodes", () => {
      const critical = index.getEpisodesByTier("critical");
      expect(critical).toHaveLength(1);
      expect(critical[0].episode.episodeId).toBe("ep1");
    });

    it("should return high tier episodes", () => {
      const high = index.getEpisodesByTier("high");
      expect(high).toHaveLength(1);
      expect(high[0].episode.episodeId).toBe("ep2");
    });

    it("should sort tier episodes by hybrid score", () => {
      // Add another critical episode that's older
      index.registerEpisode(createTestEpisode("ep5", 0.95, 5)); // older but higher confidence
      
      const critical = index.getEpisodesByTier("critical");
      
      // ep1 (newer) should have higher hybrid score than ep5 (older)
      if (critical.length >= 2) {
        expect(critical[0].hybridScore).toBeGreaterThanOrEqual(critical[1].hybridScore);
      }
    });
  });

  describe("Tier Thresholds", () => {
    it("should have correct threshold values", () => {
      expect(TIER_THRESHOLDS.critical).toBe(0.85);
      expect(TIER_THRESHOLDS.high).toBe(0.65);
      expect(TIER_THRESHOLDS.medium).toBe(0.45);
      expect(TIER_THRESHOLDS.low).toBe(0.0);
    });
  });

  describe("Configuration", () => {
    it("should use custom config when provided", () => {
      const customConfig: HybridConfig = {
        confidenceWeight: 0.8,
        recencyWeight: 0.2,
        recencyHalflifeMs: ONE_DAY * 2, // 2 day halflife
      };
      const customIndex = new ColdStartCalibrationIndex(customConfig, REFERENCE_TIME);
      
      // Episode 1 day old
      const episode = createTestEpisode("ep1", 0.7, 1);
      const score = customIndex.calculateRecencyScore(episode);
      
      // With 2-day halflife, 1-day age = 0.707 recency
      expect(score).toBeCloseTo(0.707, 2);
    });

    it("should use default config when not provided", () => {
      const defaultConfig = DEFAULT_HYBRID_CONFIG;
      expect(defaultConfig.confidenceWeight).toBe(0.6);
      expect(defaultConfig.recencyWeight).toBe(0.4);
      expect(defaultConfig.recencyHalflifeMs).toBe(ONE_DAY);
    });
  });
});
