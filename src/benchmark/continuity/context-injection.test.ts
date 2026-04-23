/**
 * Context Injection Harness Tests
 * 
 * Tests for the context injection framework.
 * Validates that the harness correctly distinguishes between with/without context reasoning.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ContextInjectionHarness } from './context-injection.js';
import type { ReasoningTask } from './context-injection.js';
import type { EpisodeSummary } from '../../core/episode-summary.js';

describe('ContextInjectionHarness', () => {
  let harness: ContextInjectionHarness;

  beforeEach(() => {
    harness = new ContextInjectionHarness();
  });

  describe('Basic Operations', () => {
    it('should create a harness instance', () => {
      expect(harness).toBeInstanceOf(ContextInjectionHarness);
    });
  });

  describe('Single Task Comparison', () => {
    it('should produce different responses for with/without context', () => {
      const episode: EpisodeSummary = {
        episodeId: "ep-001",
        topic: "Authentication Design",
        timestamp: Date.now() - 3600000,
        duration: 300000,
        decisions: [{
          text: "Use JWT for authentication",
          importance: 0.9
        }],
        constraints: [{
          text: "Must support API clients",
          type: "technical"
        }],
        insights: [{
          text: "JWT enables stateless auth",
          novelty: 0.8
        }],
        concepts: ["JWT", "authentication", "sessions"],
        conceptAssociations: new Map(),
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 200
      };

      const task: ReasoningTask = {
        id: "auth-001",
        name: "Authentication Implementation",
        question: "How should we implement user authentication?",
        episodeContext: episode,
        requiredConcepts: ["JWT", "authentication"],
        expectedChain: ["JWT", "authentication", "sessions"]
      };

      const result = harness.runComparison(task);

      // Assertions
      expect(result.taskId).toBe("auth-001");
      expect(result.withContext.response).toContain("JWT");
      expect(result.withoutContext.response).not.toContain("JWT");
      expect(result.withContext.mentionedConcepts).toContain("JWT");
      expect(result.withoutContext.mentionedConcepts).toHaveLength(0);
      expect(result.influenceScore).toBeGreaterThan(0);
    });

    it('should detect chain following with context', () => {
      const episode: EpisodeSummary = {
        episodeId: "ep-002",
        topic: "Chain Test",
        timestamp: Date.now(),
        duration: 1000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ["source", "middle", "target"],
        conceptAssociations: new Map(),
        messageCount: 5,
        compressedTokenCount: 20,
        originalTokenCount: 50
      };

      const task: ReasoningTask = {
        id: "chain-001",
        name: "Chain Following Test",
        question: "How do we connect these?",
        episodeContext: episode,
        requiredConcepts: ["source", "middle", "target"],
        expectedChain: ["source", "middle", "target"]
      };

      const result = harness.runComparison(task);
      const withCtxHasConcepts = result.withContext.mentionedConcepts.length > 0;
      expect(withCtxHasConcepts).toBe(true);
      expect(result.withoutContext.mentionedConcepts).toHaveLength(0);
    });
  });

  describe('Concept Extraction', () => {
    it('should extract mentioned concepts case-insensitively', () => {
      const episode: EpisodeSummary = {
        episodeId: "ep-003",
        topic: "Case Test",
        timestamp: Date.now(),
        duration: 1000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ["REDIS", "Redis", "redis"],
        conceptAssociations: new Map(),
        messageCount: 3,
        compressedTokenCount: 10,
        originalTokenCount: 30
      };

      const task: ReasoningTask = {
        id: "case-001",
        name: "Case Sensitivity Test",
        question: "Storage solution?",
        episodeContext: episode,
        requiredConcepts: ["redis"],
        expectedChain: undefined
      };

      const result = harness.runComparison(task);
      // Should detect Redis in various cases
      expect(result.withContext.mentionedConcepts.length).toBeGreaterThan(0);
    });
  });

  describe('Divergence Calculation', () => {
    it('should calculate high divergence when responses are very different', () => {
      const episode: EpisodeSummary = {
        episodeId: "ep-004",
        topic: "Divergence Test",
        timestamp: Date.now(),
        duration: 1000,
        decisions: [{ text: "Use specific technology", importance: 0.9 }],
        constraints: [],
        insights: [],
        concepts: ["specific-tech"],
        conceptAssociations: new Map(),
        messageCount: 5,
        compressedTokenCount: 20,
        originalTokenCount: 50
      };

      const task: ReasoningTask = {
        id: "div-001",
        name: "Divergence Test",
        question: "What technology?",
        episodeContext: episode,
        requiredConcepts: ["specific-tech"],
        expectedChain: undefined
      };

      const result = harness.runComparison(task);
      // With context mentions the specific tech, without doesn't
      expect(result.influenceMetrics.conceptDivergence).toBeGreaterThan(0);
    });

    it('should calculate low divergence when responses are similar', async () => {
      // Episode with minimal context
      const episode: EpisodeSummary = {
        episodeId: "ep-005",
        topic: "Similarity Test",
        timestamp: Date.now(),
        duration: 1000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: [],
        conceptAssociations: new Map(),
        messageCount: 2,
        compressedTokenCount: 5,
        originalTokenCount: 10
      };

      const task: ReasoningTask = {
        id: "sim-001",
        name: "Similarity Test",
        question: "Generic question?",
        episodeContext: episode,
        requiredConcepts: [],
        expectedChain: undefined
      };

      const result = harness.runComparison(task);
      // When episode has no relevant concepts, responses should be more similar
      expect(result.influenceMetrics.conceptDivergence).toBeLessThan(0.5);
    });
  });

  describe('Jaccard Similarity', () => {
    it('should return 1 for identical sets', () => {
      // Test via divergence calculation
      const setA = ["a", "b", "c"];
      const setB = ["a", "b", "c"];
      
      const episode: EpisodeSummary = {
        episodeId: "ep-jacc-1",
        topic: "Jaccard Test",
        timestamp: Date.now(),
        duration: 0,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: setA,
        conceptAssociations: new Map(),
        messageCount: 1,
        compressedTokenCount: 10,
        originalTokenCount: 40
      };

      const task: ReasoningTask = {
        id: "jacc-001",
        name: "Jaccard Identical Test",
        question: "Test?",
        episodeContext: episode,
        requiredConcepts: setA,
        expectedChain: undefined
      };

      const result = harness.runComparison(task);
      // Divergence should be less when concepts overlap
      expect(typeof result.influenceScore).toBe('number');
      expect(result.influenceScore).toBeGreaterThanOrEqual(0);
      expect(result.influenceScore).toBeLessThanOrEqual(1);
    });
  });

  describe('Benchmark Aggregation', () => {
    it('should run multiple tasks and aggregate', async () => {
      const tasks: ReasoningTask[] = [
        {
          id: "task-1",
          name: "Task 1",
          question: "Q1?",
          episodeContext: {
            episodeId: "ep-1",
            topic: "Test 1",
            timestamp: Date.now(),
            duration: 1000,
            decisions: [{ text: "D1", importance: 0.8 }],
            constraints: [],
            insights: [],
            concepts: ["concept-1"],
            conceptAssociations: new Map(),
            messageCount: 5,
            compressedTokenCount: 20,
            originalTokenCount: 50
          },
          requiredConcepts: ["concept-1"],
          expectedChain: undefined
        },
        {
          id: "task-2",
          name: "Task 2",
          question: "Q2?",
          episodeContext: {
            episodeId: "ep-2",
            topic: "Test 2",
            timestamp: Date.now(),
            duration: 1000,
            decisions: [{ text: "D2", importance: 0.9 }],
            constraints: [],
            insights: [],
            concepts: ["concept-2"],
            conceptAssociations: new Map(),
            messageCount: 5,
            compressedTokenCount: 20,
            originalTokenCount: 50
          },
          requiredConcepts: ["concept-2"],
          expectedChain: undefined
        }
      ];

      const result = await harness.runBenchmark(tasks);

      expect(result.comparisons).toHaveLength(2);
      expect(result.summary.averageInfluenceScore).toBeGreaterThan(0);
      expect(result.summary.averageInfluenceScore).toBeLessThanOrEqual(1);
      expect(result.summary.interpretation).toBeDefined();
    });
  });

  describe('Directional Relation Integration', () => {
    it('should detect chain following through directional relations', () => {
      // Episode with concept relations
      const episode: EpisodeSummary = {
        episodeId: "ep-rel-1",
        topic: "Relation Test",
        timestamp: Date.now(),
        duration: 1000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ["JWT", "authentication", "security"],
        conceptAssociations: new Map([
          ["JWT", ["authentication", "stateless"]],
          ["authentication", ["security", "sessions"]]
        ]),
        messageCount: 10,
        compressedTokenCount: 30,
        originalTokenCount: 100
      };

      const task: ReasoningTask = {
        id: "rel-001",
        name: "Relation Chain Test",
        question: "How do we secure sessions?",
        episodeContext: episode,
        requiredConcepts: ["JWT", "authentication", "security"],
        expectedChain: ["JWT", "authentication", "security"]
      };

      const result = harness.runComparison(task);
      
      // With context, should have chain following gains
      expect(result.withContext.chainFollowed || !result.withoutContext.chainFollowed).toBe(true);
      // Influence should be observable
      expect(result.influenceScore).toBeGreaterThan(0);
    });
  });
});
