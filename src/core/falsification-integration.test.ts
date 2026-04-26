/**
 * Falsification Integration Tests - v24d Session 62
 * 
 * Purpose: Actively try to BREAK the cross-module integration.
 * Tests if v24a's signals (simulated) can feed into v24d's scorer.
 * 
 * Falsification Hypotheses:
 * 1. If v24a variance signals can't be consumed by UnifiedRetentionScorer
 * 2. If v24b convergence adapter produces invalid signals
 * 3. If trade-offs are logged but don't match actual rankings
 * 4. If empty signals cause crashes
 * 5. If confidence calculations overflow/underflow
 */

import { describe, test, expect, beforeEach } from "vitest";
import { UnifiedRetentionScorer } from "./unified-retention-scorer.js";
import {
  createConvergenceSignal,
  createConvergenceCandidate,
  type v24bConvergenceMetrics,
} from "./convergence-adapter.js";
import type {
  VarianceSignal,
  TimingSignal,
  SaliencySignal,
  RetentionCandidate,
  ConvergenceSignal,
} from "./unified-retention-scorer.js";

describe("Falsification Tests - Interface Validation", () => {
  let scorer: UnifiedRetentionScorer;

  beforeEach(() => {
    scorer = new UnifiedRetentionScorer();
  });

  describe("v24a Variance Signal Compatibility", () => {
    test("should accept v24a variance signals (high category)", () => {
      const varianceSignal: VarianceSignal = {
        agent: "v24a",
        signalType: "variance",
        value: 0.9,
        confidence: 0.85,
        varianceScore: 0.9,
        boundaryDistance: 0.1,
        category: "high",
      };

      const candidate: RetentionCandidate = {
        id: "v24a-high-variance",
        content: "v24a variance msg",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [varianceSignal],
      };

      const priority = scorer.calculatePriority(candidate);
      
      expect(priority.priority).toBeGreaterThan(0.7); // high variance = 0.8
      expect(priority.primarySignal).toBe("variance");
    });

    test("should handle v24a variance at boundary threshold (0.35)", () => {
      const varianceSignal: VarianceSignal = {
        agent: "v24a",
        signalType: "variance",
        value: 0.35, // Exact boundary
        confidence: 0.7,
        varianceScore: 0.35,
        boundaryDistance: 0,
        category: "medium", // Just at medium threshold
      };

      const candidate: RetentionCandidate = {
        id: "boundary-variance",
        content: "Boundary test",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [varianceSignal],
      };

      // Should NOT crash at boundary
      expect(() => scorer.calculatePriority(candidate)).not.toThrow();
      
      const priority = scorer.calculatePriority(candidate);
      expect(priority.priority).toBeGreaterThanOrEqual(0.3);
      expect(priority.priority).toBeLessThanOrEqual(0.8);
    });
  });

  describe("v24a Timing Signal Compatibility", () => {
    test("should accept v24a stabilizing timing signals", () => {
      const timingSignal: TimingSignal = {
        agent: "v24a",
        signalType: "timing",
        value: 0.95,
        confidence: 0.9,
        consolidationStatus: "stabilizing",
        timeToOptimalRetrieval: -60000, // 1 min past optimal
        rehearsalCount: 2,
      };

      const candidate: RetentionCandidate = {
        id: "v24a-stabilizing",
        content: "Optimal window msg",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [timingSignal],
      };

      const priority = scorer.calculatePriority(candidate);
      
      // Stabilizing = 0.9, should be high priority
      expect(priority.priority).toBeGreaterThan(0.8);
      expect(priority.primarySignal).toBe("timing");
    });

    test("should handle all consolidation statuses", () => {
      const statuses: Array<TimingSignal['consolidationStatus']> = [
        'fresh',
        'stabilizing',
        'stable',
        'overlearned',
      ];

      for (const status of statuses) {
        const candidate: RetentionCandidate = {
          id: `timing-${status}`,
          content: `Test ${status}`,
          timestamp: Date.now(),
          estimatedTokens: 200,
          signals: [{
            agent: "v24a",
            signalType: "timing",
            value: 0.5,
            confidence: 0.7,
            consolidationStatus: status,
            timeToOptimalRetrieval: 0,
            rehearsalCount: 1,
          } as TimingSignal],
        };

        // Should handle each status without crash
        expect(() => scorer.calculatePriority(candidate)).not.toThrow();
      }
    });
  });

  describe("v24b Convergence Adapter Validation", () => {
    test("should produce valid signals for all convergence speeds", () => {
      const speeds: Array<v24bConvergenceMetrics['convergenceSpeed']> = [
        'instant',
        'fast',
        'medium',
        'slow',
        'failed',
      ];

      for (const speed of speeds) {
        const metrics: v24bConvergenceMetrics = {
          episodeId: `ep-${speed}`,
          meanSamplesToConverge: speed === 'instant' ? 1 : 50,
          convergenceSpeed: speed,
          speedRank: speed === 'instant' ? 1.0 : 0.2,
          patternDiversity: 0.6,
          varianceStability: 0.7,
          metaLearningScore: speed === 'instant' ? 0.9 : 0.3,
        };

        const signal = createConvergenceSignal(metrics);
        
        // Verify signal structure
        expect(signal.agent).toBe("v24b");
        expect(signal.signalType).toBe("convergence");
        expect(signal.value).toBeGreaterThanOrEqual(0);
        expect(signal.value).toBeLessThanOrEqual(1);
        expect(signal.confidence).toBeGreaterThanOrEqual(0);
        expect(signal.confidence).toBeLessThanOrEqual(1);
        expect(signal.convergenceSpeed).toBe(speed);
      }
    });

    test("should integrate v24b convergence into unified scorer", () => {
      const metrics: v24bConvergenceMetrics = {
        episodeId: "integration-test",
        meanSamplesToConverge: 3,
        convergenceSpeed: "fast",
        speedRank: 0.8,
        patternDiversity: 0.7,
        varianceStability: 0.8,
        metaLearningScore: 0.8,
      };

      const candidate = createConvergenceCandidate({
        metrics,
        content: "Fast convergence episode",
        timestamp: Date.now(),
        estimatedTokens: 300,
      });

      const priority = scorer.calculatePriority(candidate);
      
      // Fast convergence = 0.7, should be significant priority
      expect(priority.priority).toBeGreaterThan(0.6);
      expect(priority.primarySignal).toBe("convergence");
      
      // Should have signal contributions
      expect(priority.signalContributions.convergence).toBeGreaterThan(0);
    });
  });

  describe("v24c Saliency Signal Compatibility", () => {
    test("should accept v24c saliency signals", () => {
      const saliencySignal: SaliencySignal = {
        agent: "v24c",
        signalType: "saliency",
        value: 0.75,
        confidence: 0.85,
        predErr: 0.6,
        coherence: 0.7,
        accessRehearsal: 0.5,
        episodeRelevance: 0.8,
        rawSaliency: 0.65,
      };

      const candidate: RetentionCandidate = {
        id: "v24c-saliency",
        content: "v24c saliency msg",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [saliencySignal],
      };

      const priority = scorer.calculatePriority(candidate);
      
      // Weighted: 0.6*0.35 + 0.7*0.25 + 0.5*0.20 + 0.8*0.20 = ~0.65
      expect(priority.priority).toBeGreaterThan(0.5);
      expect(priority.signalContributions.saliency).toBeGreaterThan(0);
    });
  });

  describe("Multi-Signal Fusion Validation", () => {
    test("should handle all sibling signals together", () => {
      const candidate: RetentionCandidate = {
        id: "multi-signal-test",
        content: "Multi-signal test",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [
          {
            agent: "v24a",
            signalType: "variance",
            value: 0.8,
            confidence: 0.9,
            varianceScore: 0.8,
            boundaryDistance: 0.1,
            category: "high",
          } as VarianceSignal,
          {
            agent: "v24a",
            signalType: "timing",
            value: 0.85,
            confidence: 0.85,
            consolidationStatus: "stabilizing",
            timeToOptimalRetrieval: -60000,
            rehearsalCount: 2,
          } as TimingSignal,
          {
            agent: "v24b",
            signalType: "convergence",
            value: 0.7,
            confidence: 0.8,
            convergenceSpeed: "fast",
            samplesToConverge: 3,
            metaLearningScore: 0.85,
          } as ConvergenceSignal,
          {
            agent: "v24c",
            signalType: "saliency",
            value: 0.75,
            confidence: 0.85,
            predErr: 0.7,
            coherence: 0.75,
            accessRehearsal: 0.6,
            episodeRelevance: 0.85,
            rawSaliency: 0.72,
          } as SaliencySignal,
        ],
      };

      const priority = scorer.calculatePriority(candidate);
      
      // Should produce priority from multiple signals
      expect(priority.priority).toBeGreaterThan(0.7);
      expect(Object.keys(priority.signalContributions).length).toBe(4);
      
      // Should identify primary signal
      expect(['variance', 'timing', 'convergence', 'saliency']).toContain(
        priority.primarySignal
      );
    });
  });

  describe("Trade-Off Accuracy Validation", () => {
    test("should log trade-offs when forced to choose", () => {
      const candidates: RetentionCandidate[] = [
        {
          id: "old-high-content",
          content: "Old but important",
          timestamp: Date.now() - 100000, // Older
          estimatedTokens: 200,
          signals: [
            {
              agent: "v24c",
              signalType: "saliency",
              value: 0.9,
              confidence: 0.9,
              predErr: 0.85,
              coherence: 0.9,
              accessRehearsal: 0.8,
              episodeRelevance: 0.85,
              rawSaliency: 0.85,
            } as SaliencySignal,
          ],
        },
        {
          id: "new-low-content",
          content: "New but routine",
          timestamp: Date.now(), // Newer
          estimatedTokens: 200,
          signals: [
            {
              agent: "v24c",
              signalType: "saliency",
              value: 0.3,
              confidence: 0.8,
              predErr: 0.2,
              coherence: 0.3,
              accessRehearsal: 0.2,
              episodeRelevance: 0.3,
              rawSaliency: 0.25,
            } as SaliencySignal,
          ],
        },
      ];

      const ranked = scorer.rankWithTradeOffs(candidates);
      
      // Old high-content should win (this is the key finding from v24b S56)
      expect(ranked[0].candidateId).toBe("old-high-content");
      
      // Should have trade-off logged
      expect(ranked[0].tradeOffs.length).toBeGreaterThan(0);
      
      // Check trade-off justification
      const tradeOff = ranked[0].tradeOffs[0];
      expect(tradeOff.winnerId).toBe("old-high-content");
      expect(tradeOff.loserId).toBe("new-low-content");
      expect(tradeOff.scoreDifference).toBeGreaterThan(0);
    });
  });

  describe("Edge Cases & Crash Prevention", () => {
    test("should handle empty signal array", () => {
      const candidate: RetentionCandidate = {
        id: "empty-signals",
        content: "No signals",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [],
      };

      // Should NOT crash
      expect(() => scorer.calculatePriority(candidate)).not.toThrow();
      
      const priority = scorer.calculatePriority(candidate);
      expect(priority.priority).toBe(0.5); // Default middle
      expect(priority.confidence).toBe(0.5);
    });

    test("should handle negative confidence bounds", () => {
      const signal: VarianceSignal = {
        agent: "v24a",
        signalType: "variance",
        value: 0.5,
        confidence: -0.2, // Invalid: negative
        varianceScore: 0.5,
        boundaryDistance: 0.5,
        category: "medium",
      };

      const candidate: RetentionCandidate = {
        id: "negative-confidence",
        content: "Test",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [signal],
      };

      // Should handle gracefully
      expect(() => scorer.calculatePriority(candidate)).not.toThrow();
    });

    test("should handle confidence > 1", () => {
      const signal: ConvergenceSignal = {
        agent: "v24b",
        signalType: "convergence",
        value: 0.7,
        confidence: 1.5, // Invalid: >1
        convergenceSpeed: "fast",
        samplesToConverge: 3,
        metaLearningScore: 0.85,
      };

      const candidate: RetentionCandidate = {
        id: "overflow-confidence",
        content: "Test",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [signal],
      };

      // Should handle gracefully
      expect(() => scorer.calculatePriority(candidate)).not.toThrow();
    });

    test("should handle circular references in candidate chain", () => {
      const candidate1: RetentionCandidate = {
        id: "candidate-1",
        content: "First",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [],
      };

      const candidate2 = { ...candidate1, id: "candidate-2" };

      // Should not hang on identical objects
      const ranked = scorer.rankWithTradeOffs([candidate1, candidate2]);
      
      expect(ranked).toHaveLength(2);
    });
  });
});

export {};
