import { describe, it, expect, beforeAll } from "vitest";
import {
  RealEpisodeBenchmark,
  RealEpisodeSummarizer,
  runRealEpisodeBenchmark,
  DEFAULT_CONFIG,
} from "./unified-continuity-benchmark-v2";
import type { Message } from "../../core/episode-file-loader";

describe("Real EpisodeSummarizer Benchmark", () => {
  describe("RealEpisodeSummarizer", () => {
    it("should create a real EpisodeSummarizer instance", () => {
      const summarizer = new RealEpisodeSummarizer();
      expect(summarizer).toBeDefined();
    });

    it("should summarize episodes from messages", async () => {
      const summarizer = new RealEpisodeSummarizer();
      const messages: Message[] = [
        { role: "assistant", content: "We must implement JWT authentication for security" },
        { role: "assistant", content: "Decision: We'll use Redis for session storage" },
        { role: "assistant", content: "JWT must use RS256 algorithm for signing" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      // Should return at least one summary
      expect(summaries.length).toBeGreaterThan(0);
      
      // Each summary should have metrics
      for (const summary of summaries) {
        expect(summary.messageCount).toBeGreaterThan(0);
        expect(summary.originalTokenCount).toBeGreaterThan(0);
        expect(summary.compressedTokenCount).toBeGreaterThan(0);
      }
    });

    it("should extract decisions from messages", async () => {
      const summarizer = new RealEpisodeSummarizer();
      const messages: Message[] = [
        { role: "assistant", content: "We decided to use PostgreSQL for the database" },
        { role: "assistant", content: "Let's go with Redis for caching" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      // At least one summary should have decisions
      const hasDecisions = summaries.some(s => s.decisions.length > 0);
      expect(hasDecisions).toBe(true);
    });

    it("should extract constraints from messages", async () => {
      const summarizer = new RealEpisodeSummarizer();
      const messages: Message[] = [
        { role: "assistant", content: "We must use OAuth for security compliance" },
        { role: "assistant", content: "Tokens required to expire in 24 hours" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      // At least one summary should have constraints
      const hasConstraints = summaries.some(s => s.constraints.length > 0);
      expect(hasConstraints).toBe(true);
    });
  });

  describe("RealEpisodeBenchmark", () => {
    it("should create a benchmark instance", () => {
      const benchmark = new RealEpisodeBenchmark();
      expect(benchmark).toBeDefined();
    });

    it("should run a single iteration", async () => {
      const benchmark = new RealEpisodeBenchmark();
      const results = await benchmark.run(1);
      
      expect(results.length).toBe(1);
      expect(results[0].sessionId).toBeDefined();
      expect(results[0].preservationRate).toBeGreaterThanOrEqual(0);
      expect(results[0].compressionRatio).toBeGreaterThanOrEqual(0);
      
      await benchmark.cleanup();
    }, 30000);

    it("should measure preservation rates", async () => {
      const benchmark = new RealEpisodeBenchmark();
      const results = await benchmark.run(1);
      
      const result = results[0];
      expect(result.insightsTotal).toBeGreaterThan(0);
      expect(result.insightsPreserved).toBeGreaterThanOrEqual(0);
      expect(result.insightsPreserved).toBeLessThanOrEqual(result.insightsTotal);
      expect(result.phaseBreakdown).toBeDefined();
      
      await benchmark.cleanup();
    }, 30000);

    it("should achieve measurable compression", async () => {
      const benchmark = new RealEpisodeBenchmark();
      const results = await benchmark.run(1);
      
      // Compression ratio should be measurable
      expect(results[0].compressionRatio).toBeGreaterThan(0);
      expect(results[0].tokensSaved).toBeGreaterThan(0);
      
      await benchmark.cleanup();
    }, 30000);

    it("should format results as text", async () => {
      const benchmark = new RealEpisodeBenchmark();
      const results = await benchmark.run(1);
      const formatted = benchmark.formatResults(results);
      
      expect(formatted).toContain("Real EpisodeSummarizer");
      expect(formatted).toContain("preservation");
      expect(formatted).toContain("compression");
      
      await benchmark.cleanup();
    }, 30000);
  });

  describe("runRealEpisodeBenchmark", () => {
    it("should run benchmark and return formatted results", async () => {
      const { results, summary } = await runRealEpisodeBenchmark(1);
      
      expect(results.length).toBe(1);
      expect(summary).toContain("Benchmark");
      expect(results[0].sessionId).toBeDefined();
    }, 30000);

    it("should accept custom config", async () => {
      const config = {
        sessionTokenBudget: 5000,
        compressionTarget: 0.2,
      };
      
      const { results } = await runRealEpisodeBenchmark(1, config);
      expect(results.length).toBe(1);
    }, 30000);
  });

  describe("Hypothesis: Real preservation vs mock", () => {
    it("should compare real vs expected rates", async () => {
      const benchmark = new RealEpisodeBenchmark();
      const results = await benchmark.run(1);
      
      // Real preservation should be measurable
      const preservationRate = results[0].preservationRate;
      expect(preservationRate).toBeGreaterThanOrEqual(0);
      expect(preservationRate).toBeLessThanOrEqual(1);
      
      // Log real achievement
      console.log(`Real preservation rate: ${(preservationRate * 100).toFixed(1)}%`);
      console.log(`Target: >70% preservation at <30% compression`);
      console.log(`Compression: ${(results[0].compressionRatio * 100).toFixed(1)}%`);
      
      await benchmark.cleanup();
    }, 30000);
  });
});
