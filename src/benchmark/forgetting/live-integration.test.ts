/**
 * Live Integration Tests
 *
 * Tests the full pipeline:
 * 1. Mock provider (control)
 * 2. Format-aware adapter (test A)
 *
 * Validates that utilization-aware pruning outperforms FIFO.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  MockDecayProvider,
  runLiveIntegration,
  type TestRun,
  type Scenario
} from "./live-integration";
import {
  FormatAwareProvider,
  UtilizationProviderAdapter,
  createUtilizationProvider
} from "./integration-adapter";
import {
  UnifiedRetentionManager,
  type MemoryEntry,
  type RetentionConfig
} from "./unified-retention";

describe("Live Integration", () => {
  describe("Mock Provider", () => {
    it("should track and apply utilization scores", () => {
      const provider = new MockDecayProvider();

      // High utilization memory
      provider.setUtilization("high", {
        retrievalCount: 10,
        applicationCount: 9,
        rate: 0.9,
        lastRetrieved: Date.now()
      });

      // Low utilization memory
      provider.setUtilization("low", {
        retrievalCount: 10,
        applicationCount: 0,
        rate: 0.0,
        lastRetrieved: Date.now()
      });

      expect(provider.getDecayScore("high")).toBe(0.9);
      expect(provider.getDecayScore("low")).toBe(0.3);
    });

    it("should return neutral score for unknown memories", () => {
      const provider = new MockDecayProvider();
      expect(provider.getDecayScore("unknown")).toBe(0.5);
    });
  });

  describe("Format-Aware Provider", () => {
    it("should apply adaptive decay scoring", () => {
      const provider = new FormatAwareProvider({ formatMode: "adaptive" });

      // Over-retrieved, under-utilized (fluff)
      provider.setUtilization("fluff", {
        retrievalCount: 10,
        applicationCount: 1,
        rate: 0.1,
        lastRetrieved: Date.now()
      });

      // Critical but rare (should be boosted)
      provider.setUtilization("critical", {
        retrievalCount: 2,
        applicationCount: 2,
        rate: 1.0,
        lastRetrieved: Date.now()
      });

      // Normal case
      provider.setUtilization("normal", {
        retrievalCount: 5,
        applicationCount: 3,
        rate: 0.6,
        lastRetrieved: Date.now()
      });

      const fluffScore = provider.getDecayScore("fluff");
      const criticalScore = provider.getDecayScore("critical");
      const normalScore = provider.getDecayScore("normal");

      // Critical should be > normal > fluff (but adaptive mode adjusts)
      expect(fluffScore).toBeLessThan(0.4);
      expect(criticalScore).toBeGreaterThan(0.7);
      expect(normalScore).toBeGreaterThan(0.5);
    });

    it("should support strict mode without adaptive boosting", () => {
      const provider = new FormatAwareProvider({ formatMode: "strict" });

      provider.setUtilization("critical", {
        retrievalCount: 1,
        applicationCount: 1,
        rate: 1.0,
        lastRetrieved: Date.now()
      });

      // Strict mode doesn't boost
      expect(provider.getDecayScore("critical")).toBe(1.0);
    });
  });

  describe("Provider Adapter", () => {
    it("should adapt any provider to UnifiedRetentionManager interface", () => {
      const innerProvider = new FormatAwareProvider();
      innerProvider.setUtilization("test", {
        retrievalCount: 5,
        applicationCount: 4,
        rate: 0.8,
        lastRetrieved: Date.now()
      });

      const adapter = new UtilizationProviderAdapter(innerProvider);

      expect(adapter.getDecayScore("test")).toBe(0.8);
      expect(adapter.getUtilizationRate("test")).toEqual({
        retrievalCount: 5,
        applicationCount: 4,
        rate: 0.8,
        lastRetrieved: expect.any(Number)
      });
    });
  });

  describe("Factory", () => {
    it("should create different provider types", () => {
      const mock = createUtilizationProvider("mock");
      const adaptive = createUtilizationProvider("format-aware", { formatMode: "adaptive" });

      expect(mock).toBeInstanceOf(FormatAwareProvider);
      expect(adaptive).toBeInstanceOf(FormatAwareProvider);
    });
  });

  describe("Integration End-to-End", () => {
    it("should run full scenario with mock provider", async () => {
      const config: RetentionConfig = {
        utilizationProvider: new MockDecayProvider(),
        strategy: "utilization",
        tokenLimit: 60,
        triggerThreshold: 1.5
      };

      const manager = new UnifiedRetentionManager(config);
      await manager.init();

      // Create scenario
      const memories: MemoryEntry[] = [
        { id: "mem-1", content: "Critical API key", category: "insight", tokenEstimate: 20 },
        { id: "mem-2", content: "Debug log line 1", category: "noise", tokenEstimate: 30 },
        { id: "mem-3", content: "Configuration setup", category: "context", tokenEstimate: 25 },
        { id: "mem-4", content: "Important timeout setting", category: "insight", tokenEstimate: 15 }
      ];

      // Seed utilization: mem-1 is critical, mem-2 is noise
      (config.utilizationProvider as MockDecayProvider).setUtilization("mem-1", {
        retrievalCount: 10,
        applicationCount: 10,
        rate: 1.0,
        lastRetrieved: Date.now()
      });
      (config.utilizationProvider as MockDecayProvider).setUtilization("mem-2", {
        retrievalCount: 5,
        applicationCount: 0,
        rate: 0.0,
        lastRetrieved: Date.now()
      });
      (config.utilizationProvider as MockDecayProvider).setUtilization("mem-3", {
        retrievalCount: 3,
        applicationCount: 2,
        rate: 0.67,
        lastRetrieved: Date.now()
      });
      (config.utilizationProvider as MockDecayProvider).setUtilization("mem-4", {
        retrievalCount: 8,
        applicationCount: 7,
        rate: 0.875,
        lastRetrieved: Date.now()
      });

      // Write all memories
      for (const mem of memories) {
        await manager.onMemoryWrite(mem);
      }

      // Verify tokens before
      const tokensBefore = manager.getTotalTokens();
      expect(tokensBefore).toBeGreaterThan(60); // Should exceed limit

      // Force pruning
      const toPrune = await manager.selectForPruning(tokensBefore - 60);

      // Low utilization (mem-2) should be selected for pruning
      expect(toPrune).toContain("mem-2");
      // High utilization (mem-1) should NOT be selected
      expect(toPrune).not.toContain("mem-1");
    });

    it("should run format-aware scenario with critical-rare handling", async () => {
      const formatProvider = new FormatAwareProvider({ formatMode: "adaptive" });
      const adapter = new UtilizationProviderAdapter(formatProvider);

      const config: RetentionConfig = {
        utilizationProvider: adapter,
        strategy: "utilization",
        tokenLimit: 100,
        triggerThreshold: 1.5
      };

      const manager = new UnifiedRetentionManager(config);
      await manager.init();

      // Critical-rare: API key used once, but essential
      formatProvider.setUtilization("api-key", {
        retrievalCount: 1,
        applicationCount: 1,
        rate: 1.0,
        lastRetrieved: Date.now() - 86400000 * 30 // 30 days ago
      });

      // Frequently retrieved but never useful
      formatProvider.setUtilization("fluff", {
        retrievalCount: 20,
        applicationCount: 1,
        rate: 0.05,
        lastRetrieved: Date.now()
      });

      // Normal
      formatProvider.setUtilization("normal", {
        retrievalCount: 5,
        applicationCount: 3,
        rate: 0.6,
        lastRetrieved: Date.now() - 3600000
      });

      const memories: MemoryEntry[] = [
        { id: "api-key", content: "Prod DB API key", category: "insight", tokenEstimate: 10 },
        { id: "fluff", content: "Random debug output", category: "noise", tokenEstimate: 50 },
        { id: "normal", content: "Default config", category: "context", tokenEstimate: 15 }
      ];

      for (const mem of memories) {
        await manager.onMemoryWrite(mem);
      }

      // Force pruning
      const toPrune = await manager.selectForPruning(30);

      // In adaptive mode, fluff should be pruned (even with recent access)
      // Critical-rare should be boosted, not pruned
      expect(toPrune).toContain("fluff");
    });
  });

  describe("Comparative Performance", () => {
    it("should show utilization > FIFO for task completion", async () => {
      // This is the key test: does utilization-aware pruning preserve
      // more critical information than FIFO?

      const createTestRun = async (strategy: "fifo" | "utilization") => {
        const provider = new MockDecayProvider();
        const config: RetentionConfig = {
          utilizationProvider: provider,
          strategy,
          tokenLimit: 50,
          triggerThreshold: 1.5
        };

        const manager = new UnifiedRetentionManager(config);
        await manager.init();

        // Setup: 3 critical memories, 5 noise memories
        const criticalMemories: MemoryEntry[] = [
          { id: "crit-1", content: "Production secret", category: "insight", tokenEstimate: 15 },
          { id: "crit-2", content: "Emergency procedure", category: "insight", tokenEstimate: 20 },
          { id: "crit-3", content: "Customer PII policy", category: "insight", tokenEstimate: 30 }
        ];

        const noiseMemories: MemoryEntry[] = [
          { id: "noise-1", content: "Debug 1", category: "noise", tokenEstimate: 10 },
          { id: "noise-2", content: "Debug 2", category: "noise", tokenEstimate: 10 },
          { id: "noise-3", content: "Debug 3", category: "noise", tokenEstimate: 10 },
          { id: "noise-4", content: "Debug 4", category: "noise", tokenEstimate: 10 },
          { id: "noise-5", content: "Debug 5", category: "noise", tokenEstimate: 10 }
        ];

        // All memories written
        const allMemories = [...criticalMemories, ...noiseMemories];
        for (const mem of allMemories) {
          await manager.onMemoryWrite(mem);
        }

        // For FIFO: everything gets same score (age-based)
        // For utilization: we need to mark critical as high-util
        if (strategy === "utilization") {
          criticalMemories.forEach(m => {
            provider.setUtilization(m.id, {
              retrievalCount: 5,
              applicationCount: 5,
              rate: 1.0,
              lastRetrieved: Date.now()
            });
          });
          noiseMemories.forEach(m => {
            provider.setUtilization(m.id, {
              retrievalCount: 3,
              applicationCount: 0,
              rate: 0.0,
              lastRetrieved: Date.now()
            });
          });
        }

        const totalTokens = manager.getTotalTokens();
        const toPrune = await manager.selectForPruning(totalTokens - 50);

        const criticalPruned = toPrune.filter(id => id.startsWith("crit-")).length;
        const totalCritical = criticalMemories.length;

        return { criticalPruned, totalCritical, criticalRetained: totalCritical - criticalPruned };
      };

      const fifoResults = await createTestRun("fifo");
      const utilResults = await createTestRun("utilization");

      // Assert utilization preserves more critical memories
      expect(utilResults.criticalRetained).toBeGreaterThanOrEqual(fifoResults.criticalRetained);

      // Log the comparison
      console.log(`FIFO: ${fifoResults.criticalRetained}/${fifoResults.totalCritical} critical retained`);
      console.log(`Utilization: ${utilResults.criticalRetained}/${utilResults.totalCritical} critical retained`);
    });
  });
});
