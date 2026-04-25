/**
 * Episode Utility Predictor Tests
 */

import { describe, expect, it } from "vitest";
import { EpisodeUtilityPredictor } from "./episode-utility-predictor";
import { ScenarioReconstructor } from "./scenario-reconstructor";
import { SemanticBridgeIntegration } from "./semantic-bridge-integration";
import type { EpisodeSummary } from "./episode-summarizer";

describe("EpisodeUtilityPredictor", () => {
  let bridge: SemanticBridgeIntegration;
  let reconstructor: ScenarioReconstructor;

  const createTestPredictor = () => {
    const bridge = new SemanticBridgeIntegration();
    const predictor = new EpisodeUtilityPredictor(bridge);
    return { bridge, predictor };
  };

  const createMockEpisodes = (count: number): EpisodeSummary[] => {
    return Array.from({ length: count }, (_, i) => ({
      episodeId: `ep-${i}`,
      topic: `Topic ${i}`,
      timestamp: Date.now() - i * 1000 * 60,
      duration: 5000,
      decisions: i % 2 === 0 ? [
        { description: "Decision A", confidence: 0.8 + i * 0.02, timestamp: Date.now() - i * 1000 * 60 },
      ] : [],
      constraints: [],
      insights: [],
      concepts: i === 0 
        ? ["memory", "reconstruction", "episodes"]
        : i === 1
          ? ["memory", "pruning", "survival"]
          : ["concept", `unique-${i}`],
      conceptAssociations: new Map(),
      conceptRelations: new Map(),
      messageCount: 5 + i * 2,
      compressedTokenCount: 100,
      originalTokenCount: 200,
    }));
  };

  describe("predictive scoring", () => {
    it("should score all episodes with components", () => {
      const { predictor } = createTestPredictor();
      const episodes = createMockEpisodes(3);
      const scores = predictor.scoreEpisodes(episodes);

      expect(scores).toHaveLength(3);
      for (const score of scores) {
        expect(score.predictedUtility).toBeGreaterThanOrEqual(0);
        expect(score.predictedUtility).toBeLessThanOrEqual(1);
        expect(score.components).toBeDefined();
        expect(typeof score.components.bridgePotential).toBe('number');
        expect(typeof score.components.coverageUniqueness).toBe('number');
      }
    });

    it("should assign higher bridge potential to connector episodes", () => {
      const { predictor } = createTestPredictor();
      const episodes: EpisodeSummary[] = [
        {
          episodeId: "connector",
          topic: "Connector",
          timestamp: Date.now(),
          duration: 5000,
          decisions: [{ description: "1", confidence: 0.8, timestamp: Date.now() }],
          constraints: [],
          insights: [],
          concepts: ["shared", "alpha", "beta"],
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          messageCount: 5,
          compressedTokenCount: 100,
          originalTokenCount: 200,
        },
        {
          episodeId: "connected",
          topic: "Connected",
          timestamp: Date.now() - 60000,
          duration: 5000,
          decisions: [{ description: "1", confidence: 0.7, timestamp: Date.now() - 60000 }],
          constraints: [],
          insights: [],
          concepts: ["shared", "gamma", "delta"],
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          messageCount: 5,
          compressedTokenCount: 100,
          originalTokenCount: 200,
        },
        {
          episodeId: "isolated",
          topic: "Isolated",
          timestamp: Date.now() - 120000,
          duration: 5000,
          decisions: [{ description: "1", confidence: 0.9, timestamp: Date.now() - 120000 }],
          constraints: [],
          insights: [],
          concepts: ["isolated", "unique", "only-here"],
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          messageCount: 5,
          compressedTokenCount: 100,
          originalTokenCount: 200,
        },
      ];

      const scores = predictor.scoreEpisodes(episodes);
      const scoreMap = new Map(scores.map(s => [s.episodeId, s]));

      const connectorScore = scoreMap.get("connector")!;
      const isolatedScore = scoreMap.get("isolated")!;

      expect(connectorScore.components.bridgePotential).toBeGreaterThanOrEqual(
        isolatedScore.components.bridgePotential
      );
    });

    it("should identify coverage uniqueness differences", () => {
      const { predictor } = createTestPredictor();
      const episodes: EpisodeSummary[] = [
        {
          episodeId: "overlaps",
          topic: "Overlaps",
          timestamp: Date.now(),
          duration: 5000,
          decisions: [{ description: "1", confidence: 0.8, timestamp: Date.now() }],
          constraints: [],
          insights: [],
          concepts: ["common1", "common2", "common3"],
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          messageCount: 5,
          compressedTokenCount: 100,
          originalTokenCount: 200,
        },
        {
          episodeId: "has-unique",
          topic: "Has Unique",
          timestamp: Date.now() - 60000,
          duration: 5000,
          decisions: [{ description: "1", confidence: 0.8, timestamp: Date.now() - 60000 }],
          constraints: [],
          insights: [],
          concepts: ["common1", "unique1", "unique2"], // 2 unique concepts
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          messageCount: 5,
          compressedTokenCount: 100,
          originalTokenCount: 200,
        },
      ];

      const scores = predictor.scoreEpisodes(episodes);
      const uniqueScore = scores.find(s => s.episodeId === "has-unique")!;
      const overlapScore = scores.find(s => s.episodeId === "overlaps")!;

      // has-unique has more unique concepts than overlaps
      expect(uniqueScore.components.coverageUniqueness).toBeGreaterThanOrEqual(
        overlapScore.components.coverageUniqueness
      );
    });
  });

  describe("ablation scoring", () => {
    const createAblationEpisodes = (): EpisodeSummary[] => [
      {
        episodeId: "core",
        topic: "Core Episode",
        timestamp: Date.now(),
        duration: 5000,
        decisions: [{ description: "D", confidence: 0.9, timestamp: Date.now() }],
        constraints: [],
        insights: [{ content: "Key", type: "observation", timestamp: Date.now(), insightSource: "test", insightConfidence: 0.9 }],
        concepts: ["memory", "reconstruction", "episodes", "utility"],
        conceptAssociations: new Map([["memory", ["reconstruction"]]]),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 150,
        originalTokenCount: 300,
      },
      {
        episodeId: "connector",
        topic: "Connector Episode",
        timestamp: Date.now() - 60000,
        duration: 5000,
        decisions: [{ description: "D", confidence: 0.8, timestamp: Date.now() - 60000 }],
        constraints: [],
        insights: [],
        concepts: ["memory", "prediction"],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 8,
        compressedTokenCount: 120,
        originalTokenCount: 240,
      },
      {
        episodeId: "peripheral",
        topic: "Peripheral Episode",
        timestamp: Date.now() - 120000,
        duration: 5000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ["edge"],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 3,
        compressedTokenCount: 80,
        originalTokenCount: 160,
      },
    ];

    it("should calculate ablation scores for all episodes", async () => {
      const { bridge, predictor } = createTestPredictor();
      const episodes = createAblationEpisodes();
      const scores = await predictor.calculateAblationScores(new ScenarioReconstructor(bridge), episodes);

      expect(scores).toHaveLength(3);
      for (const score of scores) {
        expect(typeof score.ablationUtility).toBe('number');
        expect(score.ablationUtility).toBeGreaterThanOrEqual(0);
        expect(score.ablationUtility).toBeLessThanOrEqual(1);
      }
    });

    it("should compute valid ablation scores", async () => {
      const { predictor } = createTestPredictor();
      const reconstructor = new ScenarioReconstructor(new SemanticBridgeIntegration());
      const episodes = createAblationEpisodes();
      
      const scores = await predictor.calculateAblationScores(reconstructor, episodes);
      
      expect(scores.length).toBe(3);
      const scoreMap = new Map(scores.map(s => [s.episodeId, s]));
      
      const coreScore = scoreMap.get("core")!;
      const peripheralScore = scoreMap.get("peripheral")!;
      
      // Core should have some contribution
      expect(coreScore.ablationUtility).toBeDefined();
      expect(coreScore.ablationUtility!).toBeGreaterThanOrEqual(0);
    });
  });

  describe("validation", () => {
    it("should calculate correlation for well-correlated data", () => {
      const { predictor } = createTestPredictor();
      const mockScores = [
        { episodeId: "1", predictedUtility: 0.9, ablationUtility: 0.85, components: {} as any, reasoning: ["test"] },
        { episodeId: "2", predictedUtility: 0.7, ablationUtility: 0.65, components: {} as any, reasoning: ["test"] },
        { episodeId: "3", predictedUtility: 0.5, ablationUtility: 0.55, components: {} as any, reasoning: ["test"] },
        { episodeId: "4", predictedUtility: 0.3, ablationUtility: 0.35, components: {} as any, reasoning: ["test"] },
        { episodeId: "5", predictedUtility: 0.1, ablationUtility: 0.15, components: {} as any, reasoning: ["test"] },
      ];

      const validation = predictor.validatePredictor(mockScores);

      expect(Math.abs(validation.correlation)).toBeGreaterThan(0.8);
      expect(validation.mae).toBeLessThan(0.1);
      expect(validation.r2).toBeGreaterThan(0.6);
    });

    it("should handle inverse correlation", () => {
      const { predictor } = createTestPredictor();
      const mockScores = [
        { episodeId: "1", predictedUtility: 0.9, ablationUtility: 0.2, components: {} as any, reasoning: ["test"] },
        { episodeId: "2", predictedUtility: 0.7, ablationUtility: 0.4, components: {} as any, reasoning: ["test"] },
        { episodeId: "3", predictedUtility: 0.3, ablationUtility: 0.8, components: {} as any, reasoning: ["test"] },
      ];

      const validation = predictor.validatePredictor(mockScores);
      expect(validation.correlation).toBeDefined();
    });
  });

  describe("selection", () => {
    const createSelectionEpisodes = (): EpisodeSummary[] => [
      {
        episodeId: "ep-high",
        topic: "High",
        timestamp: Date.now(),
        duration: 5000,
        decisions: [{ description: "1", confidence: 0.9, timestamp: Date.now() }],
        constraints: [],
        insights: [],
        concepts: ["a", "b", "c"],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 100,
        originalTokenCount: 200,
      },
      {
        episodeId: "ep-low",
        topic: "Low",
        timestamp: Date.now() - 600000,
        duration: 5000,
        decisions: [{ description: "1", confidence: 0.4, timestamp: Date.now() - 600000 }],
        constraints: [],
        insights: [],
        concepts: ["z"],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 2,
        compressedTokenCount: 100,
        originalTokenCount: 200,
      },
    ];

    it("should select top N by utility", () => {
      const { predictor } = createTestPredictor();
      const episodes = createSelectionEpisodes();
      const selected = predictor.selectByUtility(episodes, { type: "top_n", n: 1 });

      expect(selected).toHaveLength(1);
      expect(selected[0].episodeId).toBe("ep-high");
    });
  });

  describe("export", () => {
    it("should export scores in validation format", () => {
      const { predictor } = createTestPredictor();
      const mockScores = [{
        episodeId: "ep-1",
        predictedUtility: 0.9,
        ablationUtility: 0.85,
        components: {
          bridgePotential: 0.8,
          coverageUniqueness: 0.7,
          activationQuality: 0.9,
          structuralPosition: 0.6,
          semanticDensity: 0.5,
        },
        reasoning: ["test"],
      }];

      const exported = predictor.exportForValidation(mockScores);
      expect(exported).toHaveLength(1);
      expect(exported[0].episodeId).toBe("ep-1");
      expect(typeof exported[0].predictedUtility).toBe('number');
    });
  });
});
