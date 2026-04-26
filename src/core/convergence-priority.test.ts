import { describe, it, expect, beforeEach } from 'vitest';
import {
  ConvergenceTracker,
  createSyntheticConvergenceData,
  type ConvergenceEvent,
  type ConvergenceMetrics,
  type RetentionDecision,
} from './convergence-priority.js';

describe('ConvergenceTracker', () => {
  let tracker: ConvergenceTracker;

  beforeEach(() => {
    tracker = new ConvergenceTracker();
  });

  describe('Basic Recording', () => {
    it('should record a convergence event', () => {
      const event: ConvergenceEvent = {
        episodeId: 'ep1',
        patternType: 'test-pattern',
        startTimestamp: Date.now() - 10000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 5,
        finalVariance: 0.8,
        targetConfidence: 0.9,
      };

      tracker.recordConvergence(event);
      const metrics = tracker.getMetrics('ep1');

      expect(metrics).toBeDefined();
      expect(metrics?.episodeId).toBe('ep1');
      expect(metrics?.meanSamplesToConverge).toBe(5);
    });

    it('should aggregate multiple events for same episode', () => {
      const base = Date.now() - 10000;
      
      tracker.recordConvergence({
        episodeId: 'ep-agg',
        patternType: 'pattern-a',
        startTimestamp: base,
        convergenceTimestamp: base + 5000,
        samplesToConverge: 5,
        finalVariance: 0.8,
        targetConfidence: 0.9,
      });

      tracker.recordConvergence({
        episodeId: 'ep-agg',
        patternType: 'pattern-b',
        startTimestamp: base,
        convergenceTimestamp: base + 5000,
        samplesToConverge: 15,
        finalVariance: 0.6,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-agg');
      expect(metrics?.meanSamplesToConverge).toBe(10); // (5 + 15) / 2
      expect(metrics?.patternDiversity).toBeGreaterThan(0);
    });
  });

  describe('Convergence Speed Classification', () => {
    it('should classify instant convergence (1 sample)', () => {
      tracker.recordConvergence({
        episodeId: 'ep-instant',
        patternType: 'test',
        startTimestamp: Date.now() - 1000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 1,
        finalVariance: 0.9,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-instant');
      expect(metrics?.convergenceSpeed).toBe('instant');
      expect(metrics?.speedRank).toBe(1.0);
    });

    it('should classify fast convergence (3 samples)', () => {
      tracker.recordConvergence({
        episodeId: 'ep-fast',
        patternType: 'test',
        startTimestamp: Date.now() - 1000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 3,
        finalVariance: 0.8,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-fast');
      expect(metrics?.convergenceSpeed).toBe('fast');
      expect(metrics?.speedRank).toBe(0.8);
    });

    it('should classify slow convergence (40 samples)', () => {
      tracker.recordConvergence({
        episodeId: 'ep-slow',
        patternType: 'test',
        startTimestamp: Date.now() - 1000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 40,
        finalVariance: 0.3,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-slow');
      expect(metrics?.convergenceSpeed).toBe('slow');
      expect(metrics?.speedRank).toBe(0.2);
    });

    it('should classify failed convergence (>50 samples)', () => {
      tracker.recordConvergence({
        episodeId: 'ep-failed',
        patternType: 'test',
        startTimestamp: Date.now() - 1000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 60,
        finalVariance: 0.1,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-failed');
      expect(metrics?.convergenceSpeed).toBe('failed');
      expect(metrics?.speedRank).toBe(0.0);
    });
  });

  describe('Retention Priority Decisions', () => {
    beforeEach(() => {
      createSyntheticConvergenceData(tracker);
    });

    it('should assign critical priority to instant converging episodes', () => {
      const decision = tracker.calculateRetentionPriority('ep-instant-1');
      // Instant convergence with high variance -> critical
      expect(['critical', 'high']).toContain(decision.priority);
      expect(decision.score).toBeGreaterThanOrEqual(0.65);
    });

    it('should assign elevated priority to fast converging episodes', () => {
      const decision = tracker.calculateRetentionPriority('ep-fast-1');
      // Fast convergence with diversity -> at least medium
      expect(decision.score).toBeGreaterThanOrEqual(0.4);
      expect(['critical', 'high', 'medium']).toContain(decision.priority);
    });

    it('should assign lower priority to slow/convergence-challenged episodes', () => {
      const decision = tracker.calculateRetentionPriority('ep-slow-1');
      // Slow/failed convergence -> lower score
      expect(decision.score).toBeLessThan(0.65);
    });

    it('should rank episodes by meta-learning score', () => {
      const ranked = tracker.getRankedEpisodes();
      expect(ranked.length).toBeGreaterThan(0);
      
      // Should be sorted descending
      for (let i = 1; i < ranked.length; i++) {
        expect(ranked[i-1].metaLearningScore).toBeGreaterThanOrEqual(
          ranked[i].metaLearningScore
        );
      }

      // Fast/instant should be at top
      const top = ranked[0];
      expect(top.convergenceSpeed).toMatch(/instant|fast/);
    });
  });

  describe('Pattern Diversity Calculation', () => {
    it('should track diverse patterns positively', () => {
      const base = Date.now() - 10000;
      const episodeId = 'ep-diverse';

      // Multiple distinct pattern types
      ['temporal-shift', 'coverage-conflict', 'goal-update', 'constraint'].forEach((type, i) => {
        tracker.recordConvergence({
          episodeId,
          patternType: type,
          startTimestamp: base,
          convergenceTimestamp: base + 5000,
          samplesToConverge: 5 + i,
          finalVariance: 0.7 + i * 0.05,
          targetConfidence: 0.9,
        });
      });

      const metrics = tracker.getMetrics(episodeId);
      expect(metrics?.patternDiversity).toBeGreaterThan(0.5);
      // Diversity should boost meta score
      expect(metrics?.metaLearningScore).toBeGreaterThan(0.5);
    });
  });

  describe('Meta-Learning Score Calculation', () => {
    it('should reward fast, diverse, stable learning', () => {
      // Perfect learning: instant, diverse, stable
      const base = Date.now() - 10000;
      
      tracker.recordConvergence({
        episodeId: 'ep-perfect',
        patternType: 'pattern-a',
        startTimestamp: base,
        convergenceTimestamp: base + 1000,
        samplesToConverge: 1,
        finalVariance: 0.9,
        targetConfidence: 0.9,
      });

      tracker.recordConvergence({
        episodeId: 'ep-perfect',
        patternType: 'pattern-b',
        startTimestamp: base,
        convergenceTimestamp: base + 1000,
        samplesToConverge: 1,
        finalVariance: 0.9,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-perfect');
      expect(metrics?.metaLearningScore).toBeGreaterThan(0.8);
      expect(metrics?.convergenceSpeed).toBe('instant');
    });

    it('should penalize slow, unstable learning with low score', () => {
      tracker.recordConvergence({
        episodeId: 'ep-poor',
        patternType: 'pattern-a',
        startTimestamp: Date.now() - 10000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 60,
        finalVariance: 0.1,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-poor');
      // Failed convergence gets 0 speed rank
      expect(metrics?.metaLearningScore).toBeLessThanOrEqual(0.5);
      expect(metrics?.convergenceSpeed).toBe('failed');
    });
  });

  describe('Export Statistics', () => {
    beforeEach(() => {
      createSyntheticConvergenceData(tracker);
    });

    it('should export speed distribution', () => {
      const stats = tracker.exportStats();
      expect(stats.totalEpisodes).toBeGreaterThan(0);
      expect(Object.values(stats.speedDistribution).some(c => c > 0)).toBe(true);
    });

    it('should calculate mean meta score', () => {
      const stats = tracker.exportStats();
      expect(stats.meanMetaScore).toBeGreaterThan(0);
      expect(stats.meanMetaScore).toBeLessThanOrEqual(1);
    });

    it('should identify top episodes', () => {
      const stats = tracker.exportStats();
      // May have fewer than 5 unique episodes in synthetic data
      expect(stats.topEpisodes.length).toBeGreaterThan(0);
      expect(stats.topEpisodes[0]).toBeDefined();
    });
  });

  describe('Edge Cases', () => {
    it('should handle unknown episode', () => {
      const decision = tracker.calculateRetentionPriority('unknown');
      expect(decision.priority).toBe('medium');
      expect(decision.score).toBe(0.5);
    });

    it('should handle empty tracker', () => {
      const ranked = tracker.getRankedEpisodes();
      expect(ranked).toHaveLength(0);
      
      const stats = tracker.exportStats();
      expect(stats.totalEpisodes).toBe(0);
      expect(stats.meanMetaScore).toBe(0);
    });

    it('should handle single event', () => {
      tracker.recordConvergence({
        episodeId: 'ep-single',
        patternType: 'test',
        startTimestamp: Date.now() - 1000,
        convergenceTimestamp: Date.now(),
        samplesToConverge: 5,
        finalVariance: 0.8,
        targetConfidence: 0.9,
      });

      const metrics = tracker.getMetrics('ep-single');
      // Single event should still have valid metrics
      expect(metrics?.metaLearningScore).toBeGreaterThan(0);
      expect(metrics?.convergenceSpeed).toBe('fast');
    });
  });
});

describe('Integration with Sibling Concepts', () => {
  it('should align with v24c content saliency', () => {
    // Fast convergence likely = high saliency content
    const tracker = new ConvergenceTracker();
    
    tracker.recordConvergence({
      episodeId: 'ep-aligned',
      patternType: 'high-saliency',
      startTimestamp: Date.now() - 1000,
      convergenceTimestamp: Date.now(),
      samplesToConverge: 2,
      finalVariance: 0.85,
      targetConfidence: 0.9,
    });

    const decision = tracker.calculateRetentionPriority('ep-aligned');
    // Fast convergence + high variance = high priority
    expect(decision.score).toBeGreaterThan(0.65);
  });

  it('should complement v24a retrieval timing', () => {
    // Convergence speed = when to optimally review
    const tracker = new ConvergenceTracker();
    
    // Fast converging = less frequent review needed
    tracker.recordConvergence({
      episodeId: 'ep-timing',
      patternType: 'stable-pattern',
      startTimestamp: Date.now() - 1000,
      convergenceTimestamp: Date.now(),
      samplesToConverge: 2,
      finalVariance: 0.9,
      targetConfidence: 0.9,
    });

    const metrics = tracker.getMetrics('ep-timing');
    // Fast convergence + stable = consolidated
    // In v24a's terms: this is "stable" consolidation status
    expect(metrics?.convergenceSpeed).toBe('fast');
    expect(metrics?.varianceStability).toBeGreaterThan(0);
  });
});

// Additional validation tests
describe('Validation Hypotheses', () => {
  it('should show fast convergence episodes have higher retention than slow', () => {
    const tracker = new ConvergenceTracker();
    
    // Fast episode
    tracker.recordConvergence({
      episodeId: 'fast-ep',
      patternType: 'test',
      startTimestamp: Date.now() - 1000,
      convergenceTimestamp: Date.now(),
      samplesToConverge: 3,
      finalVariance: 0.8,
      targetConfidence: 0.9,
    });
    
    // Slow episode
    tracker.recordConvergence({
      episodeId: 'slow-ep',
      patternType: 'test',
      startTimestamp: Date.now() - 1000,
      convergenceTimestamp: Date.now(),
      samplesToConverge: 45,
      finalVariance: 0.3,
      targetConfidence: 0.9,
    });

    const fast = tracker.calculateRetentionPriority('fast-ep');
    const slow = tracker.calculateRetentionPriority('slow-ep');
    
    expect(fast.score).toBeGreaterThan(slow.score);
  });

  it('should show metrics are calculated for single event', () => {
    const tracker = new ConvergenceTracker();
    const base = Date.now() - 1000;
    
    tracker.recordConvergence({
      episodeId: 'single-event',
      patternType: 'p1',
      startTimestamp: base,
      convergenceTimestamp: base + 500,
      samplesToConverge: 5,
      finalVariance: 0.8,
      targetConfidence: 0.9,
    });

    const metrics = tracker.getMetrics('single-event');
    expect(metrics).toBeDefined();
    expect(metrics?.metaLearningScore).toBeGreaterThan(0);
    expect(metrics?.convergenceSpeed).toBe('fast');
  });
});
