/**
 * Unified Scorer Benchmark Validation
 * 
 * Tests v24d's UnifiedRetentionScorer against benchmark scenarios
 * to validate performance claims.
 */

import { describe, test, expect, beforeEach } from "vitest";
import { UnifiedRetentionScorer } from "../../core/unified-retention-scorer.js";
import type { 
  RetentionCandidate, 
  VarianceSignal, 
  ConvergenceSignal, 
  SaliencySignal 
} from "../../core/unified-retention-scorer.js";

describe("UnifiedScorer Benchmark Validation S65", () => {
  let scorer: UnifiedRetentionScorer;

  beforeEach(() => {
    scorer = new UnifiedRetentionScorer();
  });

  describe("Trade-off scenarios", () => {
    test("should prefer high-saliency old over low-saliency new", () => {
      const candidates: RetentionCandidate[] = [
        {
          id: "old-high-saliency",
          content: "High value insight",
          timestamp: Date.now() - 86400000,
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
              episodeRelevance: 0.9,
              rawSaliency: 0.88,
            } as SaliencySignal,
          ],
        },
        {
          id: "new-low-saliency",
          content: "Routine status",
          timestamp: Date.now(),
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
              rawSaliency: 0.26,
            } as SaliencySignal,
          ],
        },
      ];

      const result = scorer.decideRetention(candidates, 200, 200);
      
      expect(result.keep[0].candidateId).toBe("old-high-saliency");
      expect(result.tradeOffs.length).toBeGreaterThan(0);
    });

    test("should balance multiple signals", () => {
      const candidates: RetentionCandidate[] = [
        {
          id: "multi-signal",
          content: "Multi-signal test",
          timestamp: Date.now(),
          estimatedTokens: 200,
          signals: [
            {
              agent: "v24a",
              signalType: "variance",
              value: 0.9,
              confidence: 0.9,
              varianceScore: 0.9,
              boundaryDistance: 0.1,
              category: "high",
            } as VarianceSignal,
            {
              agent: "v24b",
              signalType: "convergence",
              value: 0.7,
              confidence: 0.85,
              convergenceSpeed: "fast",
              samplesToConverge: 3,
              metaLearningScore: 0.85,
            } as ConvergenceSignal,
          ],
        },
      ];

      const priority = scorer.calculatePriority(candidates[0]);
      expect(Object.keys(priority.signalContributions).length).toBeGreaterThanOrEqual(1);
      expect(priority.priority).toBeGreaterThan(0.5);
    });
  });

  describe("Performance", () => {
    test("should score 100 candidates in under 50ms", () => {
      const candidates: RetentionCandidate[] = Array.from({ length: 100 }).map(
        (_, i) => ({
          id: `test-${i}`,
          content: `Test ${i}`,
          timestamp: Date.now() - i * 1000,
          estimatedTokens: 200,
          signals: [
            {
              agent: "v24c",
              signalType: "saliency",
              value: Math.random(),
              confidence: 0.8,
              predErr: Math.random(),
              coherence: Math.random(),
              accessRehearsal: Math.random(),
              episodeRelevance: Math.random(),
              rawSaliency: Math.random(),
            } as SaliencySignal,
          ],
        })
      );

      const start = performance.now();
      const result = scorer.rankWithTradeOffs(candidates);
      const elapsed = performance.now() - start;
      
      expect(elapsed).toBeLessThan(50);
      expect(result.length).toBe(100);
    });
  });
});
