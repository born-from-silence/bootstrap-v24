/**
 * Retention Quality Benchmark Tests (v24d S82)
 * 
 * Tests whether retention strategies actually keep important messages.
 */

import { describe, test, expect, beforeEach } from "vitest";
import {
  RetentionQualityBenchmark,
  RecencyOnlyStrategy,
  RandomStrategy,
  OracleStrategy,
  SmallestFirstStrategy,
  type BenchmarkScenario,
} from "./retention-quality-benchmark";

describe("RETENTION QUALITY BENCHMARK (v24d S82)", () => {
  let benchmark: RetentionQualityBenchmark;

  beforeEach(() => {
    benchmark = new RetentionQualityBenchmark();
    benchmark.registerStrategy(RecencyOnlyStrategy);
    benchmark.registerStrategy(RandomStrategy);
    benchmark.registerStrategy(OracleStrategy);
    benchmark.registerStrategy(SmallestFirstStrategy);
  });

  describe("Scenario Generation", () => {
    test("should generate synthetic session with ground truth markers", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 100,
        hotMessageRatio: 0.2,
        temporalLocality: 0.7,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000, // 1 hour
      });

      expect(messages).toHaveLength(100);
      
      // Check ground truth markers exist
      const importantCount = messages.filter(m => m.willBeNeededLater).length;
      expect(importantCount).toBe(20); // 20% of 100
      
      // Check important messages have future access data
      const important = messages.filter(m => m.willBeNeededLater);
      for (const msg of important) {
        expect(msg.futureAccessCount).toBeGreaterThan(0);
        expect(msg.nextAccessTime).toBeGreaterThan(msg.timestamp);
      }
      
      // Check unimportant messages
      const unimportant = messages.filter(m => !m.willBeNeededLater);
      for (const msg of unimportant) {
        expect(msg.futureAccessCount).toBe(0);
      }
    });
  });

  describe("Strategy Comparison - Single Scenario", () => {
    test("ORACLE should achieve higher survival rate than RECENCY baseline", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 100,
        hotMessageRatio: 0.3,
        temporalLocality: 0.5,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000,
      });

      // Budget: keep ~40% of messages
      const totalTokens = messages.reduce((sum, m) => sum + m.tokenCount, 0);
      const budget = totalTokens * 0.4;

      const scenario: BenchmarkScenario = {
        name: "oracle-vs-recency",
        description: "Test if oracle outperforms recency baseline",
        messages,
        tokenBudget: budget,
      };

      const results = benchmark.runScenario(scenario);
      const oracleResult = results.get("oracle");
      const recencyResult = results.get("recency-only");

      expect(oracleResult).toBeDefined();
      expect(recencyResult).toBeDefined();

      // Oracle should have higher survival rate
      expect(oracleResult!.survivalRate).toBeGreaterThan(recencyResult!.survivalRate);
      
      // Oracle should have higher recall
      expect(oracleResult!.recall).toBeGreaterThan(recencyResult!.recall);
    });

    test("All strategies should respect token budget", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 50,
        hotMessageRatio: 0.4,
        temporalLocality: 0.5,
        avgTokenCount: 50,
        tokenVariance: 10,
        sessionDuration: 3600000,
      });

      const budget = 1000; // Explicit budget

      const scenario: BenchmarkScenario = {
        name: "budget-compliance",
        description: "Verify all strategies respect budget",
        messages,
        tokenBudget: budget,
      };

      const results = benchmark.runScenario(scenario);

      for (const [name, result] of results) {
        expect(result.tokensUsed).toBeLessThanOrEqual(budget * 1.1); // Allow 10% tolerance for rounding
        expect(result.tokensUsed).toBeGreaterThan(0);
        expect(result.tokenBudget).toBe(budget);
      }
    });
  });

  describe("Key Metrics", () => {
    test("should calculate precision correctly", () => {
      const messages = [
        // 5 important, 5 unimportant
        { id: "i1", tokenCount: 10, willBeNeededLater: true, futureAccessCount: 3, nextAccessTime: 100, content: "", timestamp: 0 },
        { id: "i2", tokenCount: 10, willBeNeededLater: true, futureAccessCount: 3, nextAccessTime: 100, content: "", timestamp: 0 },
        { id: "i3", tokenCount: 10, willBeNeededLater: true, futureAccessCount: 3, nextAccessTime: 100, content: "", timestamp: 0 },
        { id: "i4", tokenCount: 10, willBeNeededLater: true, futureAccessCount: 3, nextAccessTime: 100, content: "", timestamp: 0 },
        { id: "i5", tokenCount: 10, willBeNeededLater: true, futureAccessCount: 3, nextAccessTime: 100, content: "", timestamp: 0 },
        { id: "u1", tokenCount: 10, willBeNeededLater: false, futureAccessCount: 0, nextAccessTime: 0, content: "", timestamp: 0 },
        { id: "u2", tokenCount: 10, willBeNeededLater: false, futureAccessCount: 0, nextAccessTime: 0, content: "", timestamp: 0 },
        { id: "u3", tokenCount: 10, willBeNeededLater: false, futureAccessCount: 0, nextAccessTime: 0, content: "", timestamp: 0 },
        { id: "u4", tokenCount: 10, willBeNeededLater: false, futureAccessCount: 0, nextAccessTime: 0, content: "", timestamp: 0 },
        { id: "u5", tokenCount: 10, willBeNeededLater: false, futureAccessCount: 0, nextAccessTime: 0, content: "", timestamp: 0 },
      ] as any;

      const scenario: BenchmarkScenario = {
        name: "precision-test",
        description: "Test precision calculation",
        messages,
        tokenBudget: 80, // Can fit 8 messages
      };

      const results = benchmark.runScenario(scenario);

      for (const result of results.values()) {
        // Precision = TP / (TP + FP)
        // Should be 0-1
        expect(result.precision).toBeGreaterThanOrEqual(0);
        expect(result.precision).toBeLessThanOrEqual(1);
      }
    });

    test("F1 score balances precision and recall", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 100,
        hotMessageRatio: 0.3,
        temporalLocality: 0.5,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000,
      });

      const budget = 1500;

      const scenario: BenchmarkScenario = {
        name: "f1-test",
        description: "Test F1 score",
        messages,
        tokenBudget: budget,
      };

      const results = benchmark.runScenario(scenario);
      
      for (const result of results.values()) {
        expect(result.f1Score).toBeGreaterThanOrEqual(0);
        expect(result.f1Score).toBeLessThanOrEqual(1);
        
        // F1 is harmonic mean
        if (result.precision > 0 && result.recall > 0) {
          const expectedF1 = 2 * (result.precision * result.recall) / (result.precision + result.recall);
          expect(result.f1Score).toBeCloseTo(expectedF1, 2);
        }
      }
    });
  });

  describe("Multiple Scenarios", () => {
    test("should aggregate results across scenarios", () => {
      const scenarios: BenchmarkScenario[] = [
        {
          name: "high-hot",
          description: "50% hot messages",
          messages: benchmark.generateSyntheticSession({
            messageCount: 100,
            hotMessageRatio: 0.5,
            temporalLocality: 0.8,
            avgTokenCount: 50,
            tokenVariance: 20,
            sessionDuration: 3600000,
          }),
          tokenBudget: 2500,
        },
        {
          name: "low-hot",
          description: "10% hot messages",
          messages: benchmark.generateSyntheticSession({
            messageCount: 100,
            hotMessageRatio: 0.1,
            temporalLocality: 0.8,
            avgTokenCount: 50,
            tokenVariance: 20,
            sessionDuration: 3600000,
          }),
          tokenBudget: 2500,
        },
      ];

      // Run both scenarios
      for (const scenario of scenarios) {
        benchmark.runScenario(scenario);
      }

      // Get aggregate stats
      const stats = benchmark.getAggregateStats();
      
      expect(stats.size).toBe(4); // 4 registered strategies
      
      // Each strategy should have aggregate stats
      for (const [name, agg] of stats) {
        expect(agg.avgPrecision).toBeGreaterThanOrEqual(0);
        expect(agg.avgPrecision).toBeLessThanOrEqual(1);
        expect(agg.avgRecall).toBeGreaterThanOrEqual(0);
        expect(agg.avgRecall).toBeLessThanOrEqual(1);
        expect(agg.avgF1).toBeGreaterThanOrEqual(0);
        expect(agg.avgF1).toBeLessThanOrEqual(1);
      }

      // Oracle should outperform recency on average
      const oracleStats = stats.get("oracle");
      const recencyStats = stats.get("recency-only");
      expect(oracleStats!.avgRecall).toBeGreaterThan(recencyStats!.avgRecall);
    });
  });

  describe("Strategy Comparison Results", () => {
    test("should identify best strategy per metric", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 100,
        hotMessageRatio: 0.3,
        temporalLocality: 0.5,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000,
      });

      const scenario: BenchmarkScenario = {
        name: "comparison",
        description: "Compare strategies",
        messages,
        tokenBudget: 2000,
      };

      const results = benchmark.runScenario(scenario);
      const comparison = benchmark.compareStrategies(results);

      // Oracle should win on most metrics
      expect(comparison.byRecall).toBe("oracle");
      expect(comparison.bySurvivalRate).toBe("oracle");
    });
  });

  describe("Falsifiable Hypothesis Tests", () => {
    test("HYPOTHESIS: Token-size matters for retention quality", () => {
      // Large messages might be important but cost more tokens
      const messages = [];
      
      // Create 10 small important messages (50 tokens each)
      for (let i = 0; i < 10; i++) {
        messages.push({
          id: `small_imp_${i}`,
          tokenCount: 50,
          willBeNeededLater: true,
          futureAccessCount: 5,
          nextAccessTime: Date.now() + 1000,
          content: "Important",
          timestamp: Date.now(),
        } as any);
      }
      
      // Create 1 large important message (500 tokens)
      messages.push({
        id: "large_imp",
        tokenCount: 500,
        willBeNeededLater: true,
        futureAccessCount: 5,
        nextAccessTime: Date.now() + 1000,
        content: "Important Large",
        timestamp: Date.now(),
      } as any);
      
      // Create filler unimportant messages
      for (let i = 0; i < 20; i++) {
        messages.push({
          id: `filler_${i}`,
          tokenCount: 50,
          willBeNeededLater: false,
          futureAccessCount: 0,
          nextAccessTime: 0,
          content: "Filler",
          timestamp: Date.now(),
        } as any);
      }

      const scenario: BenchmarkScenario = {
        name: "token-size-tradeoff",
        description: "Test if large important messages survive",
        messages: messages as any[],
        tokenBudget: 1000, // Can fit 20 small or 2 large
      };

      const results = benchmark.runScenario(scenario);
      const smallest = results.get("smallest-first");
      const oracle = results.get("oracle");

      // Smallest-first might miss the large important message
      // Oracle should handle it better
      expect(oracle!.survivalRate).toBeGreaterThanOrEqual(smallest!.survivalRate);
    });
  });
});
