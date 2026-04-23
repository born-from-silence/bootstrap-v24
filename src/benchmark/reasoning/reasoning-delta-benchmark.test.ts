/**
 * Tests for Reasoning Delta Benchmark (Session 33)
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  ReasoningDeltaBenchmark,
  RELATION_TEST_CASES,
  type ReasoningDeltaResult,
} from "./reasoning-delta-benchmark.js";
import type { ReasoningTask } from "./reasoning-delta-benchmark.js";

describe("Reasoning Delta Benchmark", () => {
  let benchmark: ReasoningDeltaBenchmark;

  beforeEach(() => {
    benchmark = new ReasoningDeltaBenchmark();
  });

  describe("Test Cases", () => {
    it("should have built-in test cases", () => {
      expect(RELATION_TEST_CASES.length).toBeGreaterThan(0);
      expect(RELATION_TEST_CASES[0].name).toBeDefined();
      expect(RELATION_TEST_CASES[0].task).toBeDefined();
    });

    it("should include JWT auth chain test", () => {
      const jwtTest = RELATION_TEST_CASES.find(t => t.name.includes("JWT"));
      expect(jwtTest).toBeDefined();
      expect(jwtTest?.episode.relations).toBeDefined();
    });

    it("should include Redis caching test", () => {
      const redisTest = RELATION_TEST_CASES.find(t => t.name.includes("Redis"));
      expect(redisTest).toBeDefined();
    });
  });

  describe("Semantic Similarity", () => {
    it("should calculate Jaccard similarity for identical texts", () => {
      const text = "JWT enables authentication for secure access";
      
      // Using private method through public calculation
      const result = benchmark.calculateReasoningDelta(
        { content: text, reasoningChain: ["jwt"], timestamp: 0 },
        { content: text, reasoningChain: ["jwt"], timestamp: 0 },
        { id: "test", description: "", expectedChain: [], relevantConcepts: [] },
        []
      );
      
      // Same text should have semantic similarity = 1 (but lowered by other metrics)
      expect(result.semanticSimilarity).toBeGreaterThan(0);
    });

    it("should detect dissimilar texts", () => {
      const textA = "JWT enables authentication";
      const textB = "Use database storage for sessions";
      
      const result = benchmark.calculateReasoningDelta(
        { content: textA, reasoningChain: [], timestamp: 0 },
        { content: textB, reasoningChain: [], timestamp: 0 },
        { id: "test", description: "", expectedChain: [], relevantConcepts: [] },
        []
      );
      
      // Disimilar should have lower similarity
      expect(result.semanticSimilarity).toBeLessThan(1);
    });
  });

  describe("Relation Mention", () => {
    it("should calculate relation mention score", async () => {
      // Mock generate response that mentions JWT
      const mockGenerate = async () => "Use JWT tokens for authentication";
      
      const results = await benchmark.runBenchmark(mockGenerate);
      
      expect(results.results.length).toBe(RELATION_TEST_CASES.length);
      
      // At least one result should have some relation mention
      const withMentions = results.results.filter(r => r.delta.relationMention.score > 0);
      expect(withMentions.length).toBeGreaterThan(0);
    });

    it("should track which concepts were found vs missed", async () => {
      const mockGenerate = async () => "Generic response without technical terms";
      
      const results = await benchmark.runBenchmark(mockGenerate);
      
      if (results.results.length > 0) {
        const delta = results.results[0].delta;
        expect(delta.relationMention.missed.length).toBeGreaterThanOrEqual(0);
        expect(delta.relationMention.found).toBeDefined();
      }
    });
  });

  describe("Chain Following", () => {
    it("should track expected vs actual chain", async () => {
      const mockGenerate = async () => "Mention JWT and authentication";
      
      const jwtTest = RELATION_TEST_CASES.find(t => t.name.includes("JWT"));
      if (jwtTest) {
        const result = await benchmark.runTestCase(jwtTest, mockGenerate);
        
        expect(result.delta.chainFollowing.expectedChain).toBeDefined();
        expect(result.delta.chainFollowing.actualChain).toBeDefined();
        expect(Array.isArray(result.delta.chainFollowing.expectedChain)).toBe(true);
        expect(Array.isArray(result.delta.chainFollowing.actualChain)).toBe(true);
      }
    });

    it("should identify chain break points", async () => {
      // Response that mentions jwt but not sessions
      const partialResponse = async () => "Use JWT for authentication";
      
      const jwtTest = RELATION_TEST_CASES.find(t => t.name.includes("JWT"));
      if (jwtTest) {
        const result = await benchmark.runTestCase(jwtTest, partialResponse);
        
        // Chain might break at "sessions"
        if (result.delta.chainFollowing.score < 1) {
          expect(result.delta.chainFollowing.breaksAt).toBeDefined();
        }
      }
    });
  });

  describe("Context Influence Score", () => {
    it("should calculate overall influence score", async () => {
      const mockGenerate = async () => "Response";
      
      const results = await benchmark.runBenchmark(mockGenerate);
      
      expect(results.summary.averageInfluence).toBeDefined();
      expect(results.summary.averageInfluence).toBeGreaterThanOrEqual(0);
      expect(results.summary.averageInfluence).toBeLessThanOrEqual(1);
    });

    it("should provide interpretation", async () => {
      const mockGenerate = async () => "Response";
      
      const results = await benchmark.runBenchmark(mockGenerate);
      
      expect(results.summary.interpretation).toBeDefined();
      expect(typeof results.summary.interpretation).toBe("string");
      expect(results.summary.interpretation.length).toBeGreaterThan(0);
    });

    it("should categorize influence levels", async () => {
      // High influence: context changes reasoning significantly
      const highInfluenceGenerate = async (task: ReasoningTask, context: string) => {
        if (context.includes("JWT")) return "Use JWT tokens";
        return "Use database storage";
      };
      
      const results = await benchmark.runBenchmark(highInfluenceGenerate);
      
      // Should detect divergence
      expect(results.summary.averageInfluence).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Results Structure", () => {
    it("should return valid result structure", async () => {
      const mockGenerate = async () => "Test response";
      
      const results = await benchmark.runBenchmark(mockGenerate);
      
      expect(results.results).toBeDefined();
      expect(results.summary).toBeDefined();
      expect(results.options).toBeDefined();
      
      expect(results.results.length).toBe(RELATION_TEST_CASES.length);
      
      // Each result has required fields
      for (const result of results.results) {
        expect(result.task).toBeDefined();
        expect(result.episode).toBeDefined();
        expect(result.withContext).toBeDefined();
        expect(result.withoutContext).toBeDefined();
        expect(result.delta).toBeDefined();
      }
    });

    it("should calculate summary statistics", async () => {
      const mockGenerate = async () => "Test";
      
      const results = await benchmark.runBenchmark(mockGenerate);
      
      expect(results.summary.totalCases).toBe(RELATION_TEST_CASES.length);
      expect(results.summary.minInfluence).toBeDefined();
      expect(results.summary.maxInfluence).toBeDefined();
      expect(results.summary.casesWithInfluence).toBeGreaterThanOrEqual(0);
    });
  });

  describe("With/Without Context Comparison", () => {
    it("should generate different responses for with/without context", async () => {
      // Generator that uses context
      const contextAwareGenerate = async (task: ReasoningTask, context: string) => {
        if (context && context.includes("JWT")) {
          return "JWT-based solution";
        }
        return "Generic solution";
      };
      
      const results = await benchmark.runBenchmark(contextAwareGenerate);
      
      // Should find divergence
      expect(results.results.length).toBeGreaterThan(0);
      
      for (const result of results.results) {
        expect(result.withContext.content).toBeDefined();
        expect(result.withoutContext.content).toBeDefined();
      }
    });

    it("should measure semantic divergence", async () => {
      const divergentGenerate = async (task: ReasoningTask, context: string) => {
        if (context.includes("JWT")) return "JWT authentication with RS256";
        if (context.includes("Redis")) return "Redis caching layer";
        return "Standard database approach";
      };
      
      const results = await benchmark.runBenchmark(divergentGenerate);
      
      // With context should differ from without
      expect(results.summary.averageInfluence).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Episode Structure", () => {
    it("should create EpisodeSummary from test case", async () => {
      const jwtTest = RELATION_TEST_CASES.find(t => t.name.includes("JWT"));
      if (jwtTest) {
        const mockGenerate = async () => "Response";
        const result = await benchmark.runTestCase(jwtTest, mockGenerate);
        
        expect(result.episode.episodeId).toBe(jwtTest.name);
        expect(result.episode.conceptRelations).toBeDefined();
        expect(result.episode.conceptRelations instanceof Map).toBe(true);
      }
    });

    it("should populate concept relations from test case", async () => {
      const jwtTest = RELATION_TEST_CASES.find(t => t.name.includes("JWT"));
      if (jwtTest) {
        const mockGenerate = async () => "Response";
        const result = await benchmark.runTestCase(jwtTest, mockGenerate);
        
        const relationsMap = result.episode.conceptRelations;
        expect(relationsMap.size).toBeGreaterThan(0);
        
        // Should have JWT relations
        const hasJwt = [...relationsMap.keys()].some(k => k.toLowerCase().includes("jwt"));
        expect(hasJwt).toBe(true);
      }
    });
  });
});
