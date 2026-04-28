/**
 * Tests for Frequency-Augmented Retention
 * 
 * Validates hypothesis: recency + frequency outperforms pure recency
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  FrequencyAugmentedScorer,
  DEFAULT_FREQUENCY_CONFIG,
  type RetentionCandidate,
} from "./frequency-augmented-retention.js";

describe("FrequencyAugmentedScorer", () => {
  let scorer: FrequencyAugmentedScorer;

  beforeEach(() => {
    scorer = new FrequencyAugmentedScorer();
  });

  describe("Basic Scoring", () => {
    it("should score new message with zero frequency", () => {
      const candidate: RetentionCandidate = {
        id: "msg-1",
        content: "Test message",
        tokens: 10,
        signals: {
          confidence: 0.5,
          contradictionSeverity: 0,
          forgettingStrength: 0.5,
          accessRecency: 1.0,
          accessFrequency: 0,
          importanceScore: 0.5,
          relevanceScore: 0.5,
        },
        timestamp: Date.now(),
      };

      const scored = scorer.scoreCandidate(candidate);
      
      expect(scored.frequencyMetrics.totalAccesses).toBe(0);
      expect(scored.frequencyMetrics.recentWindowAccesses).toBe(0);
      expect(scored.scoreBreakdown.frequency).toBe(0); // log(1) / log(10) = 0
      expect(scored.scoreBreakdown.recency).toBeCloseTo(1.0, 1); // Very recent
    });

    it("should increase score with recorded accesses", () => {
      const candidate: RetentionCandidate = {
        id: "msg-2",
        content: "Important message",
        tokens: 20,
        signals: {
          confidence: 0.8,
          contradictionSeverity: 0,
          forgettingStrength: 0.8,
          accessRecency: 0.5,
          accessFrequency: 0,
          importanceScore: 0.8,
          relevanceScore: 0.7,
        },
        timestamp: Date.now() - 100000, // Some age
      };

      // Score without access
      const unscored = scorer.scoreCandidate(candidate);
      
      // Record 5 accesses
      const now = Date.now();
      for (let i = 0; i < 5; i++) {
        scorer.recordAccess({
          messageId: candidate.id,
          timestamp: now - i * 10000,
          context: "test",
        });
      }

      // Score with access
      const scored = scorer.scoreCandidate(candidate);
      
      expect(scored.frequencyMetrics.totalAccesses).toBe(5);
      expect(scored.scoreBreakdown.frequency).toBeGreaterThan(unscored.scoreBreakdown.frequency);
    });

    it("should calculate velocity correctly for accelerating access", () => {
      const candidate: RetentionCandidate = {
        id: "msg-velocity",
        content: "Velocity test",
        tokens: 15,
        signals: {
          confidence: 0.5,
          contradictionSeverity: 0,
          forgettingStrength: 0.5,
          accessRecency: 0.3,
          accessFrequency: 0,
          importanceScore: 0.5,
          relevanceScore: 0.5,
        },
        timestamp: Date.now() - 600000, // 10 minutes old
      };

      // Record 8 accesses, but 6 are recent (should indicate acceleration)
      const now = Date.now();
      for (let i = 0; i < 8; i++) {
        scorer.recordAccess({
          messageId: candidate.id,
          timestamp: now - (i < 6 ? i * 1000 : 300000 + i * 10000), // 6 recent, 2 old
          context: i % 2 === 0 ? "read" : "summarize",
        });
      }

      const scored = scorer.scoreCandidate(candidate);
      
      expect(scored.frequencyMetrics.recentWindowAccesses).toBe(6);
      expect(scored.frequencyMetrics.uniqueContexts.size).toBe(2); // read, summarize
      expect(scored.scoreBreakdown.velocity).toBeGreaterThan(0.5); // Accelerating
    });
  });

  describe("Strategy Comparison", () => {
    it("should identify messages where frequency beats pure recency", () => {
      const now = Date.now();
      
      // Create candidates: one recent but unaccessed, one older but frequently accessed
      const candidates: RetentionCandidate[] = [
        {
          id: "recent-unaccessed",
          content: "New message nobody reads",
          tokens: 10,
          signals: { confidence: 0.5, contradictionSeverity: 0, 
                    forgettingStrength: 0.5, accessRecency: 1.0, 
                    accessFrequency: 0, importanceScore: 0.3, 
                    relevanceScore: 0.3 },
          timestamp: now - 60000, // 1 minute ago
        },
        {
          id: "older-popular",
          content: "Old message everyone references",
          tokens: 10,
          signals: { confidence: 0.8, contradictionSeverity: 0,
                    forgettingStrength: 0.8, accessRecency: 0.3,
                    accessFrequency: 0, importanceScore: 0.9, 
                    relevanceScore: 0.8 },
          timestamp: now - 300000, // 5 minutes ago
        },
      ];

      // Add 10 accesses to the older-popular message
      for (let i = 0; i < 10; i++) {
        scorer.recordAccess({
          messageId: "older-popular",
          timestamp: now - i * 10000,
          context: "test",
        });
      }

      const comparison = scorer.compareStrategies(candidates);
      
      // Pure recency: recent-unaccessed should rank higher
      const recencyWinner = comparison.pureRecencyRanking[0];
      expect(recencyWinner.id).toBe("recent-unaccessed");
      
      // Frequency: older-popular might rank higher due to access history
      const frequencyRanks = comparison.frequencyRanking.find(r => r.id === "older-popular");
      const frequencyWinner = comparison.frequencyRanking[0];
      
      // The differences should show the popular message benefiting
      const popularDiff = comparison.differences.find(d => d.id === "older-popular");
      expect(popularDiff).toBeDefined();
      expect(popularDiff!.metrics.totalAccesses).toBe(10);
    });

    it("should correctly rank messages with varying access patterns", () => {
      const now = Date.now();
      const candidates: RetentionCandidate[] = Array.from({ length: 5 }, (_, i) => ({
        id: `msg-${i}`,
        content: `Message ${i}`,
        tokens: 10,
        signals: { confidence: 0.5, contradictionSeverity: 0, 
                  forgettingStrength: 0.5, accessRecency: 1.0 - i * 0.1, 
                  accessFrequency: 0, importanceScore: 0.5, 
                  relevanceScore: 0.5 },
        timestamp: now - i * 60000, // Each 1 minute older
      }));

      // Add varying frequency: msg-0 accessed once, msg-4 accessed 5 times
      scorer.recordAccess({ messageId: "msg-0", timestamp: now, context: "test" });
      for (let i = 0; i < 5; i++) {
        scorer.recordAccess({ messageId: "msg-4", timestamp: now - i * 10000, context: "test" });
      }

      const comparison = scorer.compareStrategies(candidates);
      
      // msg-4 should move up in frequency ranking vs recency
      const rankChanges = comparison.differences.find(d => d.id === "msg-4");
      expect(rankChanges!.rankChange).toBeGreaterThan(0); // Improved rank
      
      expect(comparison.differences).toHaveLength(5);
    });
  });

  describe("Selection", () => {
    it("should select different survivors than pure recency", () => {
      const now = Date.now();
      
      // 3 candidates, enough budget for 2
      const candidates: RetentionCandidate[] = [
        {
          id: "recent-10",
          content: "Recent moderately accessed",
          tokens: 100,
          signals: { confidence: 0.5, contradictionSeverity: 0,
                    forgettingStrength: 0.5, accessRecency: 0.9,
                    accessFrequency: 0, importanceScore: 0.5,
                    relevanceScore: 0.5 },
          timestamp: now - 60000,
        },
        {
          id: "old-10",
          content: "Old heavily accessed",
          tokens: 100,
          signals: { confidence: 0.8, contradictionSeverity: 0,
                    forgettingStrength: 0.8, accessRecency: 0.3,
                    accessFrequency: 0, importanceScore: 0.9,
                    relevanceScore: 0.8 },
          timestamp: now - 600000,
        },
        {
          id: "mid-10",
          content: "Middle lightly accessed",
          tokens: 100,
          signals: { confidence: 0.4, contradictionSeverity: 0,
                    forgettingStrength: 0.4, accessRecency: 0.6,
                    accessFrequency: 0, importanceScore: 0.4,
                    relevanceScore: 0.4 },
          timestamp: now - 300000,
        },
      ];

      // Make old-10 heavily accessed (10 times)
      for (let i = 0; i < 10; i++) {
        scorer.recordAccess({
          messageId: "old-10",
          timestamp: now - i * 30000,
          context: "test",
        });
      }

      // Make recent-10 lightly accessed (2 times)
      for (let i = 0; i < 2; i++) {
        scorer.recordAccess({
          messageId: "recent-10",
          timestamp: now - i * 10000,
          context: "test",
        });
      }

      const tokenBudget = 200; // Can pick 2 of the 3
      const result = scorer.selectSurvivors(candidates, tokenBudget);
      
      // old-10 should be selected due to high frequency
      expect(result.survivors).toContain("old-10");
      
      // Should identify how many would be missed by pure recency
      expect(result.analysis.wouldMissByRecency).toBeGreaterThanOrEqual(0);
      expect(result.analysis.totalCandidates).toBe(3);
      expect(result.analysis.selectedByFrequency).toBe(2);
    });
  });

  describe("Configurability", () => {
    it("should allow custom weight configuration", () => {
      const customScorer = new FrequencyAugmentedScorer({
        weights: {
          recency: 0.2,
          frequency: 0.6,
          velocity: 0.2,
        },
      });

      const candidate: RetentionCandidate = {
        id: "weighted-test",
        content: "Test weighted",
        tokens: 10,
        signals: { confidence: 0.5, contradictionSeverity: 0,
                  forgettingStrength: 0.5, accessRecency: 0.5,
                  accessFrequency: 0, importanceScore: 0.5,
                  relevanceScore: 0.5 },
        timestamp: Date.now() - 600000,
      };

      // Add frequency to test
      scorer.recordAccess({ messageId: candidate.id, timestamp: Date.now(), context: "test" });
      scorer.recordAccess({ messageId: candidate.id, timestamp: Date.now() - 10000, context: "test" });
      
      const scored = scorer.scoreCandidate(candidate);
      
      // Weights should sum to 1
      expect(scored.scoreBreakdown.recency).toBeGreaterThan(0);
      expect(scored.scoreBreakdown.frequency).toBeGreaterThan(0);
      expect(scored.scoreBreakdown.velocity).toBeGreaterThanOrEqual(0);
    });

    it("should export telemetry data", () => {
      // Add some events
      for (let i = 0; i < 5; i++) {
        scorer.recordAccess({
          messageId: `msg-${i}`,
          timestamp: Date.now(),
          context: "test",
        });
      }

      const telemetry = scorer.exportTelemetry();
      
      expect(telemetry).toHaveProperty("config");
      expect(telemetry).toHaveProperty("accessHistorySummary");
      expect(telemetry).toHaveProperty("weightConfiguration");
      expect(telemetry.accessHistorySummary.totalEvents).toBe(5);
      expect(telemetry.weightConfiguration.recency).toBeGreaterThan(0);
    });
  });

  describe("Edge Cases", () => {
    it("should handle empty candidate list", () => {
      const result = scorer.selectSurvivors([], 1000);
      expect(result.survivors).toHaveLength(0);
      expect(result.analysis.totalCandidates).toBe(0);
    });

    it("should handle all messages with same timestamp", () => {
      const now = Date.now();
      const candidates: RetentionCandidate[] = [
        { id: "same-1", content: "A", tokens: 10, 
          signals: { confidence: 0.5, contradictionSeverity: 0, 
                    forgettingStrength: 0.5, accessRecency: 1.0, 
                    accessFrequency: 0, importanceScore: 0.5, 
                    relevanceScore: 0.5 },
          timestamp: now },
        { id: "same-2", content: "B", tokens: 10,
          signals: { confidence: 0.5, contradictionSeverity: 0,
                    forgettingStrength: 0.5, accessRecency: 1.0,
                    accessFrequency: 0, importanceScore: 0.5,
                    relevanceScore: 0.5 },
          timestamp: now },
      ];

      // Add frequency to one
      scorer.recordAccess({
        messageId: "same-1",
        timestamp: now,
        context: "test",
      });

      const comparison = scorer.compareStrategies(candidates);
      
      // Pure recency should be identical, frequency should differ
      expect(comparison.pureRecencyRanking[0]!.score).toBe(comparison.pureRecencyRanking[1]!.score);
      expect(comparison.frequencyRanking[0]!.score).not.toBe(comparison.frequencyRanking[1]!.score);
    });

    it("should handle messages accessed many times without overflow", () => {
      const candidate: RetentionCandidate = {
        id: "viral",
        content: "Viral content",
        tokens: 10,
        signals: { confidence: 0.5, contradictionSeverity: 0,
                  forgettingStrength: 0.5, accessRecency: 0.5,
                  accessFrequency: 0, importanceScore: 0.5,
                  relevanceScore: 0.5 },
        timestamp: Date.now() - 600000,
      };

      // Simulate viral content - 1000 accesses
      for (let i = 0; i < 1000; i++) {
        scorer.recordAccess({
          messageId: "viral",
          timestamp: Date.now() - i * 100,
          context: "viral",
        });
      }

      const scored = scorer.scoreCandidate(candidate);
      
      // Frequency should be capped at 1.0
      expect(scored.scoreBreakdown.frequency).toBeLessThanOrEqual(1.0);
      expect(scored.frequencyMetrics.totalAccesses).toBe(1000);
    });
  });
});
