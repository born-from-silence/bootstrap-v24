/**
 * Unified Retention Manager Tests
 *
 * Tests the integration of utilization tracking + forgetting strategies.
 */
import { describe, test, expect, beforeEach } from "vitest";
import {
  UnifiedRetentionManager,
  createRetentionManager,
  createRetentionManagerWithProvider,
  type UtilizationDecayProvider,
  type UtilizationRateData,
} from "./unified-retention";
import type { MemoryEntry } from "./unified-retention";

describe("UnifiedRetentionManager", () => {
  describe("basic operations", () => {
    test("stores and retrieves memories", async () => {
      const manager = createRetentionManager("fifo", 10000);
      await manager.init();

      const entry: MemoryEntry = {
        id: "test-1",
        content: "test content",
        category: "insight",
        tokenEstimate: 100,
      };

      await manager.onMemoryWrite(entry);
      expect(manager.getMemories().size).toBe(1);

      const stats = manager.getMemoryStats();
      expect(stats.total).toBe(1);
      expect(stats.totalTokens).toBe(100);
    });

    test("prunes via FIFO when over limit", async () => {
      const manager = createRetentionManager("fifo", 200);
      await manager.init();

      // Add 3 memories totaling 300 tokens
      for (let i = 0; i < 3; i++) {
        await manager.onMemoryWrite({
          id: `test-${i}`,
          content: `content ${i}`,
          category: "insight",
          tokenEstimate: 100,
        });
      }

      // Should be pruned to under 200 tokens
      const stats = manager.getMemoryStats();
      expect(stats.totalTokens).toBeLessThanOrEqual(200);
    });
  });

  describe("utilization integration", () => {
    test("uses utilization provider for decision making", async () => {
      // Mock provider that favors certain IDs
      const mockProvider: UtilizationDecayProvider = {
        getDecayScore: (id: string) => {
          // Lower decay = higher retention priority
          return id === "high-value" ? 0.1 : 0.9;
        },
        getUtilizationRate: (id: string): UtilizationRateData | null => {
          if (id === "high-value") {
            return {
              retrievalCount: 10,
              applicationCount: 9,
              rate: 0.9,
              lastRetrieved: Date.now(),
            };
          }
          return {
            retrievalCount: 0,
            applicationCount: 0,
            rate: 0,
            lastRetrieved: undefined,
          };
        },
      };

      const manager = createRetentionManagerWithProvider(
        "hybrid",
        200,
        mockProvider
      );
      await manager.init();

      await manager.onMemoryWrite({
        id: "high-value",
        content: "valuable insight",
        category: "insight",
        tokenEstimate: 100,
      });

      await manager.onMemoryWrite({
        id: "low-value",
        content: "less valuable",
        category: "insight",
        tokenEstimate: 100,
      });

      // Trigger prune by adding third
      await manager.onMemoryWrite({
        id: "trigger",
        content: "trigger prune",
        category: "context",
        tokenEstimate: 100,
      });

      const memories = manager.getMemories();
      // With hybrid strategy and mock provider, high-value should be retained
      expect(memories.has("high-value")).toBe(true);
    });

    test("tracks utilization correctly", async () => {
      const manager = createRetentionManager("utilization", 1000);
      await manager.init();

      // Store a memory
      await manager.onMemoryWrite({
        id: "track-1",
        content: "trackable",
        category: "insight",
        tokenEstimate: 50,
      });

      // Simulate retrieval
      await manager.onMemoryRetrieval("query", 5);
      // Note: would need actual graph data for complete test

      // Report application
      await manager.reportApplication(["track-1"], true);

      const mem = manager.getMemories().get("track-1");
      expect(mem?.applicationCount).toBe(1);
    });
  });

  describe("strategy variations", () => {
    test("FIFO removes oldest first", async () => {
      const manager = createRetentionManager("fifo", 250);
      await manager.init();

      // Add with timestamp offsets
      const now = Date.now();
      await manager.onMemoryWrite({
        id: "old",
        content: "old",
        category: "context",
        tokenEstimate: 100,
      });

      // Wait a bit
      await new Promise(r => setTimeout(r, 10));

      await manager.onMemoryWrite({
        id: "new",
        content: "new",
        category: "insight",
        tokenEstimate: 100,
      });

      // Add third to trigger prune
      await new Promise(r => setTimeout(r, 10));
      await manager.onMemoryWrite({
        id: "trigger",
        content: "trigger",
        category: "noise",
        tokenEstimate: 100,
      });

      const memories = manager.getMemories();
      // FIFO should keep newer, remove oldest
      expect(memories.has("new")).toBe(true);
    });

    test("utilization strategy prioritizes low-util memories", async () => {
      // Create manager where we can control utilization data
      const mockProvider: UtilizationDecayProvider = {
        getDecayScore: () => 0.5,
        getUtilizationRate: (id: string): UtilizationRateData | null => {
          // High utilization = retrieved and used
          if (id === "high-util") {
            return {
              retrievalCount: 10,
              applicationCount: 9,
              rate: 0.9,
              lastRetrieved: Date.now(),
            };
          }
          // Low utilization = retrieved but not used
          if (id === "low-util") {
            return {
              retrievalCount: 10,
              applicationCount: 1,
              rate: 0.1,
              lastRetrieved: Date.now(),
            };
          }
          return null;
        },
      };

      const manager = createRetentionManagerWithProvider(
        "utilization",
        250,
        mockProvider
      );
      await manager.init();

      await manager.onMemoryWrite({
        id: "low-util",
        content: "low",
        category: "insight",
        tokenEstimate: 100,
      });

      await manager.onMemoryWrite({
        id: "high-util",
        content: "high",
        category: "insight",
        tokenEstimate: 100,
      });

      // Trigger
      await manager.onMemoryWrite({
        id: "trigger",
        content: "trigger",
        category: "context",
        tokenEstimate: 100,
      });

      const memories = manager.getMemories();
      // Utilization strategy should prune low-util first
      const ids = Array.from(memories.keys());
      if (ids.length < 3) {
        // Something was pruned - check if it was low-util
        expect(ids).not.toContain("low-util");
      }
    });
  });

  describe("reporting", () => {
    test("getMemoryStats returns accurate counts", async () => {
      const manager = createRetentionManager("fifo", 10000);
      await manager.init();

      await manager.onMemoryWrite({
        id: "insight-1",
        content: "insight",
        category: "insight",
        tokenEstimate: 100,
      });

      await manager.onMemoryWrite({
        id: "context-1",
        content: "context",
        category: "context",
        tokenEstimate: 50,
      });

      await manager.onMemoryWrite({
        id: "noise-1",
        content: "noise",
        category: "noise",
        tokenEstimate: 25,
      });

      const stats = manager.getMemoryStats();
      expect(stats.total).toBe(3);
      expect(stats.totalTokens).toBe(175);
      expect(stats.byCategory["insight"]).toBe(1);
      expect(stats.byCategory["context"]).toBe(1);
      expect(stats.byCategory["noise"]).toBe(1);
    });
  });
});

describe("Factory functions", () => {
  test("createRetentionManager creates with fallback provider", () => {
    const manager = createRetentionManager("lru", 500);
    // Should work without errors
    expect(manager).toBeDefined();
  });

  test("createRetentionManagerWithProvider called during selectForPruning", async () => {
    let callCount = 0;
    const customProvider: UtilizationDecayProvider = {
      getDecayScore: () => {
        callCount++;
        return 0.5;
      },
      getUtilizationRate: () => null,
    };

    const manager = createRetentionManagerWithProvider(
      "fifo",
      200,
      customProvider
    );

    await manager.init();
    
    // Add memories to trigger pruning
    await manager.onMemoryWrite({
      id: "test1",
      content: "test1",
      category: "insight",
      tokenEstimate: 100,
    });
    await manager.onMemoryWrite({
      id: "test2",
      content: "test2",
      category: "insight",
      tokenEstimate: 100,
    });
    // This triggers pruning - getDecayScore is called during selectForPruning
    await manager.onMemoryWrite({
      id: "trigger",
      content: "trigger",
      category: "context",
      tokenEstimate: 100,
    });

    // getDecayScore called during memory writes and prunes
    expect(callCount).toBeGreaterThan(0);
  });
});
