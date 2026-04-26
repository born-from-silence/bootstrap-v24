/**
 * Tests for Convergence Signal Adapter
 * 
 * Validates conversion from v24b ConvergenceMetrics to v24d RetentionSignal format.
 */

import { describe, test, expect } from "vitest";
import {
  createConvergenceSignal,
  createConvergenceCandidate,
  batchConvertConvergenceResults,
  exportToUnifiedScorer,
  type v24bConvergenceMetrics,
  type v24bConvergenceResult,
} from "./convergence-adapter.js";

describe("Convergence Adapter", () => {
  describe("createConvergenceSignal", () => {
    test("should convert instant convergence to high value", () => {
      const metrics: v24bConvergenceMetrics = {
        episodeId: "ep-1",
        meanSamplesToConverge: 1,
        convergenceSpeed: "instant",
        speedRank: 1.0,
        patternDiversity: 0.8,
        varianceStability: 0.9,
        metaLearningScore: 0.95,
      };

      const signal = createConvergenceSignal(metrics);
      
      expect(signal.signalType).toBe("convergence");
      expect(signal.value).toBe(0.9); // instant = 0.9
      expect(signal.convergenceSpeed).toBe("instant");
      expect(signal.metaLearningScore).toBe(0.95);
    });

    test("should convert failed convergence to low value", () => {
      const metrics: v24bConvergenceMetrics = {
        episodeId: "ep-2",
        meanSamplesToConverge: 100,
        convergenceSpeed: "failed",
        speedRank: 0.0,
        patternDiversity: 0.1,
        varianceStability: 0.1,
        metaLearningScore: 0.1,
      };

      const signal = createConvergenceSignal(metrics);
      
      expect(signal.value).toBe(0.1); // failed = 0.1
      expect(signal.convergenceSpeed).toBe("failed");
    });

    test("should boost confidence for fast convergence", () => {
      const metrics: v24bConvergenceMetrics = {
        episodeId: "ep-3",
        meanSamplesToConverge: 3,
        convergenceSpeed: "fast",
        speedRank: 0.8,
        patternDiversity: 0.7,
        varianceStability: 0.8,
        metaLearningScore: 0.75,
      };

      const signal = createConvergenceSignal(metrics);
      
      // Base = 0.75, +0.1 bonus for fast = 0.85
      expect(signal.confidence).toBeGreaterThan(0.8);
    });

    test("should penalize confidence for failed convergence", () => {
      const metrics: v24bConvergenceMetrics = {
        episodeId: "ep-4",
        meanSamplesToConverge: 50,
        convergenceSpeed: "failed",
        speedRank: 0.0,
        patternDiversity: 0.2,
        varianceStability: 0.1,
        metaLearningScore: 0.3, // Low but not zero
      };

      const signal = createConvergenceSignal(metrics);
      
      // Base = 0.3, -0.2 penalty for failed = 0.1 (min)
      expect(signal.confidence).toBeLessThanOrEqual(0.2);
    });
  });

  describe("createConvergenceCandidate", () => {
    test("should create complete retention candidate", () => {
      const result: v24bConvergenceResult = {
        metrics: {
          episodeId: "ep-5",
          meanSamplesToConverge: 5,
          convergenceSpeed: "fast",
          speedRank: 0.8,
          patternDiversity: 0.7,
          varianceStability: 0.8,
          metaLearningScore: 0.8,
        },
        content: "Important episode about memory systems",
        timestamp: 1234567890,
        estimatedTokens: 300,
      };

      const candidate = createConvergenceCandidate(result);
      
      expect(candidate.id).toBe("ep-5");
      expect(candidate.content).toBe("Important episode about memory systems");
      expect(candidate.timestamp).toBe(1234567890);
      expect(candidate.estimatedTokens).toBe(300);
      expect(candidate.signals).toHaveLength(1);
      expect(candidate.signals[0].signalType).toBe("convergence");
    });

    test("should handle missing optional fields", () => {
      const result: v24bConvergenceResult = {
        metrics: {
          episodeId: "ep-6",
          meanSamplesToConverge: 12,
          convergenceSpeed: "medium",
          speedRank: 0.5,
          patternDiversity: 0.5,
          varianceStability: 0.5,
          metaLearningScore: 0.5,
        },
        // Missing: content, timestamp, estimatedTokens
      };

      const candidate = createConvergenceCandidate(result);
      
      expect(candidate.content).toContain("ep-6"); // Default from ID
      expect(candidate.timestamp).toBeGreaterThan(0); // Default to now
      expect(candidate.estimatedTokens).toBe(200); // Default
    });
  });

  describe("batchConvertConvergenceResults", () => {
    test("should convert multiple results", () => {
      const results: v24bConvergenceResult[] = [
        {
          metrics: {
            episodeId: "ep-a",
            meanSamplesToConverge: 1,
            convergenceSpeed: "instant",
            speedRank: 1.0,
            patternDiversity: 0.9,
            varianceStability: 0.95,
            metaLearningScore: 0.95,
          },
        },
        {
          metrics: {
            episodeId: "ep-b",
            meanSamplesToConverge: 45,
            convergenceSpeed: "slow",
            speedRank: 0.2,
            patternDiversity: 0.3,
            varianceStability: 0.2,
            metaLearningScore: 0.25,
          },
        },
      ];

      const candidates = batchConvertConvergenceResults(results);
      
      expect(candidates).toHaveLength(2);
      expect(candidates[0].id).toBe("ep-a");
      expect(candidates[1].id).toBe("ep-b");
      
      // ep-a should have higher value
      expect(candidates[0].signals[0].value).toBeGreaterThan(
        candidates[1].signals[0].value
      );
    });

    test("should handle empty array", () => {
      const candidates = batchConvertConvergenceResults([]);
      expect(candidates).toHaveLength(0);
    });
  });

  describe("exportToUnifiedScorer", () => {
    test("should export from tracker-like object", () => {
      const mockTracker = {
        getAllRetentionDecisions: () => [
          { episodeId: "ep-1", score: 0.9, priority: "critical" },
          { episodeId: "ep-2", score: 0.5, priority: "high" },
        ],
      };

      const signals = exportToUnifiedScorer(mockTracker as any);
      
      expect(signals).toHaveLength(2);
      expect(signals[0].value).toBe(0.9);
      expect(signals[0].signalType).toBe("convergence");
    });

    test("should map scores to convergence speeds", () => {
      const mockTracker = {
        getAllRetentionDecisions: () => [
          { episodeId: "high", score: 0.95, priority: "critical" },
          { episodeId: "med", score: 0.5, priority: "medium" },
          { episodeId: "low", score: 0.1, priority: "discard" },
        ],
      };

      const signals = exportToUnifiedScorer(mockTracker as any);
      
      expect(signals[0].convergenceSpeed).toBe("instant"); // score >= 0.85
      expect(signals[1].convergenceSpeed).toBe("medium"); // score ~0.5
      expect(signals[2].convergenceSpeed).toBe("failed"); // score < 0.25
    });
  });

  describe("Integration with UnifiedRetentionScorer", () => {
    test("should produce signal compatible with scorer", async () => {
      // This test validates the adapter produces signals
      // that can be consumed by UnifiedRetentionScorer
      
      const metrics: v24bConvergenceMetrics = {
        episodeId: "integration-test",
        meanSamplesToConverge: 3,
        convergenceSpeed: "fast",
        speedRank: 0.8,
        patternDiversity: 0.7,
        varianceStability: 0.8,
        metaLearningScore: 0.8,
      };

      const signal = createConvergenceSignal(metrics);
      
      // Verify signal has required fields for UnifiedRetentionScorer
      expect(signal.agent).toBe("v24b");
      expect(signal.signalType).toBe("convergence");
      expect(signal.value).toBeGreaterThan(0);
      expect(signal.value).toBeLessThanOrEqual(1);
      expect(signal.confidence).toBeGreaterThan(0);
      expect(signal.confidence).toBeLessThanOrEqual(1);
      
      // Convergence-specific fields
      expect(signal.convergenceSpeed).toBeDefined();
      expect(signal.samplesToConverge).toBeDefined();
      expect(signal.metaLearningScore).toBeDefined();
    });
  });
});

export {};
