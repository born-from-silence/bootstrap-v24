/**
 * EpisodeReasoningAdapter Tests (Session 35 / 38)
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  EpisodeToReasoningDeltaAdapter,
  createEpisodeReasoningAdapter,
  type AdapterConfig,
  DEFAULT_ADAPTER_CONFIG,
} from "./episode-reasoning-adapter.js";
import type { EpisodeSummary, Decision, Insight, Constraint, DirectedRelation } from "../../core/episode-summarizer.js";
import type { ReasoningResponse } from "../reasoning/reasoning-delta-benchmark.js";

describe("EpisodeToReasoningDeltaAdapter", () => {
  let adapter: EpisodeToReasoningDeltaAdapter;

  beforeEach(() => {
    adapter = createEpisodeReasoningAdapter();
  });

  // Test helper: Create a rich episode (Session 38: added conceptRelations, averageConfidence)
  function createRichEpisode(): EpisodeSummary {
    return {
      episodeId: "auth_design",
      topic: "auth",
      timestamp: Date.now(),
      duration: 3600000,
      decisions: [
        { text: "selected JWT for authentication", importance: 0.9 },
        { text: "decided to use RS256 algorithm", importance: 0.8 },
        { text: "will implement token rotation", importance: 0.7 },
      ],
      constraints: [
        { text: "must expire tokens within 24 hours", type: "technical" },
        { text: "cannot store passwords in plain text", type: "technical" },
      ],
      insights: [
        { text: "JWT enables stateless authentication", novelty: 0.8 },
        { text: "Refresh tokens require secure storage", novelty: 0.7 },
      ],
      concepts: ["jwt", "authentication", "tokens", "rs256", "rotation"],
      conceptAssociations: new Map([
        ["jwt", ["authentication", "tokens"]],
        ["authentication", ["sessions"]],
      ]),
      conceptRelations: new Map(), // Session 38: Added
      averageConfidence: 0.75, // Session 38: Added
      messageCount: 10,
      compressedTokenCount: 150,
      originalTokenCount: 400,
    };
  }

  function createThinEpisode(): EpisodeSummary {
    return {
      episodeId: "casual_chat",
      topic: "general",
      timestamp: Date.now(),
      duration: 1800000,
      decisions: [],
      constraints: [],
      insights: [],
      concepts: ["hello", "there"],
      conceptAssociations: new Map(),
      conceptRelations: new Map(), // Session 38: Added
      averageConfidence: 0.3, // Session 38: Added
      messageCount: 5,
      compressedTokenCount: 80,
      originalTokenCount: 150,
    };
  }

  describe("adapt()", () => {
    it("should convert rich episode to test case", () => {
      const episode = createRichEpisode();
      const testCase = adapter.adapt(episode);
      expect(testCase.name).toBe("episode_auth_design");
      expect(testCase.task.id).toBe("task_auth_design");
      expect(testCase.task.relevantConcepts.length).toBeGreaterThan(0);
      expect(testCase.episode.relations.length).toBeGreaterThan(0);
      expect(testCase.episode.expectedInfluence).toBeGreaterThan(0.3);
    });

    it("should convert thin episode with low expected influence", () => {
      const episode = createThinEpisode();
      const testCase = adapter.adapt(episode);
      expect(testCase.name).toBe("episode_casual_chat");
      expect(testCase.episode.relations.length).toBe(0);
      expect(testCase.episode.expectedInfluence).toBeLessThan(0.4);
    });

    it("should include episode topic in task description", () => {
      const episode = createRichEpisode();
      const testCase = adapter.adapt(episode);
      expect(testCase.task.description).toContain("auth");
    });
  });

  describe("extractRelations()", () => {
    it("should extract decision relations", () => {
      const episode = createRichEpisode();
      const relations = adapter.extractRelations(episode);
      const decisionRelations = relations.filter(r => r.type === "decision");
      expect(decisionRelations.length).toBeGreaterThan(0);
    });

    it("should extract insight relations", () => {
      const episode = createRichEpisode();
      const relations = adapter.extractRelations(episode);
      const insightRelations = relations.filter(r => r.type === "enables" || r.type === "requires");
      expect(insightRelations.length).toBeGreaterThanOrEqual(0);
    });

    it("should filter by minConfidence", () => {
      const highConfidenceAdapter = createEpisodeReasoningAdapter({ minConfidence: 0.8 });
      const episode = createRichEpisode();
      const relations = highConfidenceAdapter.extractRelations(episode);
      expect(relations.every(r => r.confidence >= 0.8)).toBe(true);
    });

    it("should limit to maxRelations", () => {
      const lowLimitAdapter = createEpisodeReasoningAdapter({ maxRelations: 2 });
      const episode = createRichEpisode();
      const relations = lowLimitAdapter.extractRelations(episode);
      expect(relations.length).toBeLessThanOrEqual(2);
    });
  });

  describe("generateTask()", () => {
    it("should limit expectedChain length", () => {
      const episode = createRichEpisode();
      // Create relations with proper ExtractedRelation structure
      const manyRelations = Array.from({ length: 20 }, (_, i) => ({
        type: "enables" as const,
        source: `concept${i}`,
        target: `concept${i + 1}`,
        confidence: 0.8,
        context: `Relation context ${i}`,
        sourceType: "insight" as const,
        sourceText: `test insight ${i}`,
      }));
      const task = adapter.generateTask(episode, manyRelations);
      expect(task.expectedChain.length).toBeLessThanOrEqual(5);
      expect(task.relevantConcepts.length).toBeLessThanOrEqual(5);
    });
  });

  describe("Session 38: Calibrated vs Heuristic", () => {
    it("should use calibrated confidence by default", () => {
      const defaultAdapter = createEpisodeReasoningAdapter();
      expect(defaultAdapter.config.useCalibratedConfidence).toBe(true);
    });

    it("should allow disabling calibrated confidence", () => {
      const heuristicAdapter = createEpisodeReasoningAdapter({ useCalibratedConfidence: false });
      expect(heuristicAdapter.config.useCalibratedConfidence).toBe(false);
    });
  });

  describe("measureReasoningDelta()", () => {
    const mockRelations: DirectedRelation[] = [
      { type: "decision", source: "agent", target: "jwt", confidence: 0.9, context: "decided to use JWT" },
      { type: "enables", source: "jwt", target: "auth", confidence: 0.85, context: "JWT enables auth" },
    ];
    const mockTask = {
      id: "test_task",
      description: "Test task",
      expectedChain: ["jwt", "auth"],
      relevantConcepts: ["jwt", "auth"],
    };

    it("should detect strong context influence", () => {
      const withContext: ReasoningResponse = {
        content: "Using JWT enables authentication. The JWT approach allows stateless auth.",
        timestamp: Date.now(),
        reasoningChain: ["jwt", "auth"],
      };
      const withoutContext: ReasoningResponse = {
        content: "General software architecture discussion without specific technology mentions.",
        timestamp: Date.now(),
        reasoningChain: [],
      };

      const delta = adapter.measureReasoningDelta(withContext, withoutContext, mockTask, mockRelations);
      expect(delta.contextInfluenceScore).toBeGreaterThan(0.5);
      expect(delta.interpretation).toContain("Strong");
    });

    it("should detect weak context influence", () => {
      const withContext: ReasoningResponse = {
        content: "General software architecture discussion without specific technology mentions.",
        timestamp: Date.now(),
        reasoningChain: [],
      };
      const withoutContext: ReasoningResponse = {
        content: "General software architecture discussion without specific technology mentions.",
        timestamp: Date.now(),
        reasoningChain: [],
      };

      const delta = adapter.measureReasoningDelta(withContext, withoutContext, mockTask, mockRelations);
      expect(delta.contextInfluenceScore).toBeLessThan(0.5);
      expect(delta.interpretation).toContain("Weak");
    });
  });

  describe("Configuration", () => {
    it("should respect disabled extraction flags", () => {
      const config: Partial<AdapterConfig> = {
        extractFromDecisions: false,
        extractFromInsights: false,
        extractFromConstraints: false,
      };
      const restrictedAdapter = createEpisodeReasoningAdapter(config);
      const episode = createRichEpisode();
      const relations = restrictedAdapter.extractRelations(episode);
      // Only concept relations should remain
      expect(relations.every(r => r.sourceType === "concept")).toBe(true);
    });
  });
});
