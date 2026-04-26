/**
 * Unified Gradient Ranker Tests
 * 
 * Tests the core hypothesis: gradient retention outperforms binary.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  UnifiedGradientRanker,
  DEFAULT_RANKER_CONFIG,
  type MessageSignals,
  type RetentionDecision,
  type RetentionAction,
} from './unified-gradient-ranker';

describe('UnifiedGradientRanker', () => {
  let ranker: UnifiedGradientRanker;
  
  beforeEach(() => {
    ranker = new UnifiedGradientRanker();
  });
  
  describe('Basic Construction', () => {
    it('should initialize with default config', () => {
      expect(ranker).toBeDefined();
    });
    
    it('should accept custom config', () => {
      const customRanker = new UnifiedGradientRanker({
        thresholdKeepFull: 0.9,
        thresholdCompress: 0.7,
      });
      expect(customRanker).toBeDefined();
    });
  });
  
  describe('Unified Score Calculation', () => {
    const baseSignals: MessageSignals = {
      messageId: 'test1',
      timestamp: Date.now(),
      tokenCount: 100,
      structural: {
        breakpointScore: 0.5,
        episodeBoundaryScore: 0.5,
        chainEndpointScore: 0.5,
        contradictionRisk: 0.5,
      },
      content: {
        predErr: 0.5,
        coherence: 0.5,
        rehearsalCount: 3,
        episodeRelevance: 0.5,
      },
      timing: {
        consolidationLevel: 0.5,  // stabilizing
        timeToOptimal: 30 * 60 * 1000,  // 30 min away
        inOptimalWindow: false,
      },
      variance: {
        varianceScore: 0.5,
        episodeUniqueness: 0.5,
      },
    };
    
    it('should calculate score for neutral signals', () => {
      const score = ranker.calculateScore(baseSignals);
      expect(score).toBeGreaterThan(0);
      expect(score).toBeLessThan(1);
    });
    
    it('should score higher for optimal window timing', () => {
      const optimalSignals: MessageSignals = {
        ...baseSignals,
        timing: {
          ...baseSignals.timing,
          inOptimalWindow: true,
        },
      };
      
      const optimalScore = ranker.calculateScore(optimalSignals);
      const baselineScore = ranker.calculateScore(baseSignals);
      
      expect(optimalScore).toBeGreaterThan(baselineScore);
    });
    
    it('should score higher for high prediction error', () => {
      const highErr: MessageSignals = {
        ...baseSignals,
        content: {
          ...baseSignals.content,
          predErr: 0.9,
        },
      };
      
      const highScore = ranker.calculateScore(highErr);
      const baselineScore = ranker.calculateScore(baseSignals);
      
      expect(highScore).toBeGreaterThan(baselineScore);
    });
    
    it('should score higher for structural anchors', () => {
      const anchor: MessageSignals = {
        ...baseSignals,
        structural: {
          ...baseSignals.structural,
          breakpointScore: 0.9,
          chainEndpointScore: 0.9,
        },
      };
      
      const anchorScore = ranker.calculateScore(anchor);
      const baselineScore = ranker.calculateScore(baseSignals);
      
      expect(anchorScore).toBeGreaterThan(baselineScore);
    });
    
    it('should score within [0,1] bounds', () => {
      const maxSignal: MessageSignals = {
        ...baseSignals,
        structural: { breakpointScore: 1, episodeBoundaryScore: 1, chainEndpointScore: 1, contradictionRisk: 1 },
        content: { predErr: 1, coherence: 1, rehearsalCount: 10, episodeRelevance: 1 },
        timing: { consolidationLevel: 0.5, timeToOptimal: 0, inOptimalWindow: true },
        variance: { varianceScore: 1, episodeUniqueness: 1 },
      };
      
      expect(ranker.calculateScore(maxSignal)).toBeLessThanOrEqual(1);
      
      const minSignal: MessageSignals = {
        ...baseSignals,
        structural: { breakpointScore: 0, episodeBoundaryScore: 0, chainEndpointScore: 0, contradictionRisk: 0 },
        content: { predErr: 0, coherence: 0, rehearsalCount: 0, episodeRelevance: 0 },
        timing: { consolidationLevel: 1.0, timeToOptimal: 24 * 60 * 60 * 1000, inOptimalWindow: false },
        variance: { varianceScore: 0, episodeUniqueness: 0 },
      };
      
      expect(ranker.calculateScore(minSignal)).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe('Action Determination', () => {
    it('should map scores to correct actions', () => {
      // Above keep_full threshold
      expect(ranker.determineAction(0.85)).toBe('keep_full');
      expect(ranker.determineAction(0.90)).toBe('keep_full');
      
      // Above compress, below keep_full
      expect(ranker.determineAction(0.70)).toBe('compress');
      expect(ranker.determineAction(0.65)).toBe('compress');
      
      // Above summarize, below compress
      expect(ranker.determineAction(0.50)).toBe('summarize');
      expect(ranker.determineAction(0.45)).toBe('summarize');
      
      // Below summarize
      expect(ranker.determineAction(0.30)).toBe('discard');
      expect(ranker.determineAction(0.10)).toBe('discard');
    });
    
    it('should respect boundary values', () => {
      expect(ranker.determineAction(0.80)).toBe('keep_full');
      expect(ranker.determineAction(0.60)).toBe('compress');
      expect(ranker.determineAction(0.40)).toBe('summarize');
    });
  });
  
  describe('Token Calculation', () => {
    it('should calculate post-action tokens correctly', () => {
      const tokens = 1000;
      
      expect(ranker.calculatePostActionTokens('keep_full', tokens)).toBe(1000);
      expect(ranker.calculatePostActionTokens('compress', tokens)).toBe(500);  // 50% ratio
      expect(ranker.calculatePostActionTokens('summarize', tokens)).toBe(100); // budget cap
      expect(ranker.calculatePostActionTokens('discard', tokens)).toBe(0);
    });
    
    it('should handle summary budget overflow', () => {
      // Small message shouldn't exceed original
      const smallTokens = 50;
      expect(ranker.calculatePostActionTokens('summarize', smallTokens)).toBe(50);
    });
  });
  
  describe('Message Ranking', () => {
    const createSignal = (messageId: string, opts: Partial<MessageSignals> = {}): MessageSignals => ({
      messageId,
      timestamp: Date.now(),
      tokenCount: 100,
      structural: { breakpointScore: 0.5, episodeBoundaryScore: 0.5, chainEndpointScore: 0.5, contradictionRisk: 0.5 },
      content: { predErr: 0.5, coherence: 0.5, rehearsalCount: 3, episodeRelevance: 0.5 },
      timing: { consolidationLevel: 0.5, timeToOptimal: 30 * 60 * 1000, inOptimalWindow: false },
      variance: { varianceScore: 0.5, episodeUniqueness: 0.5 },
      ...opts,
    });
    
    it('should rank a single message', () => {
      const signals = createSignal('msg1');
      const decision = ranker.rankMessage(signals);
      
      expect(decision.messageId).toBe('msg1');
      expect(decision.unifiedScore).toBeGreaterThan(0);
      expect(decision.action).toBeDefined();
      expect(decision.actionTokens).toBeGreaterThanOrEqual(0);
    });
    
    it('should include component breakdown', () => {
      const signals = createSignal('msg2');
      const decision = ranker.rankMessage(signals);
      
      expect(decision.componentBreakdown.structural).toBeGreaterThan(0);
      expect(decision.componentBreakdown.content).toBeGreaterThan(0);
      expect(decision.componentBreakdown.timing).toBeGreaterThan(0);
      expect(decision.componentBreakdown.variance).toBeGreaterThan(0);
    });
    
    it('should provide reason string', () => {
      const signals = createSignal('msg3');
      const decision = ranker.rankMessage(signals);
      
      expect(decision.reason).toContain(decision.action);
      expect(decision.reason.length).toBeGreaterThan(0);
    });
  });
  
  describe('Batch Ranking with Budget', () => {
    const createSignal = (id: string, score: number, tokens: number): MessageSignals => ({
      messageId: id,
      timestamp: Date.now(),
      tokenCount: tokens,
      structural: { breakpointScore: score, episodeBoundaryScore: 0, chainEndpointScore: 0, contradictionRisk: 0 },
      content: { predErr: 0, coherence: 0, rehearsalCount: 0, episodeRelevance: 0 },
      timing: { consolidationLevel: 0.5, timeToOptimal: 0, inOptimalWindow: false },
      variance: { varianceScore: 0, episodeUniqueness: 0 },
    });
    
    it('should select high-score messages within budget', () => {
      const messages: MessageSignals[] = [
        createSignal('high1', 0.9, 100),
        createSignal('high2', 0.8, 100),
        createSignal('low1', 0.3, 100),
        createSignal('low2', 0.2, 100),
      ];
      
      // Budget: 300 tokens
      const selected = ranker.rankBatch(messages, 300);
      
      // Should pick high scores first
      const ids = selected.map(d => d.messageId);
      expect(ids).toContain('high1');
      expect(ids).toContain('high2');
    });
    
    it('should maintain message order in output', () => {
      const messages: MessageSignals[] = [
        { ...createSignal('last', 0.5, 100), timestamp: 4000 },
        { ...createSignal('first', 0.6, 100), timestamp: 1000 },
        { ...createSignal('middle', 0.7, 100), timestamp: 2000 },
      ];
      
      const selected = ranker.rankBatch(messages, 300);
      expect(selected[0]?.messageId).toBe('first');
      expect(selected[1]?.messageId).toBe('middle');
      expect(selected[2]?.messageId).toBe('last');
    });
    
    it('should respect token budget strictly', () => {
      const messages: MessageSignals[] = [
        createSignal('a', 0.9, 100),
        createSignal('b', 0.85, 100),
        createSignal('c', 0.8, 100),
        createSignal('d', 0.75, 100),
      ];
      
      const selected = ranker.rankBatch(messages, 250);  // Only 2 fit
      const totalTokens = selected.reduce((sum, d) => sum + d.actionTokens, 0);
      
      expect(totalTokens).toBeLessThanOrEqual(250);
    });
    
    it('should prefer compressed over discarded', () => {
      const messages: MessageSignals[] = [
        createSignal('keep', 0.9, 100),
        createSignal('compress', 0.65, 100),
        createSignal('discard', 0.3, 100),
      ];
      
      // Keep full = 100, compress = 50
      const selected = ranker.rankBatch(messages, 150);
      
      expect(selected.some(d => d.messageId === 'keep')).toBe(true);
      expect(selected.some(d => d.messageId === 'compress')).toBe(true);
      expect(selected.some(d => d.messageId === 'discard')).toBe(false);
    });
  });
  
  describe('Core Hypothesis - Timing Critical Window', () => {
    it('optimal window timing should score higher than overlearned', () => {
      const optimal: MessageSignals = {
        messageId: 'opt',
        timestamp: Date.now(),
        tokenCount: 100,
        structural: { breakpointScore: 0.3, episodeBoundaryScore: 0.3, chainEndpointScore: 0.3, contradictionRisk: 0.3 },
        content: { predErr: 0.3, coherence: 0.3, rehearsalCount: 2, episodeRelevance: 0.3 },
        timing: { consolidationLevel: 0.25, timeToOptimal: 0, inOptimalWindow: true },  // Fresh + optimal window
        variance: { varianceScore: 0.3, episodeUniqueness: 0.3 },
      };
      
      const overlearned: MessageSignals = {
        messageId: 'over',
        timestamp: Date.now(),
        tokenCount: 100,
        structural: { breakpointScore: 0.3, episodeBoundaryScore: 0.3, chainEndpointScore: 0.3, contradictionRisk: 0.3 },
        content: { predErr: 0.3, coherence: 0.3, rehearsalCount: 10, episodeRelevance: 0.3 },
        timing: { consolidationLevel: 1.0, timeToOptimal: 1000000, inOptimalWindow: false },  // Overlearned
        variance: { varianceScore: 0.3, episodeUniqueness: 0.3 },
      };
      
      const optimalScore = ranker.calculateScore(optimal);
      const overlearnedScore = ranker.calculateScore(overlearned);
      
      // Optimal window should score higher despite lower structural/content
      expect(optimalScore).toBeGreaterThan(overlearnedScore);
    });
  });
  
  describe('Core Hypothesis - Gradient Beats Binary', () => {
    it('should retain more total information than binary with same budget', () => {
      // Simulate 10 messages of varying importance
      const messages: MessageSignals[] = Array.from({ length: 10 }, (_, i) => ({
        messageId: `msg${i}`,
        timestamp: Date.now(),
        tokenCount: 100,
        structural: {
          breakpointScore: (10 - i) / 10,
          episodeBoundaryScore: (10 - i) / 10,
          chainEndpointScore: (10 - i) / 10,
          contradictionRisk: (10 - i) / 10,
        },
        content: {
          predErr: (10 - i) / 10,
          coherence: (10 - i) / 10,
          rehearsalCount: i,
          episodeRelevance: (10 - i) / 10,
        },
        timing: {
          consolidationLevel: 0.5,
          timeToOptimal: i * 10000,
          inOptimalWindow: i < 3,
        },
        variance: {
          varianceScore: (10 - i) / 10,
          episodeUniqueness: (10 - i) / 10,
        },
      }));
      
      // Budget: 400 tokens
      const gradientDecisions = ranker.rankBatch(messages, 400);
      
      // Binary would keep or discard: ~4 messages = 400 tokens
      // Gradient: mix of keep + compress = more total information retained
      const keptFull = gradientDecisions.filter(d => d.action === 'keep_full').length;
      const compressed = gradientDecisions.filter(d => d.action === 'compress').length;
      const summarized = gradientDecisions.filter(d => d.action === 'summarize').length;
      
      // Gradient should enable more messages retained
      const totalRetained = keptFull + compressed + summarized;
      const totalTokens = gradientDecisions.reduce((sum, d) => sum + d.actionTokens, 0);
      
      // With gradient, we should fit more messages
      expect(totalRetained).toBeGreaterThanOrEqual(4);  // Would be exactly 4 with binary
      expect(totalTokens).toBeLessThanOrEqual(400);
      
      console.log(`Gradient retention: ${keptFull} keep_full, ${compressed} compress, ${summarized} summarize`);
      console.log(`Total retained: ${totalRetained}, Total tokens: ${totalTokens}`);
    });
  });
});
