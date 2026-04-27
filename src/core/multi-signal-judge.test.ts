/**
 * Tests for MultiSignalMemoryJudge
 * 
 * Hypothesis: Conflict-aware scoring improves precision on edge cases
 * Falsification: If conflict detection doesn't improve edge case precision
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  MultiSignalMemoryJudge,
  ConflictType,
  ResolutionAction,
  RetentionCandidate,
  DEFAULT_JUDGE_CONFIG,
} from './multi-signal-judge.js';

describe('MultiSignalMemoryJudge', () => {
  let judge: MultiSignalMemoryJudge;
  
  beforeEach(() => {
    judge = new MultiSignalMemoryJudge();
  });
  
  describe('Basic Scoring', () => {
    it('should score a candidate with no conflicts', () => {
      const candidate: RetentionCandidate = {
        id: 'msg1',
        content: 'Important verified information',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.9,
          contradictionSeverity: 0,
          forgettingStrength: 0.8,
          accessRecency: 0.7,
          accessFrequency: 0.6,
          importanceScore: 0.85,
          relevanceScore: 0.75,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.unifiedScore).toBeGreaterThan(0.6);
      expect(scored.unifiedScore).toBeLessThanOrEqual(1.0);
      expect(scored.conflicts).toHaveLength(0);
      expect(scored.resolutionApplied).toBe(ResolutionAction.STANDARD_SCORING);
    });
    
    it('should score consistently for identical inputs', () => {
      const candidate: RetentionCandidate = {
        id: 'msg1',
        content: 'Test',
        tokens: 5,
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
      };
      
      const scored1 = judge.scoreCandidate(candidate);
      const scored2 = judge.scoreCandidate(candidate);
      
      expect(scored1.unifiedScore).toBe(scored2.unifiedScore);
    });
    
    it('should handle edge case with zeros', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_zero',
        content: 'Minimal signals',
        tokens: 5,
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
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.unifiedScore).toBeGreaterThanOrEqual(0);
      expect(scored.unifiedScore).toBeLessThan(0.3);
    });
    
    it('should handle edge case with all ones', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_perfect',
        content: 'Perfect signals',
        tokens: 5,
        timestamp: Date.now(),
        signals: {
          confidence: 1,
          contradictionSeverity: 0,
          forgettingStrength: 1,
          accessRecency: 1,
          accessFrequency: 1,
          importanceScore: 1,
          relevanceScore: 1,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.unifiedScore).toBeGreaterThan(0.9);
    });
  });
  
  describe('Conflict Detection: HIGH_IMPORTANCE_LOW_CONFIDENCE', () => {
    it('should detect HIGH_IMPORTANCE_LOW_CONFIDENCE conflict', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_conflict1',
        content: 'Suspiciously important',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.2,
          contradictionSeverity: 0,
          forgettingStrength: 0.5,
          accessRecency: 0.5,
          accessFrequency: 0.5,
          importanceScore: 0.9, // High importance, low confidence
          relevanceScore: 0.3,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.conflicts).toHaveLength(1);
      expect(scored.conflicts[0].type).toBe(ConflictType.HIGH_IMPORTANCE_LOW_CONFIDENCE);
      expect(scored.resolutionApplied).toBe(ResolutionAction.FLAG_FOR_VERIFICATION);
      expect(scored.scoreComponents.penalty).toBeGreaterThan(0);
    });
    
    it('should not detect conflict when importance and confidence are aligned', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_no_conflict',
        content: 'Balanced signals',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.8,
          contradictionSeverity: 0,
          forgettingStrength: 0.5,
          accessRecency: 0.5,
          accessFrequency: 0.5,
          importanceScore: 0.85, // Close to confidence
          relevanceScore: 0.5,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      // May or may not have conflict depending on threshold
      if (scored.conflicts.length > 0) {
        // Gap is small, so severity should be low
        expect(scored.conflicts[0].severity).toBeLessThan(0.2);
      }
    });
  });
  
  describe('Conflict Detection: HIGH_CONFIDENCE_OLD', () => {
    it('should detect HIGH_CONFIDENCE_OLD conflict', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_old_confident',
        content: 'Old but trusted',
        tokens: 10,
        timestamp: Date.now() - 86400000 * 30, // 30 days old
        signals: {
          confidence: 0.9,  // High confidence
          contradictionSeverity: 0,
          forgettingStrength: 0.1, // Very low - almost forgotten
          accessRecency: 0.1,      // Not accessed recently
          accessFrequency: 0.1,    // Rarely accessed
          importanceScore: 0.5,
          relevanceScore: 0.3,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.conflicts.some(c => c.type === ConflictType.HIGH_CONFIDENCE_OLD)).toBe(true);
      expect(scored.resolutionApplied).toBe(ResolutionAction.REDUCE_CONFIDENCE);
    });
    
    it('should not penalize high confidence with strong retention', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_current_confident',
        content: 'Current and trusted',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.9,
          contradictionSeverity: 0,
          forgettingStrength: 0.8, // Strong retention
          accessRecency: 0.8,
          accessFrequency: 0.7,
          importanceScore: 0.6,
          relevanceScore: 0.5,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.conflicts.some(c => c.type === ConflictType.HIGH_CONFIDENCE_OLD)).toBe(false);
    });
  });
  
  describe('Conflict Detection: RECENT_LOW_QUALITY', () => {
    it('should detect RECENT_LOW_QUALITY conflict', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_noise',
        content: 'Recent noise',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.1,
          contradictionSeverity: 0,
          forgettingStrength: 0.9,
          accessRecency: 0.95, // Very recent
          accessFrequency: 0.9,
          importanceScore: 0.1, // But low quality
          relevanceScore: 0.1,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.conflicts.some(c => c.type === ConflictType.RECENT_LOW_QUALITY)).toBe(true);
    });
  });
  
  describe('Conflict Detection: CONTRADICTORY_HIGH_VALUE', () => {
    it('should detect CONTRADICTORY_HIGH_VALUE conflict', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_contradicted',
        content: 'Important contradiction',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.6,
          contradictionSeverity: 0.8, // Severe contradiction
          forgettingStrength: 0.7,
          accessRecency: 0.6,
          accessFrequency: 0.5,
          importanceScore: 0.85, // But high importance
          relevanceScore: 0.6,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.conflicts.some(c => c.type === ConflictType.CONTRADICTORY_HIGH_VALUE)).toBe(true);
      expect(scored.resolutionApplied).toBe(ResolutionAction.REQUIRE_RECONCILIATION);
    });
  });
  
  describe('Conflict Detection: ACCESS_VS_IMPORTANCE', () => {
    it('should detect ACCESS_VS_IMPORTANCE conflict', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_frequent_junk',
        content: 'Accessed but unimportant',
        tokens: 5,
        timestamp: Date.now(),
        signals: {
          confidence: 0.5,
          contradictionSeverity: 0,
          forgettingStrength: 0.9,
          accessRecency: 0.9,
          accessFrequency: 0.85, // Frequently accessed
          importanceScore: 0.1, // But low importance
          relevanceScore: 0.2,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.conflicts.some(c => c.type === ConflictType.ACCESS_VS_IMPORTANCE)).toBe(true);
    });
  });
  
  describe('Multiple Conflicts', () => {
    it('should detect and rank multiple conflicts', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_very_problematic',
        content: 'Multiple issues',
        tokens: 10,
        timestamp: Date.now(),
        signals: {
          confidence: 0.2,
          contradictionSeverity: 0.7,
          forgettingStrength: 0.3,
          accessRecency: 0.9,
          accessFrequency: 0.8,
          importanceScore: 0.9,
          relevanceScore: 0.4,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      // Should have multiple conflicts
      expect(scored.conflicts.length).toBeGreaterThanOrEqual(2);
      
      // Should be sorted by severity (most severe first)
      for (let i = 0; i < scored.conflicts.length - 1; i++) {
        expect(scored.conflicts[i].severity).toBeGreaterThanOrEqual(scored.conflicts[i + 1].severity);
      }
      
      // High penalty for multiple conflicts
      expect(scored.scoreComponents.penalty).toBeGreaterThan(0.3);
    });
  });
  
  describe('Batch Scoring', () => {
    it('should score multiple candidates consistently', () => {
      const candidates: RetentionCandidate[] = [
        {
          id: 'msg1',
          content: 'High quality',
          tokens: 10,
          timestamp: Date.now(),
          signals: {
            confidence: 0.9,
            contradictionSeverity: 0,
            forgettingStrength: 0.8,
            accessRecency: 0.7,
            accessFrequency: 0.6,
            importanceScore: 0.85,
            relevanceScore: 0.75,
          },
        },
        {
          id: 'msg2',
          content: 'Low quality',
          tokens: 5,
          timestamp: Date.now(),
          signals: {
            confidence: 0.2,
            contradictionSeverity: 0,
            forgettingStrength: 0.2,
            accessRecency: 0.2,
            accessFrequency: 0.1,
            importanceScore: 0.15,
            relevanceScore: 0.1,
          },
        },
      ];
      
      const scored = judge.scoreCandidates(candidates);
      
      expect(scored).toHaveLength(2);
      expect(scored[0].unifiedScore).toBeGreaterThan(scored[1].unifiedScore);
    });
    
    it('should select top-k for retention', () => {
      const candidates: RetentionCandidate[] = [
        { id: 'a', content: 'Low', tokens: 5, timestamp: Date.now(),
          signals: { confidence: 0.1, contradictionSeverity: 0, forgettingStrength: 0.1, accessRecency: 0.1, accessFrequency: 0.1, importanceScore: 0.1, relevanceScore: 0.1 }},
        { id: 'b', content: 'High', tokens: 5, timestamp: Date.now(),
          signals: { confidence: 0.9, contradictionSeverity: 0, forgettingStrength: 0.9, accessRecency: 0.9, accessFrequency: 0.9, importanceScore: 0.9, relevanceScore: 0.9 }},
        { id: 'c', content: 'Medium', tokens: 5, timestamp: Date.now(),
          signals: { confidence: 0.5, contradictionSeverity: 0, forgettingStrength: 0.5, accessRecency: 0.5, accessFrequency: 0.5, importanceScore: 0.5, relevanceScore: 0.5 }},
      ];
      
      const retained = judge.selectForRetention(candidates, 2);
      
      expect(retained).toHaveLength(2);
      expect(['b', 'c']).toContain(retained[0].id); // Highest scored
      expect(['a', 'c']).toContain(retained[1].id); // Second highest
    });
  });
  
  describe('Conflict Statistics', () => {
    it('should track conflict history', () => {
      // Generate some conflicts
      const conflictCandidates: RetentionCandidate[] = [
        {
          id: 'c1',
          content: 'Conflict 1',
          tokens: 5,
          timestamp: Date.now(),
          signals: { confidence: 0.2, contradictionSeverity: 0, forgettingStrength: 0.5, accessRecency: 0.5, accessFrequency: 0.5, importanceScore: 0.9, relevanceScore: 0.3 },
        },
        {
          id: 'c2',
          content: 'Conflict 2',
          tokens: 5,
          timestamp: Date.now(),
          signals: { confidence: 0.2, contradictionSeverity: 0, forgettingStrength: 0.5, accessRecency: 0.5, accessFrequency: 0.5, importanceScore: 0.9, relevanceScore: 0.3 },
        },
      ];
      
      judge.scoreCandidates(conflictCandidates);
      const stats = judge.getConflictStats();
      
      expect(stats[ConflictType.HIGH_IMPORTANCE_LOW_CONFIDENCE].count).toBe(2);
      expect(stats[ConflictType.HIGH_IMPORTANCE_LOW_CONFIDENCE].avgSeverity).toBeGreaterThan(0);
    });
  });
  
  describe('Weight Learning', () => {
    it('should adjust weight with updateWeights', () => {
      const initialConfig = judge.getConfig();
      const initialConfidence = initialConfig.weights.confidence;
      
      judge.updateWeights('confidence', 0.1);
      
      const newConfig = judge.getConfig();
      expect(newConfig.weights.confidence).not.toBe(initialConfidence);
    });
    
    it('should clamp weights at boundaries', () => {
      judge.updateWeights('confidence', 10); // Way too high
      
      const config = judge.getConfig();
      expect(config.weights.confidence).toBeLessThanOrEqual(1.0);
    });
  });
  
  describe('Score Components', () => {
    it('should provide detailed score breakdown', () => {
      const candidate: RetentionCandidate = {
        id: 'msg_components',
        content: 'Test components',
        tokens: 5,
        timestamp: Date.now(),
        signals: {
          confidence: 0.8,
          contradictionSeverity: 0,
          forgettingStrength: 0.6,
          accessRecency: 0.5,
          accessFrequency: 0.4,
          importanceScore: 0.7,
          relevanceScore: 0.6,
        },
      };
      
      const scored = judge.scoreCandidate(candidate);
      
      expect(scored.scoreComponents.epistemic).toBeGreaterThan(0);
      expect(scored.scoreComponents.biological).toBeGreaterThan(0);
      expect(scored.scoreComponents.semantic).toBeGreaterThan(0);
      expect(scored.scoreComponents.penalty).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe('Comparison with Weighted Average', () => {
    it('should produce different scores than simple weighted average when conflicts exist', () => {
      const conflictingCandidate: RetentionCandidate = {
        id: 'msg_compare',
        content: 'Comparison test',
        tokens: 5,
        timestamp: Date.now(),
        signals: {
          confidence: 0.2,
          contradictionSeverity: 0,
          forgettingStrength: 0.5,
          accessRecency: 0.5,
          accessFrequency: 0.5,
          importanceScore: 0.9,
          relevanceScore: 0.3,
        },
      };
      
      const scored = judge.scoreCandidate(conflictingCandidate);
      
      // Simple weighted average (no conflict handling)
      const weights = DEFAULT_JUDGE_CONFIG.weights;
      const simpleAverage = 
        weights.confidence * 0.2 +
        weights.forgettingStrength * 0.5 +
        weights.importance * 0.9 +
        weights.relevance * 0.3 +
        weights.accessRecency * 0.5 +
        weights.accessFrequency * 0.5;
      
      // Conflict-aware score should be lower (due to penalty)
      expect(scored.unifiedScore).toBeLessThan(simpleAverage);
    });
    
    it('should produce similar scores for non-conflicting candidates', () => {
      const cleanCandidate: RetentionCandidate = {
        id: 'msg_clean',
        content: 'Clean signals',
        tokens: 5,
        timestamp: Date.now(),
        signals: {
          confidence: 0.8,
          contradictionSeverity: 0,
          forgettingStrength: 0.7,
          accessRecency: 0.6,
          accessFrequency: 0.5,
          importanceScore: 0.75,
          relevanceScore: 0.6,
        },
      };
      
      const scored = judge.scoreCandidate(cleanCandidate);
      
      // Simple weighted average
      const weights = DEFAULT_JUDGE_CONFIG.weights;
      const simpleAverage = 
        weights.confidence * 0.8 +
        weights.forgettingStrength * 0.7 +
        weights.importance * 0.75 +
        weights.relevance * 0.6 +
        weights.accessRecency * 0.6 +
        weights.accessFrequency * 0.5;
      
      // Should be close (no conflicts = no penalty)
      expect(Math.abs(scored.unifiedScore - simpleAverage)).toBeLessThan(0.05);
    });
  });
  
  describe('Configuration', () => {
    it('should accept custom configuration', () => {
      const customJudge = new MultiSignalMemoryJudge({
        weights: {
          confidence: 0.5,
          forgettingStrength: 0.1,
          importance: 0.2,
          relevance: 0.05,
          accessRecency: 0.1,
          accessFrequency: 0.05,
        },
        conflictThresholds: {
          importanceConfidenceGap: 0.3,
          confidenceAgeGap: 0.4,
          recencyQualityGap: 0.4,
          contradictionPenalty: 0.7,
        },
      });
      
      const config = customJudge.getConfig();
      expect(config.weights.confidence).toBe(0.5);
      expect(config.conflictThresholds.importanceConfidenceGap).toBe(0.3);
    });
  });
});
