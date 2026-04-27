import { describe, it, expect, beforeEach } from 'vitest';
import BioForgettingIntegration from './bio-forgetting-integration';
import type { RetentionCandidate } from './unified-retention-scorer';

/**
 * Bio-Forgetting Integration Test Suite (S78)
 * 
 * Validates:
 * 1. Token weighting correctly scales by strength
 * 2. Different mapping functions work (linear, exponential, sigmoid)
 * 3. Effective capacity calculation is accurate
 * 4. Pass-through when disabled
 */
describe('BioForgettingIntegration', () => {
  let integration: BioForgettingIntegration;

  beforeEach(() => {
    integration = new BioForgettingIntegration();
  });

  describe('Basic Functionality', () => {
    it('should apply linear token weighting by default', () => {
      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: 'High strength', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
        { id: 'msg2', content: 'Medium strength', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
        { id: 'msg3', content: 'Low strength', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const strengths = new Map([
        ['msg1', 1.0],
        ['msg2', 0.5],
        ['msg3', 0.2],
      ]);

      const weighted = integration.applyTokenWeighting(
        candidates,
        (id) => strengths.get(id)
      );

      // High strength (1.0) = full tokens
      expect(weighted[0].effectiveTokens).toBe(100);
      expect(weighted[0].strength).toBe(1.0);

      // Medium strength (0.5) = 50% tokens
      expect(weighted[1].effectiveTokens).toBe(50);
      expect(weighted[1].strength).toBe(0.5);

      // Low strength (0.2) = 20% tokens (not clamped to minStrength in linear mode)
      // The minStrength floor only applies to the multiplier, not the strength value
      expect(weighted[2].effectiveTokens).toBe(20);
      expect(weighted[2].strength).toBe(0.2);
    });

    it('should pass through when disabled', () => {
      integration = new BioForgettingIntegration({ enabled: false });
      
      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: 'Test', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(
        candidates,
        () => 0.5 // Would normally reduce to 50%
      );

      expect(weighted[0].effectiveTokens).toBe(100); // But disabled = full
      expect(weighted[0].strength).toBe(1.0); // Default to full strength
    });

    it('should default to strength 1.0 for unknown messages', () => {
      const candidates: RetentionCandidate[] = [
        { id: 'unknown', content: 'No strength recorded', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(
        candidates,
        () => undefined // Unknown
      );

      expect(weighted[0].effectiveTokens).toBe(100);
      expect(weighted[0].strength).toBe(1.0);
    });
  });

  describe('Mapping Functions', () => {
    it('should apply exponential weighting when configured', () => {
      integration = new BioForgettingIntegration({ 
        tokenMapping: 'exponential', 
        expPower: 2.0 
      });

      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(
        candidates,
        () => 0.5 // 0.5^2 = 0.25
      );
      const basicLinear = new BioForgettingIntegration();
      const linearWeighted = basicLinear.applyTokenWeighting(
        candidates,
        () => 0.5
      );

      // Exponential at 0.5^2: should be more punishing
      expect(weighted[0].effectiveTokens).toBe(25); // 100 * 0.25
      expect(linearWeighted[0].effectiveTokens).toBe(50); // 100 * 0.5
    });

    it('should apply sigmoid weighting for steep drop-off', () => {
      integration = new BioForgettingIntegration({ tokenMapping: 'sigmoid' });

      const testStrengths = [0.1, 0.5, 0.9];
      const expected = testStrengths.map(s => {
        const x = (s - 0.5) * 4;
        const sigmoid = 1 / (1 + Math.exp(-x));
        return Math.ceil(100 * sigmoid);
      });

      testStrengths.forEach((strength, i) => {
        const candidates: RetentionCandidate[] = [
          { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
        ];
        const weighted = integration.applyTokenWeighting(candidates, () => strength);
        expect(weighted[0].effectiveTokens).toBe(expected[i]);
      });
    });

    it('should use default exp power if not specified', () => {
      integration = new BioForgettingIntegration({ tokenMapping: 'exponential' });
      
      expect(integration.getConfig().expPower).toBe(1.5);
    });
  });

  describe('Effective Capacity Calculation', () => {
    it('should calculate >1.0 capacity multiplier with weak messages', () => {
      const weighted = [
        { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 1.0, effectiveTokens: 100, signals: [] },
        { id: 'msg2', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 0.5, effectiveTokens: 50, signals: [] },
        { id: 'msg3', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 0.3, effectiveTokens: 30, signals: [] },
      ];

      const result = integration.calculateEffectiveCapacity(weighted, 1000);

      // Average strength = (1.0 + 0.5 + 0.3) / 3 = 0.6
      // Capacity multiplier = 1 / 0.6 = 1.67
      expect(result.capacityMultiplier).toBeCloseTo(1.67, 1);
      expect(result.effectiveBudget).toBeCloseTo(1667, -1);
      expect(result.strengthDistribution.avg).toBeCloseTo(0.6, 1);
    });

    it('should handle all messages at full strength', () => {
      const weighted = [
        { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 1.0, effectiveTokens: 100, signals: [] },
      ];

      const result = integration.calculateEffectiveCapacity(weighted, 1000);

      expect(result.capacityMultiplier).toBe(1.0);
      expect(result.effectiveBudget).toBe(1000);
      expect(result.strengthDistribution.avg).toBe(1.0);
    });

    it('should track strength distribution correctly', () => {
      const weighted = [
        { id: 'weak1', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 0.2, effectiveTokens: 20, signals: [] },
        { id: 'weak2', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 0.3, effectiveTokens: 30, signals: [] },
        { id: 'med', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 0.6, effectiveTokens: 60, signals: [] },
        { id: 'strong', content: '', timestamp: Date.now(), estimatedTokens: 100, baseTokens: 100, strength: 0.9, effectiveTokens: 90, signals: [] },
      ];

      const result = integration.calculateEffectiveCapacity(weighted, 1000);

      expect(result.strengthDistribution.min).toBe(0.2);
      expect(result.strengthDistribution.max).toBe(0.9);
      expect(result.strengthDistribution.belowThreshold).toBe(2); // < 0.5
    });

    it('should handle empty candidate list', () => {
      const result = integration.calculateEffectiveCapacity([], 1000);

      expect(result.capacityMultiplier).toBe(1.0);
      expect(result.effectiveBudget).toBe(1000);
      expect(result.strengthDistribution.avg).toBe(1.0);
    });
  });

  describe('Configuration Updates', () => {
    it('should return current config', () => {
      const config = integration.getConfig();
      expect(config.enabled).toBe(true);
      expect(config.minStrength).toBe(0.1);
      expect(config.tokenMapping).toBe('linear');
    });

    it('should update config at runtime', () => {
      integration.updateConfig({ minStrength: 0.2, tokenMapping: 'exponential' });
      
      const config = integration.getConfig();
      expect(config.minStrength).toBe(0.2);
      expect(config.tokenMapping).toBe('exponential');
    });

    it('should preserve other config values during partial update', () => {
      integration.updateConfig({ minStrength: 0.25 });
      
      const config = integration.getConfig();
      expect(config.minStrength).toBe(0.25);
      expect(config.enabled).toBe(true); // Preserved
      expect(config.tokenMapping).toBe('linear'); // Preserved
    });
  });

  describe('Edge Cases', () => {
    it('should handle strength 0 with minStrength floor', () => {
      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(candidates, () => 0);

      // Min strength floor (0.1) applies to token calculation
      // 100 * max(0.1, clamped(0)) = 100 * 0.1 = 10
      expect(weighted[0].effectiveTokens).toBe(10); // 100 * 0.1
    });

    it('should handle strength > 1 by capping', () => {
      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(candidates, () => 1.5);

      // The raw strength is returned as-is, but effectiveTokens capped
      // In linear mode: token muliplier clamps to 1.0
      expect(weighted[0].strength).toBe(1.5); // The value we passed
      expect(weighted[0].effectiveTokens).toBe(100); // But capped at 100
    });

    it('should handle very small token counts', () => {
      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 1, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(candidates, () => 0.5);

      // Ceil(1 * 0.5) = 1
      expect(weighted[0].effectiveTokens).toBeGreaterThanOrEqual(1);
    });

    it('should handle negative strength', () => {
      // Negative strength should be clamped to minStrength for tokens
      // But the raw value is preserved in the strength field
      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: '', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(candidates, () => -0.5);

      // Tokens are clamped to positive range via minStrength
      expect(weighted[0].effectiveTokens).toBe(10); // 100 * 0.1 (minStrength)
    });
  });

  describe('Integration with Unified Scorer (Conceptual)', () => {
    it('should produce candidates compatible with unified scorer', () => {
      const candidates: RetentionCandidate[] = [
        { id: 'msg1', content: 'Important', timestamp: Date.now(), estimatedTokens: 100, signals: [] },
      ];

      const weighted = integration.applyTokenWeighting(candidates, () => 0.7);

      // Should still have the expected RetentionCandidate fields
      expect(weighted[0].id).toBe('msg1');
      expect(weighted[0].content).toBe('Important');
      expect(weighted[0].timestamp).toBeDefined();
      expect(weighted[0].signals).toEqual([]);
      
      // Plus weighted fields
      expect(weighted[0]).toHaveProperty('baseTokens');
      expect(weighted[0]).toHaveProperty('strength');
      expect(weighted[0]).toHaveProperty('effectiveTokens');
    });

    it('should calculate efficiency ratios', () => {
      const priorities = [
        { candidateId: 'msg1', priority: 0.8, primarySignal: 'variance', signalContributions: {}, confidence: 0.9, tradeOffs: [] },
      ];
      
      const candidateMap = new Map([
        ['msg1', { 
          id: 'msg1', 
          content: '', 
          timestamp: Date.now(), 
          estimatedTokens: 100, 
          baseTokens: 100, 
          strength: 0.5, 
          effectiveTokens: 50, 
          signals: [] 
        }],
      ]);

      const adjusted = integration.adjustPrioritiesForTokenWeighting(priorities, candidateMap);

      // Efficiency = priority / (effectiveTokens / 100) = 0.8 / 0.5 = 1.6
      // Higher efficiency = better value per token
      expect(adjusted[0].signalContributions.tokenWeight).toBe(0.5);
      expect(adjusted[0].signalContributions.tokenEfficiency).toBeGreaterThan(1);
    });
  });
});
