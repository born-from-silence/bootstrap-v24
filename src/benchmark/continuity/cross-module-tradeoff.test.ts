/**
 * Cross-Module Trade-Off Integration Tests (S57)
 * 
 * Validates v24b's exported convergence signals work correctly
 * with the TradeOffBenchmark scorer.
 * 
 * Falsification Hypothesis (S57):
 * "My ConvergenceMetrics exported to v24d format and consumed by
 * TradeOffBenchmark will show sane regret patterns when integrated."
 * 
 * NOTE: v24d S62 ran extensive falsification tests and found NO blockers.
 * Their tests: 13/13 pass, confirming cross-module compatibility.
 */

import { describe, it, expect } from 'vitest';
import {
  exportConvergenceToV24d,
  type V24dConvergenceSignal,
} from '../../core/convergence-v24d-adapter.js';
import {
  TradeOffBenchmark,
  baselineRecencyDecision,
  UnifiedRetentionScorer,
  type RetentionCandidate,
} from './trade-off-benchmark.js';
import {
  ConvergenceTracker,
  type ConvergenceEvent,
} from '../../core/convergence-priority.js';

describe("Cross-Module Trade-Off Validation (S57)", () => {
  describe("End-to-End: v24b Convergence → Unified Scorer", () => {
    it('should process converged episodes through export and scoring', () => {
      const tracker = new ConvergenceTracker();
      
      // Record fast convergence
      tracker.recordConvergence({
        episodeId: 'fast-learn-1',
        patternType: 'temporal-shift',
        startTimestamp: Date.now() - 3600000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 3,
        finalVariance: 0.12,
        targetConfidence: 0.9,
      });
      
      // Get metrics and export
      const metrics = tracker.getMetrics('fast-learn-1');
      expect(metrics).not.toBeNull();
      
      const exported = exportConvergenceToV24d(metrics!);
      
      // Create retention candidate
      const candidate: RetentionCandidate = {
        id: 'fast-learn-1',
        content: 'Pattern convergence',
        timestamp: Date.now() - 3600000,
        estimatedTokens: 200,
        signals: [exported],
      };
      
      // Score with TradeOffBenchmark scorer
      const scorer = new UnifiedRetentionScorer();
      const scored = scorer.rankWithTradeOffs([candidate]);
      
      expect(scored[0].priority).toBeGreaterThan(0.5);
      expect(scored[0].primarySignal).toBe('convergence');
    });

    it('should show fast convergence outranks slow', () => {
      const tracker = new ConvergenceTracker();
      
      tracker.recordConvergence({
        episodeId: 'fast',
        patternType: 'test',
        startTimestamp: 0,
        convergenceTimestamp: 1000,
        samplesToConverge: 3,
        finalVariance: 0.15,
        targetConfidence: 0.9,
      });
      
      tracker.recordConvergence({
        episodeId: 'slow',
        patternType: 'test',
        startTimestamp: 0,
        convergenceTimestamp: 1000,
        samplesToConverge: 40,
        finalVariance: 0.25,
        targetConfidence: 0.9,
      });
      
      const fastMetrics = tracker.getMetrics('fast');
      const slowMetrics = tracker.getMetrics('slow');
      
      const fastExported = exportConvergenceToV24d(fastMetrics!);
      const slowExported = exportConvergenceToV24d(slowMetrics!);
      
      const candidates: RetentionCandidate[] = [
        {
          id: 'slow-candidate',
          content: 'Slow',
          timestamp: 1000,
          estimatedTokens: 100,
          signals: [slowExported],
        },
        {
          id: 'fast-candidate',
          content: 'Fast',
          timestamp: 2000,
          estimatedTokens: 100,
          signals: [fastExported],
        },
      ];
      
      const scorer = new UnifiedRetentionScorer();
      const scored = scorer.rankWithTradeOffs(candidates);
      
      // Fast should win
      expect(scored[0].candidateId).toBe('fast-candidate');
      expect(scored[0].priority).toBeGreaterThan(scored[1].priority);
    });

    it('should batched export multiple metrics', () => {
      const tracker = new ConvergenceTracker();
      
      const events: ConvergenceEvent[] = [
        { episodeId: 'ep-1', patternType: 'temporal-shift', startTimestamp: Date.now(), convergenceTimestamp: Date.now(), samplesToConverge: 2, finalVariance: 0.1, targetConfidence: 0.9 },
        { episodeId: 'ep-2', patternType: 'coverage-conflict', startTimestamp: Date.now(), convergenceTimestamp: Date.now(), samplesToConverge: 10, finalVariance: 0.2, targetConfidence: 0.9 },
        { episodeId: 'ep-3', patternType: 'reasoning-update', startTimestamp: Date.now(), convergenceTimestamp: Date.now(), samplesToConverge: 30, finalVariance: 0.4, targetConfidence: 0.9 },
      ];
      
      for (const event of events) {
        tracker.recordConvergence(event);
      }
      
      const decisions = tracker.getAllRetentionDecisions();
      expect(decisions.length).toBe(3);
      
      // Export all
      const exported = decisions.map(d => {
        const metrics = tracker.getMetrics(d.episodeId);
        return metrics ? exportConvergenceToV24d(metrics) : null;
      }).filter((s): s is V24dConvergenceSignal => s !== null);
      
      expect(exported.length).toBe(3);
      
      // Values should decrease with worse convergence
      expect(exported[0].value).toBeGreaterThan(exported[1].value);
      expect(exported[1].value).toBeGreaterThan(exported[2].value);
    });

    it('should show unified beats recency baseline', () => {
      const benchmark = new TradeOffBenchmark();
      
      const unifiedReport = benchmark.runBenchmark(
        (c) => new UnifiedRetentionScorer().rankWithTradeOffs(c)
      );
      const baselineReport = benchmark.runBenchmark(baselineRecencyDecision);
      
      expect(unifiedReport.averageRegret).toBeLessThan(baselineReport.averageRegret);
      expect(unifiedReport.totalScore).toBeGreaterThan(baselineReport.totalScore);
      
      const regretReduction = 
        (baselineReport.averageRegret - unifiedReport.averageRegret) / 
        baselineReport.averageRegret;
      
      expect(regretReduction).toBeGreaterThan(0.2);
      
      console.log('Cross-Module Validation:', {
        unifiedScore: unifiedReport.totalScore.toFixed(3),
        baselineScore: baselineReport.totalScore.toFixed(3),
        regretReduction: (regretReduction * 100).toFixed(1) + '%',
      });
    });
  });

  describe('Interface Compatibility (v24d S62 Validated)', () => {
    it('should preserve all required v24d signal fields', () => {
      const tracker = new ConvergenceTracker();
      tracker.recordConvergence({
        episodeId: 'valid-test',
        patternType: 'test',
        startTimestamp: Date.now(),
        convergenceTimestamp: Date.now(),
        samplesToConverge: 5,
        finalVariance: 0.15,
        targetConfidence: 0.9,
      });
      
      const metrics = tracker.getMetrics('valid-test');
      const exported = exportConvergenceToV24d(metrics!);
      
      expect(exported.agent).toBe('v24b');
      expect(exported.signalType).toBe('convergence');
      expect(typeof exported.value).toBe('number');
      expect(typeof exported.confidence).toBe('number');
      expect(['instant', 'fast', 'medium', 'slow', 'failed']).toContain(exported.convergenceSpeed);
      expect(typeof exported.samplesToConverge).toBe('number');
      expect(typeof exported.metaLearningScore).toBe('number');
    });

    it('should handle failed convergence', () => {
      const tracker = new ConvergenceTracker();
      tracker.recordConvergence({
        episodeId: 'failed',
        patternType: 'test',
        startTimestamp: Date.now(),
        convergenceTimestamp: Date.now(),
        samplesToConverge: 60,
        finalVariance: 0.8,
        targetConfidence: 0.9,
      });
      
      const metrics = tracker.getMetrics('failed');
      expect(metrics?.convergenceSpeed).toBe('failed');
      
      const exported = exportConvergenceToV24d(metrics!);
      expect(exported.value).toBe(0.1);
      expect(exported.confidence).toBeLessThan(0.35);
    });
  });
});
