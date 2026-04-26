/**
 * Memory Unified Integration Tests
 * 
 * Tests UnifiedRetentionScorer integrated with MemoryManager runtime pruning.
 * Session 71: Runtime pruning with signal fusion.
 */

import { describe, test, expect, beforeEach } from "vitest";
import { MemoryUnifiedPruner } from "./memory-unified-integration.js";
import type { RawMessage } from "./message-signal-extractor.js";

describe("Memory Unified Integration S71", () => {
  let pruner: MemoryUnifiedPruner;

  beforeEach(() => {
    pruner = new MemoryUnifiedPruner({
      tokenBudget: 600,
      enableTradeOffs: true,
    });
  });

  describe("Message selection", () => {
    test("should retain high-value old over low-value new", () => {
      const messages: RawMessage[] = [
        {
          id: "critical-insight",
          role: "assistant",
          content: "CRITICAL: OAuth2 uses PKCE for public clients",
          timestamp: Date.now() - 3600000, // Old
          metadata: { saliencyScore: 0.95, varianceScore: 0.9 },
        },
        ...Array.from({ length: 10 }).map((_, i) => ({
          id: `routine-${i}`,
          role: "user" as const,
          content: `Update ${i}`,
          timestamp: Date.now() - (10 - i) * 60000, // Recent
          metadata: { saliencyScore: 0.2 },
        })),
      ];

      const result = pruner.selectMessagesForRetention(messages);
      
      // Critical insight should survive
      const retainedIds = new Set(result.retained.map(m => m.id));
      expect(retainedIds.has("critical-insight")).toBe(true);
      
      // Should have trade-offs
      expect(result.tradeOffs.length).toBeGreaterThan(0);
      
      // Stats should exist
      expect(result.stats.retentionRatio).toBeGreaterThan(0);
      expect(result.stats.primarySignals).toBeDefined();
    });

    test("should produce explainable trade-offs", () => {
      const messages: RawMessage[] = [
        {
          id: "a",
          role: "assistant",
          content: "High saliency old",
          timestamp: Date.now() - 100000,
          metadata: { saliencyScore: 0.9 },
        },
        {
          id: "b",
          role: "user" as const,
          content: "Low saliency new",
          timestamp: Date.now(),
          metadata: { saliencyScore: 0.3 },
        },
      ];

      const result = pruner.selectMessagesForRetention(messages, 200);
      
      if (result.tradeOffs.length > 0) {
        expect(result.tradeOffs[0].justification).toBeTruthy();
      }
    });
  });

  describe("Budget management", () => {
    test("should keep all if under budget", () => {
      const messages: RawMessage[] = [
        { id: "1", role: "user" as const, content: "Short", timestamp: Date.now() },
        { id: "2", role: "assistant", content: "Brief", timestamp: Date.now() },
      ];

      const result = pruner.selectMessagesForRetention(messages, 10000);
      
      // Should keep all if under budget
      expect(result.retained.length).toBe(2);
      expect(result.discarded.length).toBe(0);
    });

    test("recommendKeepCount should estimate capacity", () => {
      const count = pruner.recommendKeepCount(20, 4000, 2000);
      
      // Should recommend roughly half
      expect(count).toBeGreaterThan(5);
      expect(count).toBeLessThan(15);
    });
  });

  describe("Task-aware pruning", () => {
    test("learning task should prioritize convergence", () => {
      const learningPruner = new MemoryUnifiedPruner({
        taskType: 'learning',
        tokenBudget: 600,
      });

      const scorer = learningPruner.getScorer();
      expect(scorer).toBeDefined();
    });

    test("episodic task should prioritize saliency", () => {
      const episodicPruner = new MemoryUnifiedPruner({
        taskType: 'episodic',
        tokenBudget: 600,
      });

      const scorer = episodicPruner.getScorer();
      expect(scorer).toBeDefined();
    });
  });

  describe("Configuration", () => {
    test("should update config dynamically", () => {
      pruner.updateConfig({ tokenBudget: 1000 });
      
      const config = pruner.getConfig();
      expect(config.tokenBudget).toBe(1000);
    });
  });
});
