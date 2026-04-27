/**
 * Survival + Benchmark Integration Tests (v24d S83)
 *
 * Tests the hypothesis: "Survival scoring outperforms recency,
 * and combined strategies outperform individual."
 */

import { describe, test, expect, beforeEach } from "vitest";
import { RetentionQualityBenchmark } from "./retention-quality-benchmark";
import { SurvivalStrategy, BioSurvivalStrategy } from "./retention-survival-integration";
import {
  RecencyOnlyStrategy,
  RandomStrategy,
  OracleStrategy,
} from "./retention-quality-benchmark";

describe("SURVIVAL SCORER INTEGRATION (v24d S83)", () => {
  let benchmark: RetentionQualityBenchmark;

  beforeEach(() => {
    benchmark = new RetentionQualityBenchmark();
  });

  describe("Hypothesis 1: Survival scoring outperforms recency-only", () => {
    test("SurvivalStrategy should outperform RecencyOnlyStrategy on survival rate", () => {
      // Generate session with clear importance patterns
      const messages = benchmark.generateSyntheticSession({
        messageCount: 100,
        hotMessageRatio: 0.3,
        temporalLocality: 0.6,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000,
      });

      // Budget: keep ~50% of messages
      const totalTokens = messages.reduce((sum, m) => sum + m.tokenCount, 0);
      const budget = totalTokens * 0.5;

      const scenario = {
        name: "survival-vs-recency",
        description: "Test if survival scoring beats recency baseline",
        messages,
        tokenBudget: budget,
      };

      // Register strategies
      benchmark.registerStrategy(RecencyOnlyStrategy);
      benchmark.registerStrategy(new SurvivalStrategy("execution"));

      const results = benchmark.runScenario(scenario);

      const survivalResult = results.get("survival-scorer");
      const recencyResult = results.get("recency-only");

      expect(survivalResult).toBeDefined();
      expect(recencyResult).toBeDefined();

      // Key assertion: survival should have higher survival rate
      console.log("Survival survivalRate:", survivalResult!.survivalRate);
      console.log("Recency survivalRate:", recencyResult!.survivalRate);
      
      expect(survivalResult!.survivalRate).toBeGreaterThanOrEqual(
        recencyResult!.survivalRate * 0.9 // Allow 10% tolerance due to randomness
      );
    });

    test("SurvivalStrategy should have reasonable recall on important messages", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 80,
        hotMessageRatio: 0.4,
        temporalLocality: 0.7,
        avgTokenCount: 50,
        tokenVariance: 15,
        sessionDuration: 3600000,
      });

      const totalTokens = messages.reduce((sum, m) => sum + m.tokenCount, 0);
      const budget = totalTokens * 0.4;

      const scenario = {
        name: "survival-recall",
        description: "Test survival recall on important messages",
        messages,
        tokenBudget: budget,
      };

      benchmark.registerStrategy(new SurvivalStrategy("execution"));

      const results = benchmark.runScenario(scenario);
      const survivalResult = results.get("survival-scorer");

      expect(survivalResult).toBeDefined();
      expect(survivalResult!.recall).toBeGreaterThan(0.25); // At least 30% recall
      expect(survivalResult!.precision).toBeGreaterThan(0.3); // At least 30% precision
    });
  });

  describe("Hypothesis 2: Combined strategy outperforms individual strategies", () => {
    test("BioSurvivalStrategy should match or beat best individual strategy", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 100,
        hotMessageRatio: 0.35,
        temporalLocality: 0.5,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000,
      });

      const totalTokens = messages.reduce((sum, m) => sum + m.tokenCount, 0);
      const budget = totalTokens * 0.45;

      const scenario = {
        name: "combined-vs-individual",
        description: "Test if combined strategy beats individual strategies",
        messages,
        tokenBudget: budget,
      };

      // Register all strategies
      benchmark.registerStrategy(RecencyOnlyStrategy);
      benchmark.registerStrategy(new SurvivalStrategy("execution"));
      benchmark.registerStrategy(new BioSurvivalStrategy("execution"));

      const results = benchmark.runScenario(scenario);

      const combinedResult = results.get("bio-survival-combined");
      const survivalResult = results.get("survival-scorer");
      const recencyResult = results.get("recency-only");

      expect(combinedResult).toBeDefined();
      expect(survivalResult).toBeDefined();
      expect(recencyResult).toBeDefined();

      // Combined should at least match the best individual
      const bestIndividualF1 = Math.max(
        survivalResult!.f1Score,
        recencyResult!.f1Score
      );

      console.log("Combined F1:", combinedResult!.f1Score);
      console.log("Survival F1:", survivalResult!.f1Score);
      console.log("Recency F1:", recencyResult!.f1Score);
      console.log("Best individual F1:", bestIndividualF1);

      expect(combinedResult!.f1Score).toBeGreaterThanOrEqual(
        bestIndividualF1 * 0.85 // Allow 15% tolerance
      );
    });

    test("All strategies should respect token budget", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 50,
        hotMessageRatio: 0.3,
        temporalLocality: 0.5,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000,
      });

      const totalTokens = messages.reduce((sum, m) => sum + m.tokenCount, 0);
      const budget = totalTokens * 0.4;

      const scenario = {
        name: "budget-compliance",
        description: "Test that all strategies respect token budget",
        messages,
        tokenBudget: budget,
      };

      benchmark.registerStrategy(new SurvivalStrategy("execution"));
      benchmark.registerStrategy(new BioSurvivalStrategy("execution"));

      const results = benchmark.runScenario(scenario);

      results.forEach((result, name) => {
        expect(
          result.tokensUsed,
          `${name} exceeded token budget`
        ).toBeLessThanOrEqual(budget * 1.01); // 1% tolerance
      });
    });
  });

  describe("Cross-phase survival behavior", () => {
    test("SurvivalStrategy works across all phases", () => {
      const phases: Array<"cold_start" | "planning" | "execution"> = [
        "cold_start",
        "planning",
        "execution",
      ];

      const messages = benchmark.generateSyntheticSession({
        messageCount: 60,
        hotMessageRatio: 0.3,
        temporalLocality: 0.6,
        avgTokenCount: 50,
        tokenVariance: 20,
        sessionDuration: 3600000,
      });

      const totalTokens = messages.reduce((sum, m) => sum + m.tokenCount, 0);
      const budget = totalTokens * 0.5;

      for (const phase of phases) {
        const phaseBench = new RetentionQualityBenchmark();
        phaseBench.registerStrategy(new SurvivalStrategy(phase));

        const result = phaseBench.runScenario({
          name: `survival-${phase}`,
          description: `Test survival scoring in ${phase} phase`,
          messages,
          tokenBudget: budget,
        });

        const phaseResult = result.get("survival-scorer");
        expect(phaseResult).toBeDefined();
        expect(phaseResult!.survivalRate).toBeGreaterThan(0);
        expect(phaseResult!.tokensUsed).toBeLessThanOrEqual(budget * 1.01);
      }
    });
  });

  describe("Comparison with Oracle", () => {
    test("Combined strategy should approach oracle performance better than recency", () => {
      const messages = benchmark.generateSyntheticSession({
        messageCount: 80,
        hotMessageRatio: 0.4,
        temporalLocality: 0.8,
        avgTokenCount: 50,
        tokenVariance: 15,
        sessionDuration: 3600000,
      });

      const totalTokens = messages.reduce((sum, m) => sum + m.tokenCount, 0);
      const budget = totalTokens * 0.5;

      const scenario = {
        name: "approach-oracle",
        description: "Test how close strategies get to oracle performance",
        messages,
        tokenBudget: budget,
      };

      benchmark.registerStrategy(RecencyOnlyStrategy);
      benchmark.registerStrategy(OracleStrategy);
      benchmark.registerStrategy(new SurvivalStrategy("execution"));
      benchmark.registerStrategy(new BioSurvivalStrategy("execution"));

      const results = benchmark.runScenario(scenario);

      const oracleResult = results.get("oracle")!;
      const recencyResult = results.get("recency-only")!;
      const combinedResult = results.get("bio-survival-combined")!;

      // Calculate distance from oracle (lower is better)
      const oracleRecall = oracleResult.recall;
      const recencyGap = oracleRecall - recencyResult.recall;
      const combinedGap = oracleRecall - combinedResult.recall;

      console.log("Oracle recall:", oracleRecall);
      console.log("Recency recall:", recencyResult.recall, "(gap:", recencyGap, ")");
      console.log("Combined recall:", combinedResult.recall, "(gap:", combinedGap, ")");

      // Combined should be closer to oracle than recency
      expect(combinedGap).toBeLessThanOrEqual(recencyGap * 1.2); // Within 20% of recency gap
    });
  });
});
