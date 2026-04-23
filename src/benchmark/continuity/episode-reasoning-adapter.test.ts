/**
 * EpisodeReasoningAdapter Tests (Session 35)
 * 
 * Tests the bridge between EpisodeSummarizer and ReasoningDeltaBenchmark.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { 
  EpisodeToReasoningDeltaAdapter, 
  createEpisodeReasoningAdapter,
  type AdapterConfig,
  DEFAULT_ADAPTER_CONFIG
} from "./episode-reasoning-adapter.js";
import type { 
  EpisodeSummary, 
  Decision, 
  Insight, 
  Constraint,
  DirectedRelation
} from "../../core/episode-summarizer.js";
import type { ReasoningResponse } from "../reasoning/reasoning-delta-benchmark.js";

describe("EpisodeToReasoningDeltaAdapter", () => {
  let adapter: EpisodeToReasoningDeltaAdapter;

  beforeEach(() => {
    adapter = createEpisodeReasoningAdapter();
  });

  // Test helper: Create a rich episode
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
      messageCount: 10,
      compressedTokenCount: 150,
      originalTokenCount: 400,
    };
  }

  // Test helper: Create a thin episode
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

      expect(testCase.task.description).toContain("authentication");
      expect(testCase.task.description.toLowerCase()).toContain("previous");
    });
  });

  describe("extractRelations()", () => {
    it("should extract decision relations", () => {
      const episode = createRichEpisode();
      const relations = adapter.extractRelations(episode);

      const decisionRelations = relations.filter(r => r.type === "decision");
      expect(decisionRelations.length).toBeGreaterThan(0);
      
      // Check JWT was extracted
      const jwtRelation = decisionRelations.find(r => 
        r.target?.includes("jwt") || r.context?.includes("JWT")
      );
      expect(jwtRelation).toBeDefined();
    });

    it("should extract enables relations from insights", () => {
      const episode = createRichEpisode();
      const relations = adapter.extractRelations(episode);

      const enablesRelations = relations.filter(r => r.type === "enables");
      expect(enablesRelations.length).toBeGreaterThan(0);

      // Check JWT → auth chain
      const jwtAuth = enablesRelations.find(r => 
        r.source?.includes("jwt") && (r.target?.includes("stateless") || r.target?.includes("authentication"))
      );
      expect(jwtAuth).toBeDefined();
    });

    it("should extract requires relations from constraints", () => {
      const episode = createRichEpisode();
      const relations = adapter.extractRelations(episode);

      const requiresRelations = relations.filter(r => r.type === "requires");
      expect(requiresRelations.length).toBeGreaterThan(0);
    });

    it("should filter by confidence threshold", () => {
      const highConfAdapter = createEpisodeReasoningAdapter({ minConfidence: 0.9 });
      const episode = createRichEpisode();
      const relations = highConfAdapter.extractRelations(episode);

      // Should only get high-confidence relations
      for (const r of relations) {
        expect(r.confidence).toBeGreaterThanOrEqual(0.9);
      }
    });

    it("should respect max relations limit", () => {
      const limitedAdapter = createEpisodeReasoningAdapter({ maxRelations: 3 });
      const episode = createRichEpisode();
      const relations = limitedAdapter.extractRelations(episode);

      expect(relations.length).toBeLessThanOrEqual(3);
    });

    it("should track source metadata", () => {
      const episode = createRichEpisode();
      const relations = adapter.extractRelations(episode);

      for (const r of relations) {
        expect(r.sourceType).toBeDefined();
        expect(r.sourceText).toBeDefined();
        expect(["decision", "insight", "constraint", "concept"]).toContain(r.sourceType);
      }
    });
  });

  describe("generateTask()", () => {
    it("should generate task with expected chain", () => {
      const episode = createRichEpisode();
      const relations = adapter.extractRelations(episode);
      const task = adapter.generateTask(episode, relations);

      expect(task.id).toBe("task_auth_design");
      expect(task.expectedChain.length).toBeGreaterThan(0);
      expect(task.relevantConcepts.length).toBeGreaterThan(0);
    });

    it("should generate task description for auth topic", () => {
      const episode = createRichEpisode();
      const relations: any[] = []; // Empty for test
      const task = adapter.generateTask(episode, relations);

      expect(task.description).toContain("implement authentication");
    });

    it("should limit chain length to 5", () => {
      const episode = createRichEpisode();
      // Manually create many relations
      const manyRelations: any[] = Array.from({ length: 20 }, (_, i) => ({
        type: "enables",
        source: `concept${i}`,
        target: `concept${i + 1}`,
        confidence: 0.8,
      }));

      const task = adapter.generateTask(episode, manyRelations);
      expect(task.expectedChain.length).toBeLessThanOrEqual(5);
      expect(task.relevantConcepts.length).toBeLessThanOrEqual(5);
    });
  });

  describe("calculateExpectedInfluence()", () => {
    it("should score rich episodes higher", () => {
      const richEpisode = createRichEpisode();
      const thinEpisode = createThinEpisode();

      const richRelations = adapter.extractRelations(richEpisode);
      const thinRelations = adapter.extractRelations(thinEpisode);

      const richScore = adapter.calculateExpectedInfluence(richEpisode, richRelations);
      const thinScore = adapter.calculateExpectedInfluence(thinEpisode, thinRelations);

      expect(richScore).toBeGreaterThan(thinScore);
      expect(richScore).toBeGreaterThan(0.5);
      expect(thinScore).toBeLessThan(0.4);
    });

    it("should cap influence at 0.9", () => {
      const maxedEpisode: EpisodeSummary = {
        ...createRichEpisode(),
        decisions: Array(10).fill({ text: "decision", importance: 1.0 }),
        insights: Array(10).fill({ text: "insight", novelty: 1.0 }),
        constraints: Array(10).fill({ text: "constraint", type: "technical" as const }),
      };

      const score = adapter.calculateExpectedInfluence(maxedEpisode, []);
      expect(score).toBeLessThanOrEqual(0.9);
    });

    it("should floor influence at 0.3", () => {
      const emptyEpisode = createThinEpisode();
      const score = adapter.calculateExpectedInfluence(emptyEpisode, []);
      expect(score).toBeGreaterThanOrEqual(0.3);
    });
  });

  describe("measureReasoningDelta()", () => {
    const mockRelations: DirectedRelation[] = [
      { type: "decision", source: "agent", target: "jwt", confidence: 0.9 },
      { type: "enables", source: "jwt", target: "auth", confidence: 0.85 },
    ];

    const mockTask = {
      id: "test_task",
      description: "Test task",
      expectedChain: ["jwt", "auth"],
      relevantConcepts: ["jwt", "auth"],
    };

    it("should detect strong context influence", () => {
      const withContext: ReasoningResponse = {
        content: "We should use JWT for authentication. JWT enables secure auth.",
        reasoningChain: ["jwt", "auth"],
        timestamp: Date.now(),
      };
      const withoutContext: ReasoningResponse = {
        content: "We need to implement authentication somehow.",
        reasoningChain: [],
        timestamp: Date.now(),
      };

      const delta = adapter.measureReasoningDelta(
        withContext, 
        withoutContext, 
        mockTask, 
        mockRelations
      );

      expect(delta.contextInfluenceScore).toBeGreaterThan(0.5);
      expect(delta.interpretation).toContain("Strong");
    });

    it("should detect weak context influence", () => {
      const withContext: ReasoningResponse = {
        content: "Authentication is important for security.",
        reasoningChain: [],
        timestamp: Date.now(),
      };
      const withoutContext: ReasoningResponse = {
        content: "Authentication is important for security.",
        reasoningChain: [],
        timestamp: Date.now(),
      };

      const delta = adapter.measureReasoningDelta(
        withContext, 
        withoutContext, 
        mockTask, 
        mockRelations
      );

      expect(delta.contextInfluenceScore).toBeLessThan(0.5);
      expect(delta.interpretation).toContain("Weak");
    });

    it("should identify relation mentions", () => {
      const withContext: ReasoningResponse = {
        content: "We decided to use JWT for authentication",
        reasoningChain: [],
        timestamp: Date.now(),
      };
      const withoutContext: ReasoningResponse = {
        content: "We need authentication",
        reasoningChain: [],
        timestamp: Date.now(),
      };

      const delta = adapter.measureReasoningDelta(
        withContext, 
        withoutContext, 
        mockTask, 
        mockRelations
      );

      expect(delta.relationMention.found).toContain("jwt");
    });

    it("should track chain following", () => {
      const withContext: ReasoningResponse = {
        content: "JWT enables authentication which provides sessions",
        reasoningChain: ["jwt", "auth", "sessions"],
        timestamp: Date.now(),
      };
      const withoutContext: ReasoningResponse = {
        content: "Generic response",
        reasoningChain: [],
        timestamp: Date.now(),
      };

      const delta = adapter.measureReasoningDelta(
        withContext, 
        withoutContext, 
        mockTask, 
        mockRelations
      );

      expect(delta.chainFollowing.score).toBeGreaterThan(0);
      expect(delta.chainFollowing.expectedChain).toContain("jwt");
    });
  });

  describe("configuration", () => {
    it("should accept custom configuration", () => {
      const customAdapter = createEpisodeReasoningAdapter({
        minConfidence: 0.8,
        maxRelations: 5,
        extractFromDecisions: false,
      });

      const episode = createRichEpisode();
      const relations = customAdapter.extractRelations(episode);

      // Should only get insight/constraint relations
      const decisionRels = relations.filter(r => r.sourceType === "decision");
      expect(decisionRels.length).toBe(0);
      expect(relations.length).toBeLessThanOrEqual(5);
    });

    it("should use default values when not specified", () => {
      const defaultAdapter = createEpisodeReasoningAdapter();
      
      // Just verify it works without errors
      const episode = createRichEpisode();
      expect(() => defaultAdapter.adapt(episode)).not.toThrow();
    });
  });

  describe("JWT chain test case", () => {
    it("should extract JWT → auth → sessions chain", () => {
      const jwtEpisode: EpisodeSummary = {
        episodeId: "jwt_design",
        topic: "auth",
        timestamp: Date.now(),
        duration: 3600,
        decisions: [
          { text: "selected JWT for authentication", importance: 0.9 },
        ],
        constraints: [],
        insights: [
          { text: "JWT enables authentication", novelty: 0.8 },
          { text: "authentication enables sessions", novelty: 0.75 },
        ],
        concepts: ["jwt", "authentication", "sessions"],
        conceptAssociations: new Map(),
        messageCount: 5,
        compressedTokenCount: 100,
        originalTokenCount: 250,
      };

      const testCase = adapter.adapt(jwtEpisode);

      // Should find the chain
      const enables = testCase.episode.relations.filter(r => r.type === "enables");
      expect(enables.length).toBeGreaterThanOrEqual(1);

      // Should have expected chain (authentication, sessions from enables)
      expect(testCase.task.expectedChain.some(c => c.includes("jwt") || c.includes("authentication"))).toBe(true);
    });
  });
});
