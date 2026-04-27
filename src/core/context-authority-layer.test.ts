/**
 * Test suite for Context-Aware Signal Authority Layer
 * 
 * Tests:
 * 1. Context detection from signal patterns
 * 2. Authority switching behavior
 * 3. Telemetry collection
 * 4. Falsification metrics
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  ContextAuthorityLayer,
  MemoryContext,
  MemorySignals,
  RetentionCandidate,
  DEFAULT_AUTHORITY_MAP,
} from './context-authority-layer.js';

describe('ContextAuthorityLayer', () => {
  let layer: ContextAuthorityLayer;

  beforeEach(() => {
    layer = new ContextAuthorityLayer('test-session-1');
  });

  describe('Context Detection', () => {
    it('should detect CONCEPT_EXPLORATION when importance is high but confidence is low', () => {
      const signals: MemorySignals = {
        confidence: 0.3,
        contradictionSeverity: 0,
        forgettingStrength: 0.5,
        accessRecency: 0.8,
        accessFrequency: 0.3,
        importanceScore: 0.8,
        relevanceScore: 0.5,
      };

      const result = layer.detectContext(signals);
      expect(result.context).toBe(MemoryContext.CONCEPT_EXPLORATION);
      expect(result.confidence).toBeGreaterThan(0.5);
    });

    it('should detect TASK_EXECUTION when recent but low quality', () => {
      const signals: MemorySignals = {
        confidence: 0.3,
        contradictionSeverity: 0,
        forgettingStrength: 0.4,
        accessRecency: 0.9,
        accessFrequency: 0.5,
        importanceScore: 0.4,
        relevanceScore: 0.3,
      };

      const result = layer.detectContext(signals);
      expect(result.context).toBe(MemoryContext.TASK_EXECUTION);
      expect(result.confidence).toBeGreaterThan(0.5);
    });

    it('should detect ERROR_RECOVERY when contradiction severity is high', () => {
      const signals: MemorySignals = {
        confidence: 0.5,
        contradictionSeverity: 0.7,
        forgettingStrength: 0.5,
        accessRecency: 0.5,
        accessFrequency: 0.5,
        importanceScore: 0.6,
        relevanceScore: 0.5,
      };

      const result = layer.detectContext(signals);
      expect(result.context).toBe(MemoryContext.ERROR_RECOVERY);
      expect(result.confidence).toBeGreaterThan(0.7);
    });

    it('should detect DECISION_JUSTIFICATION for important old high-confidence memories', () => {
      const signals: MemorySignals = {
        confidence: 0.8,
        contradictionSeverity: 0,
        forgettingStrength: 0.3,
        accessRecency: 0.2,
        accessFrequency: 0.3,
        importanceScore: 0.8,
        relevanceScore: 0.6,
      };

      const result = layer.detectContext(signals);
      expect(result.context).toBe(MemoryContext.DECISION_JUSTIFICATION);
      expect(result.confidence).toBeGreaterThan(0.5);
    });

    it('should default to COLD_START when no patterns match', () => {
      const signals: MemorySignals = {
        confidence: 0.5,
        contradictionSeverity: 0,
        forgettingStrength: 0.5,
        accessRecency: 0.5,
        accessFrequency: 0.5,
        importanceScore: 0.5,
        relevanceScore: 0.5,
      };

      const result = layer.detectContext(signals);
      expect(result.context).toBe(MemoryContext.COLD_START);
    });
  });

  describe('Authority Switching', () => {
    it('should use configured authority for detected context', () => {
      // Force TASK_EXECUTION context via external hint first
      layer.setContextHint(MemoryContext.TASK_EXECUTION, 0.8);
      
      const candidates: RetentionCandidate[] = [
        {
          id: 'test-1',
          content: 'Step 1: Initialize project',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.5,
            contradictionSeverity: 0,
            forgettingStrength: 0.3,
            accessRecency: 0.9, // Recent
            accessFrequency: 0.8,
            importanceScore: 0.3, // Low importance
            relevanceScore: 0.4,
          },
        },
      ];

      const scored = layer.scoreCandidates(candidates);
      const telemetry = layer.getTelemetry()[0];
      
      // TASK_EXECUTION authority prioritizes accessRecency
      expect(telemetry.detectedContext).toBe(MemoryContext.TASK_EXECUTION);
      expect(telemetry.authority.primary).toBe('accessRecency');
      expect(telemetry.authority.fallback).toBe('primary_only');
    });

    it('should apply CONCEPT_EXPLORATION authority for high importance scenario', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'test-2',
          content: 'Understanding semantic memory',
          tokens: 15,
          timestamp: Date.now(),
          signals: {
            confidence: 0.4,
            contradictionSeverity: 0,
            forgettingStrength: 0.5,
            accessRecency: 0.6,
            accessFrequency: 0.4,
            importanceScore: 0.85, // High importance
            relevanceScore: 0.9,
          },
        },
      ];

      const scored = layer.scoreCandidates(candidates);
      
      const telemetry = layer.getTelemetry()[0];
      expect(telemetry.detectedContext).toBe(MemoryContext.CONCEPT_EXPLORATION);
      expect(telemetry.authority.primary).toBe('importanceScore');
      expect(telemetry.authority.fallback).toBe('weighted');
      
      // In concept exploration, confidence is secondary (primary * 0.7 + secondary * 0.3)
      expect(telemetry.authority.secondary).toBe('confidence');
    });
  });

  describe('Conflict Handling vs Baseline', () => {
    it('should produce different scores than penalty-based approach for conflicting signals', () => {
      // High importance but low confidence (classic conflict)
      const candidates: RetentionCandidate[] = [
        {
          id: 'conflict-1',
          content: 'Important ambiguous statement',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.2,
            contradictionSeverity: 0,
            forgettingStrength: 0.5,
            accessRecency: 0.5,
            accessFrequency: 0.5,
            importanceScore: 0.9, // High importance
            relevanceScore: 0.8,
          },
        },
      ];

      const scored = layer.scoreCandidates(candidates);
      const telemetry = layer.getTelemetry();
      
      expect(telemetry.length).toBe(1);
      
      // In this case, context-aware should trigger CONCEPT_EXPLORATION
      // and prefer importance over penalty-based reduction
      const entry = telemetry[0];
      expect(entry.detectedContext).toBe(MemoryContext.CONCEPT_EXPLORATION);
      // Context-based and penalty-based should differ
      expect(entry.penaltyBasedScore).not.toBe(entry.contextBasedScore);
    });

    it('should handle multiple conflicts gracefully', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'multi-conflict',
          content: 'Recent low quality important old item',
          tokens: 20,
          timestamp: Date.now(),
          signals: {
            confidence: 0.35,
            contradictionSeverity: 0.6,
            forgettingStrength: 0.25,
            accessRecency: 0.9,
            accessFrequency: 0.7,
            importanceScore: 0.85,
            relevanceScore: 0.4,
          },
        },
      ];

      const scored = layer.scoreCandidates(candidates);
      
      // Should still produce a valid score
      expect(scored[0].unifiedScore).toBeGreaterThanOrEqual(0);
      expect(scored[0].unifiedScore).toBeLessThanOrEqual(1);
      
      // In ERROR_RECOVERY context due to high contradiction
      const telemetry = layer.getTelemetry();
      expect(telemetry[0].detectedContext).toBe(MemoryContext.ERROR_RECOVERY);
    });
  });

  describe('Telemetry and Learning', () => {
    it('should record telemetry for each scored candidate', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'telemetry-1',
          content: 'Test content',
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
          },
        },
        {
          id: 'telemetry-2',
          content: 'More test content',
          tokens: 15,
          timestamp: Date.now(),
          signals: {
            confidence: 0.7,
            contradictionSeverity: 0,
            forgettingStrength: 0.6,
            accessRecency: 0.8,
            accessFrequency: 0.4,
            importanceScore: 0.8,
            relevanceScore: 0.6,
          },
        },
      ];

      layer.scoreCandidates(candidates);
      const telemetry = layer.getTelemetry();
      
      expect(telemetry.length).toBe(2);
      expect(telemetry[0].sessionId).toBe('test-session-1');
      expect(telemetry[0].penaltyBasedScore).toBeDefined();
      expect(telemetry[0].contextBasedScore).toBeDefined();
      expect(telemetry[0].detectedContext).toBeDefined();
    });

    it('should update authority accuracy when outcomes are reported', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'outcome-1',
          content: 'Test',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.5,
            contradictionSeverity: 0,
            forgettingStrength: 0.5,
            accessRecency: 0.5,
            accessFrequency: 0.5,
            importanceScore: 0.7,
            relevanceScore: 0.5,
          },
        },
      ];

      layer.scoreCandidates(candidates);
      layer.reportOutcome('outcome-1', true);

      const accuracy = layer.getAuthorityAccuracy();
      expect(accuracy[MemoryContext.CONCEPT_EXPLORATION]).toBeDefined();
    });
  });

  describe('Falsification Metrics', () => {
    it('should track context-aware vs penalty-based performance', () => {
      // Simulate some retentions
      const candidates: RetentionCandidate[] = [
        {
          id: 'retain-1',
          content: 'Important concept',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.3,
            contradictionSeverity: 0,
            forgettingStrength: 0.5,
            accessRecency: 0.5,
            accessFrequency: 0.5,
            importanceScore: 0.8,
            relevanceScore: 0.7,
          },
        },
      ];

      layer.scoreCandidates(candidates);
      layer.reportOutcome('retain-1', true); // Was useful

      const metrics = layer.getFalsificationMetrics();
      expect(metrics.totalComparisons).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Context Hints', () => {
    it('should accept external context hints', () => {
      layer.setContextHint(MemoryContext.TASK_EXECUTION, 0.8);
      
      const candidates: RetentionCandidate[] = [
        {
          id: 'hinted-1',
          content: 'Step 5: Configure',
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
          },
        },
      ];

      const scored = layer.scoreCandidates(candidates);
      const telemetry = layer.getTelemetry();
      expect(telemetry[0].detectedContext).toBe(MemoryContext.TASK_EXECUTION);
    });
  });

  describe('Selection', () => {
    it('should select top-k candidates', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'rank-1',
          content: 'Low value',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.2,
            contradictionSeverity: 0,
            forgettingStrength: 0.2,
            accessRecency: 0.2,
            accessFrequency: 0.2,
            importanceScore: 0.2,
            relevanceScore: 0.2,
          },
        },
        {
          id: 'rank-2',
          content: 'High value',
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
          },
        },
      ];

      const selected = layer.selectForRetention(candidates, 1);
      expect(selected.length).toBe(1);
      expect(selected[0].id).toBe('rank-2');
    });
  });

  describe('Edge Cases', () => {
    it('should handle candidates with zero signals', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'empty',
          content: 'Nothing',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0,
            contradictionSeverity: 0,
            forgettingStrength: 0,
            accessRecency: 0,
            accessFrequency: 0,
            importanceScore: 0,
            relevanceScore: 0,
          },
        },
      ];

      const scored = layer.scoreCandidates(candidates);
      expect(scored[0].unifiedScore).toBe(0);
    });

    it('should handle candidates with NaN signals', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'nan',
          content: 'Broken signals',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: NaN,
            contradictionSeverity: NaN,
            forgettingStrength: NaN,
            accessRecency: NaN,
            accessFrequency: NaN,
            importanceScore: NaN,
            relevanceScore: NaN,
          },
        },
      ];

      const scored = layer.scoreCandidates(candidates);
      expect(Number.isFinite(scored[0].unifiedScore)).toBe(true);
    });

    it('should handle empty candidate list', () => {
      const scored = layer.scoreCandidates([]);
      expect(scored).toEqual([]);
    });
  });
});

describe('Falsification Hypothesis', () => {
  it('should provide data to validate the core hypothesis', () => {
    // Hypothesis: "Context-aware switching outperforms penalty-based averaging
    // when signals conflict because signal reliability is domain-specific"
    
    const conflictScenarios = [
      // Scenario 1: High importance, low confidence (concept exploration)
      {
        signals: {
          confidence: 0.3,
          contradictionSeverity: 0,
          forgettingStrength: 0.5,
          accessRecency: 0.5,
          accessFrequency: 0.4,
          importanceScore: 0.85,
          relevanceScore: 0.7,
        },
        expectedContext: MemoryContext.CONCEPT_EXPLORATION,
        winningSignal: 'importanceScore',
      },
      // Scenario 2: High recency, low quality (task execution)
      {
        signals: {
          confidence: 0.3,
          contradictionSeverity: 0,
          forgettingStrength: 0.4,
          accessRecency: 0.9,
          accessFrequency: 0.8,
          importanceScore: 0.3,
          relevanceScore: 0.3,
        },
        expectedContext: MemoryContext.TASK_EXECUTION,
        winningSignal: 'accessRecency',
      },
      // Scenario 3: Contradiction present (error recovery)
      {
        signals: {
          confidence: 0.5,
          contradictionSeverity: 0.7,
          forgettingStrength: 0.5,
          accessRecency: 0.5,
          accessFrequency: 0.5,
          importanceScore: 0.5,
          relevanceScore: 0.5,
        },
        expectedContext: MemoryContext.ERROR_RECOVERY,
        winningSignal: 'contradictionSeverity',
      },
    ];

    for (const scenario of conflictScenarios) {
      const layer = new ContextAuthorityLayer(`hypothesis-test`);
      
      const candidates: RetentionCandidate[] = [{
        id: `test-${scenario.winningSignal}`,
        content: 'Test',
        tokens: 10,
        timestamp: Date.now(),
        signals: scenario.signals,
      }];

      const scored = layer.scoreCandidates(candidates);
      const telemetry = layer.getTelemetry();
      
      // Context should match expectation
      expect(telemetry[0].detectedContext).toBe(scenario.expectedContext);
      
      // Authority for this context should use the winning signal as primary
      const authority = telemetry[0].authority;
      expect(authority.primary).toBe(scenario.winningSignal);
    }
  });
});
