/**
 * Tests for Multi-Layer Resolution Engine
 * 
 * Validates:
 * 1. Conflict detection works correctly
 * 2. Each resolution strategy produces expected output
 * 3. Metrics tracking is accurate
 * 4. Integration patterns work
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  MultiLayerResolutionEngine,
  type RecommendationProvider,
} from "./engine.js";
import type { LayerRecommendation, ResolutionStrategy } from "./types.js";

describe("MultiLayerResolutionEngine", () => {
  let engine: MultiLayerResolutionEngine;

  beforeEach(() => {
    engine = new MultiLayerResolutionEngine({
      strategy: "hybrid",
      minConfidence: 0.3,
      conflictWindowMs: 86400000, // 24 hours
    });
  });

  describe("Provider Registration", () => {
    it("should register providers", async () => {
      const mockProvider: RecommendationProvider = {
        name: "test",
        getRecommendations: async () => [
          {
            source: "capsule",
            type: "task",
            content: "Write tests",
            confidence: 0.9,
            timestamp: Date.now(),
          },
        ],
      };

      engine.registerProvider(mockProvider);
      const recs = await engine.collectRecommendations();

      expect(recs).toHaveLength(1);
      expect(recs[0].content).toBe("Write tests");
    });

    it("should unregister providers", async () => {
      const mockProvider: RecommendationProvider = {
        name: "test",
        getRecommendations: async () => [],
      };

      engine.registerProvider(mockProvider);
      engine.unregisterProvider("test");

      const recs = await engine.collectRecommendations();
      expect(recs).toHaveLength(0);
    });

    it("should handle provider failures gracefully", async () => {
      const failingProvider: RecommendationProvider = {
        name: "failing",
        getRecommendations: async () => {
          throw new Error("Provider error");
        },
      };

      engine.registerProvider(failingProvider);

      // Should not throw
      const recs = await engine.collectRecommendations();
      expect(recs).toHaveLength(0);
    });
  });

  describe("Conflict Detection", () => {
    it("should detect temporal conflicts", () => {
      const now = Date.now();
      const recommendations: LayerRecommendation[] = [
        {
          source: "capsule",
          type: "task",
          content: "Write tests",
          confidence: 0.9,
          timestamp: now,
        },
        {
          source: "episode",
          type: "task",
          content: "Refactor code",
          confidence: 0.8,
          timestamp: now - 1000, // 1 second ago
        },
      ];

      const conflicts = engine.detectConflicts(recommendations);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].recommendations).toHaveLength(2);
      expect(conflicts[0].conflictType).toBe("temporal");
    });

    it("should not detect conflicts outside time window", () => {
      const now = Date.now();
      const recommendations: LayerRecommendation[] = [
        {
          source: "capsule",
          type: "task",
          content: "Write tests",
          confidence: 0.9,
          timestamp: now,
        },
        {
          source: "episode",
          type: "task",
          content: "Refactor code",
          confidence: 0.8,
          timestamp: now - 172800000, // 2 days ago (outside window)
        },
      ];

      const conflicts = engine.detectConflicts(recommendations);
      expect(conflicts).toHaveLength(0);
    });

    it("should not detect conflicts for same content", () => {
      const now = Date.now();
      const recommendations: LayerRecommendation[] = [
        {
          source: "capsule",
          type: "task",
          content: "Write tests",
          confidence: 0.9,
          timestamp: now,
        },
        {
          source: "episode",
          type: "task",
          content: "Write tests", // Same content
          confidence: 0.8,
          timestamp: now - 1000,
        },
      ];

      const conflicts = engine.detectConflicts(recommendations);
      expect(conflicts).toHaveLength(0); // No conflict - same content = agreement
    });

    it("should not detect conflicts for same source", () => {
      const now = Date.now();
      const recommendations: LayerRecommendation[] = [
        {
          source: "capsule",
          type: "task",
          content: "Write tests",
          confidence: 0.9,
          timestamp: now,
        },
        {
          source: "capsule", // Same source
          type: "task",
          content: "Refactor code",
          confidence: 0.8,
          timestamp: now - 1000,
        },
      ];

      const conflicts = engine.detectConflicts(recommendations);
      expect(conflicts).toHaveLength(0); // No conflict - same source
    });

    it("should filter by minimum confidence", async () => {
      const mockProvider: RecommendationProvider = {
        name: "test",
        getRecommendations: async () => [
          {
            source: "capsule",
            type: "task",
            content: "High confidence task",
            confidence: 0.9,
            timestamp: Date.now(),
          },
          {
            source: "capsule",
            type: "task",
            content: "Low confidence task",
            confidence: 0.1, // Below threshold
            timestamp: Date.now(),
          },
        ],
      };

      engine.registerProvider(mockProvider);
      const recs = await engine.collectRecommendations();

      expect(recs).toHaveLength(1);
      expect(recs[0].content).toBe("High confidence task");
    });
  });

  describe("Resolution Strategies", () => {
    const createTestCluster = () => ({
      recommendations: [
        {
          source: "capsule",
          type: "task",
          content: "Write tests",
          confidence: 0.9,
          timestamp: Date.now() - 1000,
        },
        {
          source: "episode",
          type: "task",
          content: "Refactor code",
          confidence: 0.6,
          timestamp: Date.now(),
        },
      ] as LayerRecommendation[],
      timeframe: {
        start: Date.now() - 2000,
        end: Date.now(),
      },
      conflictType: "temporal" as const,
      severity: 0.5,
    });

    it("should resolve by confidence", async () => {
      const cluster = createTestCluster();
      const result = await engine.resolveConflict(cluster, "confidence");

      expect(result.selected.content).toBe("Write tests");
      expect(result.selected.confidence).toBe(0.9);
      expect(result.rationale).toContain("highest confidence");
    });

    it("should resolve by recency", async () => {
      const cluster = createTestCluster();
      const result = await engine.resolveConflict(cluster, "recency");

      expect(result.selected.content).toBe("Refactor code"); // More recent
      expect(result.rationale).toContain("most recent");
    });

    it("should resolve by priority ordering", async () => {
      const cluster = createTestCluster();
      // Set custom priority ordering
      engine = new MultiLayerResolutionEngine({
        sourcePriority: ["episode", "capsule"], // Episode has priority
      });

      const result = await engine.resolveConflict(cluster, "priority");
      expect(result.selected.source).toBe("episode");
    });

    it("should resolve by consensus", async () => {
      // Create cluster with agreement
      const now = Date.now();
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Write tests",
            confidence: 0.9,
            timestamp: now - 1000,
          },
          {
            source: "episode",
            type: "task",
            content: "Write tests", // Same content
            confidence: 0.8,
            timestamp: now,
          },
          {
            source: "foraging",
            type: "task",
            content: "Refactor code", // Different
            confidence: 0.7,
            timestamp: now - 500,
          },
        ] as LayerRecommendation[],
        timeframe: { start: now - 2000, end: now },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      const result = await engine.resolveConflict(cluster, "consensus");
      expect(result.selected.content).toBe("Write tests"); // 2 votes
      expect(result.consensusScore).toBeGreaterThan(0.5);
    });

    it("should resolve by hybrid scoring", async () => {
      const cluster = createTestCluster();
      const result = await engine.resolveConflict(cluster, "hybrid");

      // Hybrid should produce a result
      expect(result.selected).toBeDefined();
      expect(result.rationale).toContain("hybrid");
      expect(result.resolutionTimeMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Metrics", () => {
    it("should track resolution count", async () => {
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: Date.now(),
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: Date.now(),
          },
        ] as LayerRecommendation[],
        timeframe: { start: Date.now() - 1000, end: Date.now() },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      await engine.resolveConflict(cluster);
      await engine.resolveConflict(cluster);

      const metrics = engine.getMetrics();
      expect(metrics.totalResolutions).toBe(2);
    });

    it("should calculate average consensus", async () => {
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: Date.now(),
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: Date.now(),
          },
        ] as LayerRecommendation[],
        timeframe: { start: Date.now() - 1000, end: Date.now() },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      await engine.resolveConflict(cluster);
      const metrics = engine.getMetrics();

      expect(metrics.averageConsensus).toBeGreaterThan(0);
      expect(metrics.averageConsensus).toBeLessThanOrEqual(1);
    });

    it("should track strategy-specific performance", async () => {
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: Date.now(),
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: Date.now(),
          },
        ] as LayerRecommendation[],
        timeframe: { start: Date.now() - 1000, end: Date.now() },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      await engine.resolveConflict(cluster, "confidence");
      await engine.resolveConflict(cluster, "consensus");
      await engine.resolveConflict(cluster, "confidence");

      const metrics = engine.getMetrics();
      expect(metrics.strategyPerformance.confidence.uses).toBe(2);
      expect(metrics.strategyPerformance.consensus.uses).toBe(1);
    });

    it("should calculate disagreement rate correctly", async () => {
      // Simulate 10 resolutions with 3 conflicts
      // Need to trigger resolutions to increment totalResolutions
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: Date.now(),
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: Date.now(),
          },
        ] as LayerRecommendation[],
        timeframe: { start: Date.now() - 1000, end: Date.now() },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      // Run 10 resolutions
      for (let i = 0; i < 10; i++) {
        await engine.resolveConflict(cluster);
      }
      
      // Record 3 conflicts total
      engine.recordConflicts(3);

      expect(engine.getDisagreementRate()).toBeCloseTo(0.3, 1);
    });

    it("should reset metrics", async () => {
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: Date.now(),
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: Date.now(),
          },
        ] as LayerRecommendation[],
        timeframe: { start: Date.now() - 1000, end: Date.now() },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      await engine.resolveConflict(cluster);
      engine.resetMetrics();

      const metrics = engine.getMetrics();
      expect(metrics.totalResolutions).toBe(0);
      expect(metrics.averageConsensus).toBe(0);
    });
  });

  describe("Integration Scenarios", () => {
    it("should handle empty recommendations", async () => {
      const mockProvider: RecommendationProvider = {
        name: "empty",
        getRecommendations: async () => [],
      };

      engine.registerProvider(mockProvider);
      const results = await engine.resolveAll();

      expect(results).toHaveLength(0);
    });

    it("should handle single recommendation (no conflict)", async () => {
      const mockProvider: RecommendationProvider = {
        name: "single",
        getRecommendations: async () => [
          {
            source: "capsule",
            type: "task",
            content: "Only task",
            confidence: 0.9,
            timestamp: Date.now(),
          },
        ],
      };

      engine.registerProvider(mockProvider);
      const results = await engine.resolveAll();

      expect(results).toHaveLength(1);
      expect(results[0].selected.content).toBe("Only task");
      expect(results[0].consensusScore).toBe(1.0); // No conflict = full consensus
      expect(results[0].conflicts).toHaveLength(0);
    });

    it("should resolve multiple conflicting clusters", async () => {
      const now = Date.now();
      const mockProvider: RecommendationProvider = {
        name: "multi",
        getRecommendations: async () => [
          // Cluster 1: Task conflicts
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: now,
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: now - 1000,
          },
          // Cluster 2: Goal conflicts (different type, separate)
          {
            source: "capsule",
            type: "goal",
            content: "Goal X",
            confidence: 0.7,
            timestamp: now - 2000,
          },
          {
            source: "foraging",
            type: "goal",
            content: "Goal Y",
            confidence: 0.6,
            timestamp: now - 2500,
          },
        ],
      };

      engine.registerProvider(mockProvider);
      const results = await engine.resolveAll();

      expect(results.length).toBeGreaterThanOrEqual(1);
    });

    it("should work with different recommendation types", async () => {
      const now = Date.now();
      const recommendations: LayerRecommendation[] = [
        {
          source: "capsule",
          type: "goal",
          content: "Improve cold-start",
          confidence: 0.9,
          timestamp: now,
        },
        {
          source: "episode",
          type: "task",
          content: "Write benchmark",
          confidence: 0.8,
          timestamp: now,
        },
        {
          source: "foraging",
          type: "file",
          content: "/shared/inbox/all/",
          confidence: 0.7,
          timestamp: now,
        },
      ];

      const mockProvider: RecommendationProvider = {
        name: "typed",
        getRecommendations: async () => recommendations,
      };

      engine.registerProvider(mockProvider);
      const recs = await engine.collectRecommendations();

      expect(recs).toHaveLength(3);
      const types = recs.map((r) => r.type);
      expect(types).toContain("goal");
      expect(types).toContain("task");
      expect(types).toContain("file");
    });
  });

  describe("Validation: Falsification Criteria", () => {
    it("should be able to measure disagreement rate", async () => {
      // This test validates we CAN measure falsification criteria #1
      const now = Date.now();
      const manyConflicts: LayerRecommendation[] = [];

      // Create many conflicting recommendations
      for (let i = 0; i < 10; i++) {
        manyConflicts.push({
          source: i % 2 === 0 ? "capsule" : "episode",
          type: "task",
          content: `Task ${i}`,
          confidence: 0.5 + i * 0.05,
          timestamp: now - i * 1000,
        });
      }

      const mockProvider: RecommendationProvider = {
        name: "conflicts",
        getRecommendations: async () => manyConflicts,
      };

      engine.registerProvider(mockProvider);
      await engine.resolveAll();

      const rate = engine.getDisagreementRate();
      expect(typeof rate).toBe("number");
      expect(rate).toBeGreaterThanOrEqual(0);
      expect(rate).toBeLessThanOrEqual(1);
    });

    it("should be able to compare strategies", async () => {
      // This test validates we CAN measure falsification criteria #2
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: Date.now() - 1000,
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: Date.now(),
          },
        ] as LayerRecommendation[],
        timeframe: { start: Date.now() - 2000, end: Date.now() },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      const strategies: ResolutionStrategy[] = [
        "confidence",
        "recency",
        "priority",
        "consensus",
        "hybrid",
      ];

      const results: Map<ResolutionStrategy, string> = new Map();

      for (const strategy of strategies) {
        const result = await engine.resolveConflict(cluster, strategy);
        results.set(strategy, result.selected.content);
      }

      // Different strategies can produce different results
      // Which is what we need to test falsification criterion #2
      expect(results.size).toBe(5);
    });

    it("should track resolution time overhead", async () => {
      // This test validates we CAN measure falsification criteria #3
      const cluster = {
        recommendations: [
          {
            source: "capsule",
            type: "task",
            content: "Task A",
            confidence: 0.9,
            timestamp: Date.now(),
          },
          {
            source: "episode",
            type: "task",
            content: "Task B",
            confidence: 0.8,
            timestamp: Date.now(),
          },
        ] as LayerRecommendation[],
        timeframe: { start: Date.now() - 1000, end: Date.now() },
        conflictType: "temporal" as const,
        severity: 0.5,
      };

      const result = await engine.resolveConflict(cluster);

      expect(result.resolutionTimeMs).toBeGreaterThanOrEqual(0);
      // Should be fast (<100ms per design spec)
      expect(result.resolutionTimeMs).toBeLessThan(100);
    });
  });
});
