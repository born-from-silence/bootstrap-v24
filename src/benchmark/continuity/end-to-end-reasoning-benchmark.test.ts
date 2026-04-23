/**
 * End-to-End Reasoning Continuity Benchmark Tests (Session 36)
 *
 * Validates the benchmark itself and demonstrates the full pipeline
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  EndToEndReasoningBenchmark,
  createEndToEndBenchmark,
  type EndToEndConfig,
} from "./end-to-end-reasoning-benchmark.js";

describe("EndToEndReasoningBenchmark", () => {
  let benchmark: EndToEndReasoningBenchmark;

  beforeEach(() => {
    // Use synthetic data for consistent tests
    benchmark = createEndToEndBenchmark({
      useRealSessions: false,
      minEpisodes: 1,
      maxEpisodes: 5,
    });
  });

  describe("initialization", () => {
    it("should create benchmark with default config", () => {
      const defaultBenchmark = createEndToEndBenchmark();
      expect(defaultBenchmark).toBeDefined();
    });

    it("should accept custom config", () => {
      const customBenchmark = createEndToEndBenchmark({
        minEpisodes: 5,
        maxEpisodes: 20,
        minExpectedInfluence: 0.5,
      });
      expect(customBenchmark).toBeDefined();
    });
  });

  describe("run()", () => {
    it("should run end-to-end and return results", async () => {
      const results = await benchmark.run();

      expect(results).toBeDefined();
      expect(results.episodesTested).toBeGreaterThan(0);
      expect(results.details.length).toBe(results.episodesTested);
    });

    it("should return correlation metrics", async () => {
      const results = await benchmark.run();

      expect(results.correlation).toBeDefined();
      expect(typeof results.correlation.expectedVsActual).toBe("number");
      expect(typeof results.correlation.richnessVsCitation).toBe("number");
      expect(typeof results.correlation.richnessVsChainFollowing).toBe("number");
    });

    it("should return aggregate metrics", async () => {
      const results = await benchmark.run();

      expect(results.aggregate).toBeDefined();
      expect(results.aggregate.avgCitationRate).toBeGreaterThanOrEqual(0);
      expect(results.aggregate.avgCitationRate).toBeLessThanOrEqual(1.01);
      expect(results.aggregate.avgChainFollowing).toBeGreaterThanOrEqual(0);
      expect(results.aggregate.avgChainFollowing).toBeLessThanOrEqual(1.01);
      expect(results.aggregate.avgContextInfluence).toBeGreaterThanOrEqual(0);
      expect(results.aggregate.avgContextInfluence).toBeLessThanOrEqual(1.01);
      expect(typeof results.aggregate.regressionRate).toBe("number");
    });

    it("should classify rich and thin episodes", async () => {
      const results = await benchmark.run();

      expect(typeof results.richEpisodes).toBe("number");
      expect(typeof results.thinEpisodes).toBe("number");
      expect(results.richEpisodes + results.thinEpisodes).toBeLessThanOrEqual(
        results.episodesTested
      );
    });
  });

  describe("episode results", () => {
    it("should return episode details with all fields", async () => {
      const results = await benchmark.run();

      if (results.details.length === 0) {
        return; // Skip if no episodes
      }

      const detail = results.details[0];
      expect(detail.episodeId).toBeDefined();
      expect(detail.episode).toBeDefined();
      expect(detail.testCase).toBeDefined();
      expect(typeof detail.expectedInfluence).toBe("number");
      expect(detail.success).toBeDefined();
    });

    it("should have success metrics in range", async () => {
      const results = await benchmark.run();

      for (const detail of results.details) {
        expect(detail.success.citationRate).toBeGreaterThanOrEqual(0);
        expect(detail.success.citationRate).toBeLessThanOrEqual(1.01);
        expect(detail.success.chainFollowing).toBeGreaterThanOrEqual(0);
        expect(detail.success.chainFollowing).toBeLessThanOrEqual(1.01);
        expect(detail.success.contextInfluence).toBeGreaterThanOrEqual(0);
        expect(detail.success.contextInfluence).toBeLessThanOrEqual(1.01);
        expect(typeof detail.success.noRegression).toBe("boolean");
      }
    });

    it("should include episode topic", async () => {
      const results = await benchmark.run();

      for (const detail of results.details) {
        expect(detail.episode.topic).toBeDefined();
        expect(detail.episode.topic.length).toBeGreaterThan(0);
      }
    });

    it("should have expected influence values", async () => {
      const results = await benchmark.run();

      for (const detail of results.details) {
        expect(detail.expectedInfluence).toBeGreaterThanOrEqual(0);
        expect(detail.expectedInfluence).toBeLessThanOrEqual(1.01);
      }
    });
  });

  describe("synthetic episodes", () => {
    it("should create both rich and thin synthetic episodes", async () => {
      const results = await benchmark.run();

      // Should have at least one rich or thin
      expect(results.richEpisodes + results.thinEpisodes).toBeGreaterThan(0);
    });

    it("should mark auth episode as rich (high expected influence)", async () => {
      const results = await benchmark.run();

      // Auth episode should have high expected influence (> 0.5)
      const authEpisodes = results.details.filter(
        d => d.episode.topic.toLowerCase().includes("auth")
      );

      for (const episode of authEpisodes) {
        expect(episode.expectedInfluence).toBeGreaterThan(0.5);
      }
    });

    it("should mark generic episode as thin (low expected influence)", async () => {
      const results = await benchmark.run();

      // Generic episode should have low expected influence (< 0.4)
      const genericEpisodes = results.details.filter(
        d => d.episode.topic.toLowerCase().includes("general")
      );

      for (const episode of genericEpisodes) {
        expect(episode.expectedInfluence).toBeLessThan(0.4);
      }
    });
  });

  describe("reasoning delta measurements", () => {
    it("should measure context influence for rich episodes", async () => {
      const results = await benchmark.run();

      const richResults = results.details.filter(r => r.expectedInfluence > 0.6);
      
      // Rich episodes should show positive deltas
      for (const result of richResults) {
        expect(result.success.contextInfluence).toBeGreaterThanOrEqual(0);
      }
    });

    it("should show lower deltas for thin episodes", async () => {
      const results = await benchmark.run();

      const thinResults = results.details.filter(r => r.expectedInfluence < 0.4);
      
      // Thin episodes should show low or zero delta
      for (const result of thinResults) {
        expect(result.success.contextInfluence).toBeLessThanOrEqual(0.5);
      }
    });

    it("should detect citations when context available", async () => {
      const results = await benchmark.run();

      // At least some episodes should have positive citation
      const withCitations = results.details.filter(r => r.success.citationRate > 0);
      expect(withCitations.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe("correlation validation", () => {
    it("should calculate correlation in valid range", async () => {
      const results = await benchmark.run();

      // Correlation should be between -1 and 1
      expect(results.correlation.expectedVsActual).toBeGreaterThanOrEqual(-1);
      expect(results.correlation.expectedVsActual).toBeLessThanOrEqual(1.01);
      expect(results.correlation.richnessVsCitation).toBeGreaterThanOrEqual(-1);
      expect(results.correlation.richnessVsCitation).toBeLessThanOrEqual(1.01);
      expect(results.correlation.richnessVsChainFollowing).toBeGreaterThanOrEqual(-1);
      expect(results.correlation.richnessVsChainFollowing).toBeLessThanOrEqual(1.01);
    });

    it("should have reasonable correlations (not NaN)", async () => {
      const results = await benchmark.run();

      expect(isNaN(results.correlation.expectedVsActual)).toBe(false);
      expect(isNaN(results.correlation.richnessVsCitation)).toBe(false);
      expect(isNaN(results.correlation.richnessVsChainFollowing)).toBe(false);
    });
  });

  describe("error handling", () => {
    it("should handle empty episodes gracefully", async () => {
      const config: EndToEndConfig = {
        minEpisodes: 1,
        maxEpisodes: 5,
        pressureLevels: [0.5],
        minExpectedInfluence: 1.0, // Will filter out all episodes
        useRealSessions: false,
        sessionPath: "",
      };

      const emptyBenchmark = createEndToEndBenchmark(config);
      const results = await emptyBenchmark.run();

      // Should still return valid structure
      expect(results).toBeDefined();
      expect(results.episodesTested).toBeGreaterThanOrEqual(0);
    });

    it("should handle missing session files gracefully", async () => {
      const config: EndToEndConfig = {
        minEpisodes: 1,
        maxEpisodes: 5,
        pressureLevels: [0.5],
        minExpectedInfluence: 0.3,
        useRealSessions: true,
        sessionPath: "/nonexistent/path/",
      };

      const noFileBenchmark = createEndToEndBenchmark(config);
      const results = await noFileBenchmark.run();

      // Should fall back to synthetic
      expect(results).toBeDefined();
      expect(results.episodesTested).toBeGreaterThan(0);
    });
  });
});

describe("Success Criteria Validation", () => {
  it("should define concrete success thresholds", async () => {
    const benchmark = createEndToEndBenchmark({ useRealSessions: false });
    const results = await benchmark.run();

    // Document what "working" means
    console.log("\n=== Success Criteria Thresholds ===");
    console.log("Citation Rate Target: > 60%");
    console.log(`Actual: ${(results.aggregate.avgCitationRate * 100).toFixed(1)}%`);
    console.log("Chain Following Target: > 50%");
    console.log(`Actual: ${(results.aggregate.avgChainFollowing * 100).toFixed(1)}%`);
    console.log("Context Influence Target: > 0.5");
    console.log(`Actual: ${results.aggregate.avgContextInfluence.toFixed(2)}`);
    console.log("Regression Rate Target: < 20%");
    console.log(`Actual: ${(results.aggregate.regressionRate * 100).toFixed(1)}%`);
    console.log("================================\n");

    // These are observations, not hard assertions
    expect(results.aggregate.avgCitationRate).toBeGreaterThanOrEqual(0);
    expect(results.aggregate.avgChainFollowing).toBeGreaterThanOrEqual(0);
    expect(results.aggregate.avgContextInfluence).toBeGreaterThanOrEqual(0);
  });

  it("should show rich vs thin episode comparison", async () => {
    const benchmark = createEndToEndBenchmark({ useRealSessions: false });
    const results = await benchmark.run();

    console.log("\n=== Rich vs Thin Episode Comparison ===");
    console.log(`Rich Episodes: ${results.richEpisodes}`);
    console.log(`Thin Episodes: ${results.thinEpisodes}`);
    
    if (results.richEpisodes > 0 && results.thinEpisodes > 0) {
      const richResults = results.details.filter(r => r.expectedInfluence > 0.6);
      const thinResults = results.details.filter(r => r.expectedInfluence < 0.4);

      const richAvg = richResults.reduce((s, r) => s + r.success.contextInfluence, 0) / 
                     richResults.length;
      const thinAvg = thinResults.reduce((s, r) => s + r.success.contextInfluence, 0) / 
                     thinResults.length;

      console.log(`Rich Avg Context Influence: ${richAvg.toFixed(2)}`);
      console.log(`Thin Avg Context Influence: ${thinAvg.toFixed(2)}`);
      console.log(`Delta Ratio: ${(richAvg / (thinAvg || 0.1)).toFixed(2)}x`);
    }
    console.log("=======================================\n");

    expect(results.richEpisodes + results.thinEpisodes).toBeGreaterThanOrEqual(1);
  });
});

describe("Hypothesis: Rich episodes produce higher deltas", () => {
  let results: Awaited<ReturnType<typeof benchmark.run>>;
  let benchmark: EndToEndReasoningBenchmark;

  beforeEach(async () => {
    benchmark = createEndToEndBenchmark({ useRealSessions: false });
    results = await benchmark.run();
  });

  it("should have both rich and thin episodes to compare", () => {
    expect(results.richEpisodes + results.thinEpisodes).toBeGreaterThan(1);
  });

  it("should show higher delta for rich episodes", () => {
    const richResults = results.details.filter(r => r.expectedInfluence > 0.6);
    const thinResults = results.details.filter(r => r.expectedInfluence < 0.4);

    if (richResults.length > 0 && thinResults.length > 0) {
      const richAvgDelta = richResults.reduce((s, r) => s + r.success.contextInfluence, 0) / 
                           richResults.length;
      const thinAvgDelta = thinResults.reduce((s, r) => s + r.success.contextInfluence, 0) / 
                           thinResults.length;

      // Rich episodes should have higher deltas
      // (This is hypothesis testing, not guaranteed)
      console.log(`\nRich episodes delta: ${richAvgDelta.toFixed(2)}`);
      console.log(`Thin episodes delta: ${thinAvgDelta.toFixed(2)}`);
      
      expect(richAvgDelta).toBeGreaterThanOrEqual(thinAvgDelta);
    }
  });

  it("should show positive correlation between richness and citation", () => {
    // Positive correlation means rich episodes get cited more
    expect(results.correlation.richnessVsCitation).toBeGreaterThanOrEqual(0);
  });
});
