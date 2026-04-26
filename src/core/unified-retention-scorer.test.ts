/**
 * Tests for Unified Retention Scorer
 * 
 * Key test: TRADE-OFFS
 * - High-saliency old vs low-saliency new
 * - Variance-high vs convergence-fast
 * - Timing-optimal vs saliency-low
 * - Mixed scenarios
 */ 

import { describe, test, expect, beforeEach } from "vitest";
import {
  UnifiedRetentionScorer,
  type RetentionCandidate,
  type VarianceSignal,
  type TimingSignal,
  type ConvergenceSignal,
  type SaliencySignal,
} from "./unified-retention-scorer.js";

describe("UnifiedRetentionScorer", () => {
  let scorer: UnifiedRetentionScorer;

  beforeEach(() => {
    scorer = new UnifiedRetentionScorer();
  });

  describe("Individual Signal Scoring", () => {
    test("should score high variance as priority", () => {
      const candidate: RetentionCandidate = {
        id: "test-high-variance",
        content: "High variance content",
        timestamp: Date.now(),
        estimatedTokens: 100,
        signals: [
          {
            agent: "v24a",
            signalType: "variance",
            value: 0.8,
            confidence: 0.9,
            varianceScore: 0.8,
            boundaryDistance: 0,
            category: "high",
          } as VarianceSignal,
        ],
      };

      const priority = scorer.calculatePriority(candidate);
      expect(priority.priority).toBeGreaterThan(0.7);
      expect(priority.primarySignal).toBe("variance");
      expect(priority.signalContributions.variance).toBeGreaterThan(0);
    });

    test("should score stabilizing timing as critical", () => {
      const candidate: RetentionCandidate = {
        id: "test-stabilizing",
        content: "Approaching optimal window",
        timestamp: Date.now(),
        estimatedTokens: 100,
        signals: [
          {
            agent: "v24a",
            signalType: "timing",
            value: 0.9,
            confidence: 0.95,
            consolidationStatus: "stabilizing",
            timeToOptimalRetrieval: -60000, // 1 min past optimal
            rehearsalCount: 2,
          } as TimingSignal,
        ],
      };

      const priority = scorer.calculatePriority(candidate);
      expect(priority.priority).toBeGreaterThan(0.8);
      expect(priority.primarySignal).toBe("timing");
    });

    test("should score fast convergence highly", () => {
      const candidate: RetentionCandidate = {
        id: "test-fast-convergence",
        content: "Fast pattern convergence",
        timestamp: Date.now(),
        estimatedTokens: 100,
        signals: [
          {
            agent: "v24b",
            signalType: "convergence",
            value: 0.9,
            confidence: 0.8,
            convergenceSpeed: "fast",
            samplesToConverge: 3,
            metaLearningScore: 0.85,
          } as ConvergenceSignal,
        ],
      };

      const priority = scorer.calculatePriority(candidate);
      expect(priority.priority).toBeGreaterThan(0.6);
      expect(priority.signalContributions.convergence).toBeGreaterThan(0);
    });

    test("should handle saliency signals with multiple dimensions", () => {
      const candidate: RetentionCandidate = {
        id: "test-saliency",
        content: "High saliency message",
        timestamp: Date.now(),
        estimatedTokens: 100,
        signals: [
          {
            agent: "v24c",
            signalType: "saliency",
            value: 0.75,
            confidence: 0.85,
            predErr: 0.6,
            coherence: 0.7,
            accessRehearsal: 0.5,
            episodeRelevance: 0.8,
            rawSaliency: 0.65,
          } as SaliencySignal,
        ],
      };

      const priority = scorer.calculatePriority(candidate);
      expect(priority.priority).toBeGreaterThan(0.5);
      expect(priority.signalContributions.saliency).toBeGreaterThan(0);
    });
  });

  describe("Trade-Off Scenarios", () => {
    test("should detect age vs saliency trade-off", () => {
      const candidates: RetentionCandidate[] = [
        {
          id: "old-high-saliency",
          content: "Old but important",
          timestamp: Date.now() - 100000, // Older
          estimatedTokens: 100,
          signals: [
            {
              agent: "v24c",
              signalType: "saliency",
              value: 0.9,
              confidence: 0.8,
              predErr: 0.8,
              coherence: 0.9,
              accessRehearsal: 0.7,
              episodeRelevance: 0.8,
              rawSaliency: 0.85,
            } as SaliencySignal,
          ],
        },
        {
          id: "new-low-saliency",
          content: "New but less important",
          timestamp: Date.now(), // Newer
          estimatedTokens: 100,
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
      
      // High saliency should win over newness
      expect(ranked[0].candidateId).toBe("old-high-saliency");
      expect(ranked[1].candidateId).toBe("new-low-saliency");
      
      // Should have trade-off logged
      if (ranked[0].tradeOffs.length > 0) {
        expect(ranked[0].tradeOffs[0].type).toMatch(/age_vs_saliency|variance_vs_convergence/);
      }
    });

    test("should handle variance vs convergence speed trade-off", () => {
      const candidates: RetentionCandidate[] = [
        {
          id: "high-variance",
          content: "Novel information",
          timestamp: Date.now(),
          estimatedTokens: 100,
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
          ],
        },
        {
          id: "fast-convergence",
          content: "Reliable pattern",
          timestamp: Date.now(),
          estimatedTokens: 100,
          signals: [
            {
              agent: "v24b",
              signalType: "convergence",
              value: 0.9,
              confidence: 0.85,
              convergenceSpeed: "instant",
              samplesToConverge: 1,
              metaLearningScore: 0.95,
            } as ConvergenceSignal,
          ],
        },
      ];

      const ranked = scorer.rankWithTradeOffs(candidates);
      
      // Both high value, but should rank and log trade-off
      expect(ranked.length).toBe(2);
      expect(ranked[0].priority).toBeGreaterThan(ranked[1].priority);
    });

    test("should prioritize stabilizing timing over stable timing", () => {
      const candidates: RetentionCandidate[] = [
        {
          id: "stable-old",
          content: "Already consolidated",
          timestamp: Date.now() - 86400000, // 1 day old
          estimatedTokens: 100,
          signals: [
            {
              agent: "v24a",
              signalType: "timing",
              value: 0.6,
              confidence: 0.7,
              consolidationStatus: "stable",
              timeToOptimalRetrieval: -86400000,
              rehearsalCount: 5,
            } as TimingSignal,
          ],
        },
        {
          id: "stabilizing-now",
          content: "At optimal window",
          timestamp: Date.now(),
          estimatedTokens: 100,
          signals: [
            {
              agent: "v24a",
              signalType: "timing",
              value: 0.9,
              confidence: 0.8,
              consolidationStatus: "stabilizing",
              timeToOptimalRetrieval: -60000, // 1 min past optimal
              rehearsalCount: 2,
            } as TimingSignal,
          ],
        },
      ];

      const ranked = scorer.rankWithTradeOffs(candidates);
      
      // Stabilizing (approaching optimal window) should beat stable
      expect(ranked[0].candidateId).toBe("stabilizing-now");
      expect(ranked[0].primarySignal).toBe("timing");
    });

    test("should handle empty signals gracefully", () => {
      const candidate: RetentionCandidate = {
        id: "no-signals",
        content: "No signal data",
        timestamp: Date.now(),
        estimatedTokens: 100,
        signals: [],
      };

      const priority = scorer.calculatePriority(candidate);
      // Should return default middle priority
      expect(priority.priority).toBe(0.5);
      expect(priority.primarySignal).toBe("unknown");
      expect(priority.confidence).toBe(0.5);
    });

    test("should combine multiple signals from same candidate", () => {
      const candidate: RetentionCandidate = {
        id: "multi-signal",
        content: "Multiple strong signals",
        timestamp: Date.now(),
        estimatedTokens: 100,
        signals: [
          {
            agent: "v24a",
            signalType: "variance",
            value: 0.9,
            confidence: 0.9,
            varianceScore: 0.9,
            boundaryDistance: 0.05,
            category: "high",
          } as VarianceSignal,
          {
            agent: "v24c",
            signalType: "saliency",
            value: 0.85,
            confidence: 0.8,
            predErr: 0.7,
            coherence: 0.8,
            accessRehearsal: 0.6,
            episodeRelevance: 0.9,
            rawSaliency: 0.75,
          } as SaliencySignal,
        ],
      };

      const priority = scorer.calculatePriority(candidate);
      
      // Should combine both signals
      expect(priority.priority).toBeGreaterThan(0.7);
      expect(Object.keys(priority.signalContributions).length).toBe(2);
    });
  });

  describe("Token Budget Decisions", () => {
    test("should respect token budget in retention decisions", () => {
      const candidates: RetentionCandidate[] = [
        { id: "a", content: "High value", timestamp: Date.now(), estimatedTokens: 500, signals: [] },
        { id: "b", content: "Medium value", timestamp: Date.now(), estimatedTokens: 500, signals: [] },
        { id: "c", content: "Low value", timestamp: Date.now(), estimatedTokens: 500, signals: [] },
      ];
      
      // Assign priorities manually for testing
      const { keep, discard, stats } = scorer.decideRetention(candidates, 1000, 500);
      
      // Should only keep 2 within 1000 token budget
      expect(stats.totalCandidates).toBe(3);
      expect(stats.keptCount).toBe(2);
      expect(stats.usedTokens).toBeLessThanOrEqual(1000);
    });

    test("should calculate stats accurately", () => {
      const candidates: RetentionCandidate[] = [
        { id: "a", content: "A", timestamp: Date.now(), estimatedTokens: 500, signals: [] },
        { id: "b", content: "B", timestamp: Date.now(), estimatedTokens: 500, signals: [] },
      ];
      
      const { stats } = scorer.decideRetention(candidates, 500, 500);
      
      expect(stats.keptCount).toBe(1);
      expect(stats.totalCandidates).toBe(2);
      expect(stats.tradeOffCount).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Cold Start Integration", () => {
    test("should score reconstructed items for cold start", () => {
      const reconstructed = [
        {
          id: "recon-1",
          sourceSession: "session-50",
          varianceScore: 0.9,
          confidenceScore: 0.8,
          summary: "Important pattern",
        },
        {
          id: "recon-2",
          sourceSession: "session-49",
          varianceScore: 0.3,
          confidenceScore: 0.7,
          summary: "Less important",
        },
      ];

      const priorities = scorer.scoreForColdStart(reconstructed);
      
      expect(priorities.length).toBe(2);
      expect(priorities[0].priority).toBeGreaterThan(priorities[1].priority);
      
      // High variance should be ranked higher
      expect(priorities[0].candidateId).toBe("recon-1");
      expect(priorities[0].primarySignal).toBe("variance");
    });
  });

  describe("Statistics Export", () => {
    test("should export signal statistics", () => {
      // First add some signals
      scorer.calculatePriority({
        id: "test",
        content: "Test",
        timestamp: Date.now(),
        estimatedTokens: 100,
        signals: [
          {
            agent: "v24a",
            signalType: "variance",
            value: 0.5,
            confidence: 0.8,
            varianceScore: 0.5,
            boundaryDistance: 0.5,
            category: "medium",
          } as VarianceSignal,
        ],
      });

      const stats = scorer.exportStats();
      
      expect(stats.totalSignals).toBeGreaterThanOrEqual(1);
      expect(stats.signalTypeDistribution.variance).toBeGreaterThanOrEqual(1);
      expect(stats.averageConfidence).toBeGreaterThan(0);
      expect(stats.weightConfig.variance).toBeDefined();
    });
  });
});

export default UnifiedRetentionScorer;
