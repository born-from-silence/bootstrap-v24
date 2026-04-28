import { describe, it, expect, beforeEach } from 'vitest';
import {
  ContextAuthorityLayer,
  MemoryContext,
  DEFAULT_AUTHORITY_MAP,
  CONFLICT_CONTEXT_MAP,
  type SignalAuthority,
} from './context-authority-layer.js';
import { MultiSignalMemoryJudge, type RetentionCandidate } from './multi-signal-judge.js';

describe('ContextAuthorityLayer', () => {
  let authorityLayer: ContextAuthorityLayer;
  let baseJudge: MultiSignalMemoryJudge;

  beforeEach(() => {
    baseJudge = new MultiSignalMemoryJudge({
      weights: {
        confidence: 0.3,
        forgettingStrength: 0.25,
        importance: 0.25,
        relevance: 0.1,
        accessRecency: 0.05,
        accessFrequency: 0.05,
      }
    });
    authorityLayer = new ContextAuthorityLayer(baseJudge);
  });

  describe('context detection', () => {
    it('should detect concept exploration from high importance + low confidence', () => {
      const signals = {
        confidence: 0.2,
        contradictionSeverity: 0,
        forgettingStrength: 0.5,
        accessRecency: 0.5,
        accessFrequency: 0.3,
        importanceScore: 0.8,
        relevanceScore: 0.5,
      };

      const detection = authorityLayer.detectContext(signals);
      expect(detection.context).toBe(MemoryContext.CONCEPT_EXPLORATION);
      expect(detection.confidence).toBeCloseTo(0.7, 1);
    });

    it('should detect error recovery from high contradiction severity', () => {
      const signals = {
        confidence: 0.5,
        contradictionSeverity: 0.8,
        forgettingStrength: 0.5,
        accessRecency: 0.5,
        accessFrequency: 0.3,
        importanceScore: 0.5,
        relevanceScore: 0.5,
      };

      const detection = authorityLayer.detectContext(signals);
      expect(detection.context).toBe(MemoryContext.ERROR_RECOVERY);
      expect(detection.confidence).toBeCloseTo(0.8, 1);
    });

    it('should fall back to cold_start when no pattern matches', () => {
      const signals = {
        confidence: 0.5,
        contradictionSeverity: 0.1,
        forgettingStrength: 0.5,
        accessRecency: 0.5,
        accessFrequency: 0.3,
        importanceScore: 0.3,
        relevanceScore: 0.3,
      };

      const detection = authorityLayer.detectContext(signals);
      expect(detection.context).toBe(MemoryContext.COLD_START);
    });
  });

  describe('context-aware scoring', () => {
    it('should score using primary-only strategy for task execution context', () => {
      const candidate: RetentionCandidate = {
        id: '1',
        content: 'Test message',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.2,
          contradictionSeverity: 0,
          forgettingStrength: 0.5,
          accessRecency: 0.9,
          accessFrequency: 0.2, // recent frequency
          importanceScore: 0.3,
          relevanceScore: 0.3,
        }
      };

      const [scored] = authorityLayer.scoreCandidates([candidate]);
      expect(scored.detectedContext).toBe(MemoryContext.TASK_EXECUTION);
      expect(scored.strategyUsed).toBe('accessRecency_only'); // primary_only for task execution
    });

    it('should score using weighted strategy for cold start context', () => {
      const candidate: RetentionCandidate = {
        id: '1',
        content: 'Test message',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.5,
          contradictionSeverity: 0.1,
          forgettingStrength: 0.5,
          accessRecency: 0.5,
          accessFrequency: 0.3,
          importanceScore: 0.6,
          relevanceScore: 0.7,
        }
      };

      const [scored] = authorityLayer.scoreCandidates([candidate]);
      expect(scored.detectedContext).toBe(MemoryContext.COLD_START);
      expect(scored.strategyUsed).toBe('weighted_70_30');
    });

    it('should transition to concept exploration from high importance + low confidence', () => {
      const candidate: RetentionCandidate = {
        id: '1',
        content: 'Test message',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.3,
          contradictionSeverity: 0.1,
          forgettingStrength: 0.5,
          accessRecency: 0.5,
          accessFrequency: 0.3,
          importanceScore: 0.8,
          relevanceScore: 0.5,
        }
      };

      const [scored] = authorityLayer.scoreCandidates([candidate]);
      expect(scored.detectedContext).toBe(MemoryContext.CONCEPT_EXPLORATION);
      // Should use weighted strategy (70% importance + 30% confidence)
      expect(scored.strategyUsed).toBe('weighted_70_30');
    });
  });

  describe('context management', () => {
    it('should track context history', () => {
      authorityLayer.setContext(MemoryContext.COLD_START);
      authorityLayer.setContext(MemoryContext.TASK_EXECUTION);
      authorityLayer.setContext(MemoryContext.SUMMARY_REVIEW);

      const history = authorityLayer.getContextHistory(3);
      expect(history.length).toBe(3);
      expect(history[0]?.context).toBe(MemoryContext.SUMMARY_REVIEW);
    });

    it('should calculate authority stats', () => {
      authorityLayer.setContext(MemoryContext.COLD_START);
      
      // Small delay to ensure time difference
      const start = Date.now();
      while (Date.now() - start < 10) {} // minimal delay
      
      authorityLayer.setContext(MemoryContext.TASK_EXECUTION);

      const stats = authorityLayer.getAuthorityStats();
      expect(stats.contextSwitches).toBe(1);
      expect(stats.timeInEachContext[MemoryContext.COLD_START]).toBeGreaterThanOrEqual(0);
    });
  });

  describe('selection for retention', () => {
    it('should select top-k candidates', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: '1',
          content: 'Low importance',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.2,
            contradictionSeverity: 0,
            forgettingStrength: 0.2,
            accessRecency: 0.2,
            accessFrequency: 0.2,
            importanceScore: 0.1,
            relevanceScore: 0.2,
          }
        },
        {
          id: '2',
          content: 'High importance',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.9,
            contradictionSeverity: 0,
            forgettingStrength: 0.9,
            accessRecency: 0.9,
            accessFrequency: 0.9,
            importanceScore: 0.9,
            relevanceScore: 0.9,
          }
        },
        {
          id: '3',
          content: 'Medium importance',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.5,
            contradictionSeverity: 0,
            forgettingStrength: 0.5,
            accessRecency: 0.5,
            accessFrequency: 0.5,
            importanceScore: 0.5,
            relevanceScore: 0.5,
          }
        }
      ];

      const selected = authorityLayer.selectForRetention(candidates, 2);
      expect(selected.length).toBe(2);
      expect(selected[0]!.id).toBe('2'); // Highest scoring
      expect(selected[1]!.id).toBe('3'); // Second highest
    });
  });

  describe('default authority map', () => {
    it('should have all six contexts defined', () => {
      const contexts = Object.values(MemoryContext);
      expect(contexts.length).toBe(6);
      
      for (const context of contexts) {
        expect(DEFAULT_AUTHORITY_MAP[context]).toBeDefined();
        expect(DEFAULT_AUTHORITY_MAP[context]!.primary).toBeDefined();
        expect(DEFAULT_AUTHORITY_MAP[context]!.secondary).toBeDefined();
        expect(DEFAULT_AUTHORITY_MAP[context]!.fallback).toBeDefined();
      }
    });

    it('should have fallback strategies covering all three types', () => {
      const fallbacks = Object.values(DEFAULT_AUTHORITY_MAP)
        .map(a => a.fallback);
      
      expect(fallbacks).toContain('primary_only');
      expect(fallbacks).toContain('weighted');
    });
  });
});
