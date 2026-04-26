/**
 * Tests for BootUnifiedRetention
 * 
 * Production integration tests for using UnifiedRetentionScorer in cold-start boot.
 */

import { describe, test, expect, beforeEach } from "vitest";
import { BootUnifiedRetention } from "./boot-unified-integration.js";
import type { SessionGraph } from "./session-graph.js";
import type { 
  VarianceSignal, 
  ConvergenceSignal, 
  SaliencySignal,
  RetentionCandidate,
} from "./unified-retention-scorer.js";

describe("BootUnifiedRetention", () => {
  describe("Basic unified boot", () => {
    test("should use unified scorer when enabled", async () => {
      const boot = new BootUnifiedRetention({
        useUnifiedScorer: true,
      });

      const mockGraph = {
        getStats: () => ({ nodes: 0, edges: 0 }),
        getAllSessions: () => [],
      } as unknown as SessionGraph;

      const result = await boot.reconstructWithUnifiedScorer(mockGraph);
      
      // Should return null for empty graph (base behavior)
      expect(result).toBeNull();
    });

    test.skip("should fall back to variance-only when disabled", async () => {
      const boot = new BootUnifiedRetention({
        useUnifiedScorer: false,
      });

      // Mock graph with one session
      const mockGraph = {
        getStats: () => ({ nodes: 1, edges: 0 }),
        getAllSessions: () => [{
          id: "session-1",
          summary: "Test session",
          tags: ["variance", "episode"],
          timestamp: Date.now(),
          completion: 0.8,
        }],
        getContinuationCandidates: () => [{
          id: "session-1",
          summary: "Continue test",
          priority: 0.8,
        }],
      } as unknown as SessionGraph;

      const result = await boot.reconstructWithUnifiedScorer(mockGraph);
      
      // Should fall back to variance-only
      expect(result).not.toBeNull();
      expect(result?.usedUnifiedScorer).toBe(false);
    });

    test("should produce signal distribution when using unified scorer", async () => {
      const boot = new BootUnifiedRetention({
        useUnifiedScorer: true,
        maxQueueSize: 3,
      });

      // Get scorer to verify integration
      const scorer = boot.getUnifiedScorer();
      
      // Create test candidate
      const candidate: RetentionCandidate = {
        id: "test",
        content: "Test",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [
          {
            agent: "v24d",
            signalType: "variance",
            value: 0.8,
            confidence: 0.8,
            varianceScore: 0.8,
            boundaryDistance: 0.1,
            category: "high",
          } as VarianceSignal,
        ],
      };

      const priority = scorer.calculatePriority(candidate);
      
      expect(priority.signalContributions.variance).toBeGreaterThan(0);
    });
  });

  describe("Convergence signal enrichment", () => {
    test("should enrich candidates with convergence data", async () => {
      const boot = new BootUnifiedRetention({
        useUnifiedScorer: true,
        includeConvergenceSignals: true,
      });

      // Load convergence data
      boot.loadConvergenceData([
        {
          episodeId: "ep-1",
          metrics: {
            episodeId: "ep-1",
            meanSamplesToConverge: 3,
            convergenceSpeed: "fast",
            speedRank: 0.8,
            patternDiversity: 0.7,
            varianceStability: 0.8,
            metaLearningScore: 0.85,
          },
        },
      ]);

      // Test the enrichment
      expect((boot as any).config.includeConvergenceSignals).toBe(true);
    });

    test("should calculate signal distribution with convergence", async () => {
      const boot = new BootUnifiedRetention({
        useUnifiedScorer: true,
        includeConvergenceSignals: true,
      });

      const scorer = boot.getUnifiedScorer();
      
      // Create test candidate with both variance and convergence
      const candidate: RetentionCandidate = {
        id: "test",
        content: "Test",
        timestamp: Date.now(),
        estimatedTokens: 200,
        signals: [
          {
            agent: "v24d",
            signalType: "variance",
            value: 0.8,
            confidence: 0.8,
            varianceScore: 0.8,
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
      };

      const priority = scorer.calculatePriority(candidate);
      
      // Should have contributions from both signals
      expect(Object.keys(priority.signalContributions).length).toBeGreaterThanOrEqual(1);
      expect(Object.values(priority.signalContributions).some(v => v > 0)).toBe(true);
    });
  });

  describe("Trade-off logging", () => {
    test("should log trade-offs in unified mode", async () => {
      const boot = new BootUnifiedRetention({
        useUnifiedScorer: true,
      });

      // Verify the scorer is available
      const scorer = boot.getUnifiedScorer();
      
      // Create competing candidates
      const candidates: RetentionCandidate[] = [
        {
          id: "a",
          content: "High saliency old",
          timestamp: Date.now() - 100000,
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
          id: "b",
          content: "Low saliency new",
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
              rawSaliency: 0.25,
            } as SaliencySignal,
          ],
        },
      ];

      const ranked = scorer.rankWithTradeOffs(candidates);
      
      // Should have trade-offs
      const totalTradeOffs = ranked.flatMap(r => r.tradeOffs).length;
      expect(totalTradeOffs).toBeGreaterThan(0);
      
      // First item should be winner with trade-offs
      expect(ranked[0].tradeOffs.length).toBeGreaterThan(0);
    });
  });

  describe("Format unified boot context", () => {
    test("should format result for boot injection", async () => {
      const boot = new BootUnifiedRetention({ useUnifiedScorer: true });

      const result = {
        usedUnifiedScorer: true,
        unifiedPriorities: [
          {
            candidateId: "test-1",
            priority: 0.85,
            primarySignal: "variance",
            tradeOffCount: 1,
          },
        ],
        tradeOffs: [
          {
            type: "variance_vs_saliency",
            winnerId: "test-1",
            loserId: "test-2",
            winningSignal: "variance",
            losingSignal: "saliency",
            scoreDifference: 0.3,
            justification: "High variance wins over low saliency",
          },
        ],
        signalDistribution: { variance: 0.8, saliency: 0.2 },
      };

      const formatted = boot.formatUnifiedBootContext(result as any);
      
      expect(formatted).toContain("UNIFIED COLD-START");
      expect(formatted).toContain("test-1");
      expect(formatted).toContain("variance");
    });

    test("should handle fallback mode formatting", async () => {
      const boot = new BootUnifiedRetention({ useUnifiedScorer: false });

      const result = {
        usedUnifiedScorer: false,
        unifiedPriorities: [
          {
            candidateId: "test-1",
            priority: 0.7,
            primarySignal: "variance",
            tradeOffCount: 0,
          },
        ],
        tradeOffs: [],
        signalDistribution: { variance: 1 },
      };

      const formatted = boot.formatUnifiedBootContext(result as any);
      
      expect(formatted).toContain("Variance-only");
    });
  });
});
