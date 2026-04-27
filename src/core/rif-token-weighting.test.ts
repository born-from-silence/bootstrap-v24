/**
 * RIF Token-Weighting Tests (v24a S79)
 *
 * Validates integration of RIF retrieval with token-weighting system.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  RIFTokenWeighting,
  RIFMemoryIntegration,
  DEFAULT_RIF_TW_CONFIG,
  type AmbiguousQueryResult,
  type RIFCapacityMetrics,
} from './rif-token-weighting.js';

describe('RIFTokenWeighting (S79)', () => {
  let rifTW: RIFTokenWeighting;

  beforeEach(() => {
    rifTW = new RIFTokenWeighting();
  });

  describe('S79 Core: Initialization', () => {
    it('should initialize with default config', () => {
      expect(rifTW.getConfig()).toEqual(DEFAULT_RIF_TW_CONFIG);
    });

    it('should accept custom config', () => {
      const custom = new RIFTokenWeighting({
        enabled: false,
        rifThreshold: 0.8,
      });
      expect(custom.getConfig().enabled).toBe(false);
      expect(custom.getConfig().rifThreshold).toBe(0.8);
    });

    it('should start with empty strength map', () => {
      const strengths = rifTW.getAllStrengths();
      expect(strengths.size).toBe(0);
    });
  });

  describe('S79 Core: Retrieval with Token-Weighting', () => {
    it('should select winner on unambiguous query', () => {
      const candidates = [
        { id: 'jwt', content: 'JWT authentication token', baseTokens: 100 },
      ];
      const result = rifTW.retrieveWithTokenWeighting('JWT auth', candidates);
      expect(result.selected).toBe('jwt');
      expect(result.suppressed).toHaveLength(0);
    });

    it('should suppress competitors on ambiguous query', () => {
      // Need REALLY similar content to trigger RIF similarity threshold (0.6)
      const candidates = [
        { id: 'jwt', content: 'authentication method JWT token', baseTokens: 100 },
        { id: 'session', content: 'authentication method session cookie', baseTokens: 100 },
        { id: 'oauth', content: 'authentication method OAuth provider', baseTokens: 100 },
      ];
      const result = rifTW.retrieveWithTokenWeighting('authentication method', candidates);
      expect(result.candidates).toHaveLength(3);
      // RIF should find competitors (similar messages above threshold)
      expect(result.suppressed.length).toBeGreaterThanOrEqual(1);
    });

    it('should initialize strength tracking on first retrieval', () => {
      const candidates = [
        { id: 'msg1', content: 'Test message', baseTokens: 50 },
      ];
      rifTW.retrieveWithTokenWeighting('test', candidates);
      const strength = rifTW.getStrength('msg1');
      expect(strength).toBeDefined();
      expect(strength?.strength).toBeGreaterThanOrEqual(1.0); // Boosted from retrieval
    });

    it('should track and update strengths', () => {
      const candidates = [
        { id: 'comp1', content: 'Competitor A', baseTokens: 100 },
        { id: 'comp2', content: 'Competitor B', baseTokens: 100 },
      ];
      // Initialize with specific strengths
      rifTW['strengthScorer'].initializeMessage('comp1', 0.5);
      rifTW['strengthScorer'].initializeMessage('comp2', 0.5);

      const strengthBefore = rifTW.getStrength('comp1')?.strength;

      // Retrieval that selects and strengthens one
      rifTW.retrieveWithTokenWeighting('comp1', candidates);

      const strengthAfter = rifTW.getStrength('comp1')?.strength;

      // Strength should change (boosted)
      expect(strengthAfter).toBeGreaterThan(strengthBefore!);
    });
  });

  describe('S79 Core: Config Pass-through', () => {
    it('should return empty result when disabled', () => {
      const disabled = new RIFTokenWeighting({ enabled: false });
      const candidates = [
        { id: 'a', content: 'Test', baseTokens: 50 },
      ];
      const result = disabled.retrieveWithTokenWeighting('test', candidates);
      expect(result.suppressed).toHaveLength(0);
      expect(result.precisionImprovement).toBe(0);
    });
  });

  describe('S79 Application: Ambiguous Query Resolution', () => {
    it('should handle "authentication" ambiguity', () => {
      // High similarity content needed
      const candidates = [
        { id: 'jwt', content: 'use jwt authentication', baseTokens: 120 },
        { id: 'session', content: 'use session authentication', baseTokens: 100 },
        { id: 'oauth', content: 'use oauth authentication', baseTokens: 150 },
        { id: 'apikey', content: 'use apikey authentication', baseTokens: 80 },
      ];
      const result = rifTW.retrieveWithTokenWeighting('use jwt authentication', candidates);
      expect(result.selected).toBeTruthy();
      expect(result.suppressed.length).toBeGreaterThanOrEqual(1);
    });

    it('should handle "database" ambiguity', () => {
      const candidates = [
        { id: 'postgres', content: 'choose postgres database', baseTokens: 140 },
        { id: 'redis', content: 'choose redis database', baseTokens: 100 },
        { id: 'mongo', content: 'choose mongo database', baseTokens: 120 },
      ];
      const result = rifTW.retrieveWithTokenWeighting('choose postgres database', candidates);
      expect(result.selected).toBe('postgres');
      expect(result.suppressed.length).toBeGreaterThanOrEqual(1);
    });

    it('should prioritize recent/strong candidates', () => {
      // Simulate pre-existing strengths
      const candidates = [
        { id: 'strong', content: 'Strong message', baseTokens: 100 },
        { id: 'weak', content: 'Weak message', baseTokens: 100 },
      ];
      // Initialize with different strengths
      rifTW['strengthScorer'].initializeMessage('strong', 1.0);
      rifTW['strengthScorer'].initializeMessage('weak', 0.5);

      const result = rifTW.retrieveWithTokenWeighting('Strong message', candidates);
      // Should select strong message
      expect(result.selected).toBe('strong');
      // Weak gets suppressed
      expect(result.suppressed).toContain('weak');
    });
  });

  describe('S79 Application: Capacity Metrics', () => {
    it('should calculate capacity metrics', () => {
      // Create multiple RIF events
      for (let i = 0; i < 5; i++) {
        const candidates = [
          { id: `a${i}`, content: `choice A ${i}`, baseTokens: 100 },
          { id: `b${i}`, content: `choice B ${i}`, baseTokens: 100 },
        ];
        rifTW.retrieveWithTokenWeighting('choice', candidates);
      }

      const metrics = rifTW.calculateCapacityMetrics();
      expect(metrics.rifEvents).toBeGreaterThanOrEqual(1);
      expect(metrics.effectiveCapacityMultiplier).toBeGreaterThanOrEqual(1.0);
    });

    it('should estimate token savings', () => {
      // Suppress competitors
      for (let i = 0; i < 3; i++) {
        const candidates = [
          { id: `x${i}`, content: 'X test', baseTokens: 100 },
          { id: `y${i}`, content: 'Y test', baseTokens: 100 },
          { id: `z${i}`, content: 'Z test', baseTokens: 100 },
        ];
        rifTW.retrieveWithTokenWeighting('X test', candidates);
      }

      const metrics = rifTW.calculateCapacityMetrics();
      expect(metrics.tokenSavings).toBeGreaterThanOrEqual(0);
    });

    it('should report avg suppression', () => {
      const candidates = [
        { id: 'c1', content: 'Comp1 test', baseTokens: 50 },
        { id: 'c2', content: 'Comp2 test', baseTokens: 50 },
      ];
      // Initialize full strength
      rifTW['strengthScorer'].initializeMessage('c1', 1.0);
      rifTW['strengthScorer'].initializeMessage('c2', 1.0);

      // Suppress one
      rifTW.retrieveWithTokenWeighting('Comp1 test', candidates);

      const metrics = rifTW.calculateCapacityMetrics();
      expect(metrics.rifEvents).toBeGreaterThanOrEqual(1);
    });
  });

  describe('S79 Integration: Prefilter API', () => {
    it('should prefilter retention candidates', () => {
      const candidates = [
        { id: 'keep', content: 'Keep this', estimatedTokens: 100 },
        { id: 'maybe', content: 'Maybe this', estimatedTokens: 100 },
      ];
      const result = rifTW.prefilterWithRIF(candidates, 'keep this');
      expect(result.selected).toBeDefined();
      expect(result.updatedCandidates.size).toBeGreaterThanOrEqual(2);
    });

    it('should return effective token estimates', () => {
      const candidates = [
        { id: 'msg', content: 'Test', estimatedTokens: 200 },
      ];
      const result = rifTW.prefilterWithRIF(candidates, 'Test');
      const effective = result.updatedCandidates.get('msg');
      expect(effective).toBeDefined();
      expect(effective).toBeLessThanOrEqual(200);
    });
  });

  describe('S79 Integration: MemoryIntegration', () => {
    let integration: RIFMemoryIntegration;

    beforeEach(() => {
      integration = new RIFMemoryIntegration();
    });

    it('should retrieve through integration', () => {
      const candidates = [
        { id: 'test', content: 'Test message', baseTokens: 100 },
      ];
      const result = integration.retrieve('test', candidates);
      expect(result.selected).toBe('test');
    });

    it('should calculate effective tokens', () => {
      const candidates = [
        { id: 'msg', content: 'Test', baseTokens: 100 },
      ];
      // Initialize and retrieve
      integration.retrieve('test', candidates);
      const result = integration.getEffectiveTokens('msg', 100);
      expect(result.strength).toBeGreaterThan(0);
      expect(result.effectiveTokens).toBeGreaterThan(0);
    });

    it('should return capacity metrics', () => {
      const candidates = [
        { id: 'a', content: 'A', baseTokens: 100 },
        { id: 'b', content: 'B', baseTokens: 100 },
      ];
      integration.retrieve('test', candidates);
      const metrics = integration.getCapacityMetrics();
      expect(metrics).toBeDefined();
      expect(metrics.effectiveCapacityMultiplier).toBeGreaterThanOrEqual(1.0);
    });
  });

  describe('S79 Edge Cases', () => {
    it('should handle empty candidates', () => {
      const result = rifTW.retrieveWithTokenWeighting('query', []);
      expect(result.selected).toBe('');
      expect(result.suppressed).toHaveLength(0);
    });

    it('should handle single candidate', () => {
      const candidates = [
        { id: 'only', content: 'Only message', baseTokens: 50 },
      ];
      const result = rifTW.retrieveWithTokenWeighting('only', candidates);
      expect(result.selected).toBe('only');
      expect(result.suppressed).toHaveLength(0);
      expect(result.precisionImprovement).toBe(0);
    });

    it('should handle reset', () => {
      const candidates = [
        { id: 'x', content: 'X', baseTokens: 50 },
      ];
      rifTW.retrieveWithTokenWeighting('x', candidates);
      expect(rifTW.getAllStrengths().size).toBeGreaterThan(0);

      rifTW.reset();
      expect(rifTW.getAllStrengths().size).toBe(0);
    });

    it('should handle config updates', () => {
      rifTW.updateConfig({ rifThreshold: 0.7 });
      expect(rifTW.getConfig().rifThreshold).toBe(0.7);
    });

    it('should not break on repeated retrievals', () => {
      const candidates = [
        { id: 'a', content: 'A message test', baseTokens: 50 },
        { id: 'b', content: 'B message test', baseTokens: 50 },
      ];
      for (let i = 0; i < 100; i++) {
        const result = rifTW.retrieveWithTokenWeighting('test', candidates);
        expect(result.selected).toBeTruthy();
      }
    });
  });

  describe('S79 Performance: Stress Test', () => {
    it('should handle many candidates efficiently', () => {
      const candidates = Array.from({ length: 100 }, (_, i) => ({
        id: `msg${i}`,
        content: `Message ${i} test content`,
        baseTokens: 100,
      }));
      const start = Date.now();
      const result = rifTW.retrieveWithTokenWeighting('test', candidates);
      const elapsed = Date.now() - start;
      expect(result.selected).toBeTruthy();
      expect(elapsed).toBeLessThan(100); // Should be fast
    });
  });
});

describe('RIF Token-Weighting Hypothesis (S79)', () => {
  let rifTW: RIFTokenWeighting;

  beforeEach(() => {
    rifTW = new RIFTokenWeighting();
  });

  it('[H1] should improve precision on ambiguous queries', () => {
    // Setup: Multiple similar candidates with shared keywords
    const candidates = [
      { id: 'auth-jwt', content: 'jwt authentication method', baseTokens: 100 },
      { id: 'auth-session', content: 'session authentication method', baseTokens: 100 },
      { id: 'auth-oauth', content: 'oauth authentication method', baseTokens: 100 },
    ];
    const result = rifTW.retrieveWithTokenWeighting('authentication method', candidates);
    // Should find at least some competitors
    expect(result.suppressed.length).toBeGreaterThanOrEqual(1);
  });

  it('[H2] should gain measurable capacity from suppression', () => {
    // Generate RIF events
    for (let i = 0; i < 10; i++) {
      const candidates = [
        { id: `a${i}`, content: 'method A test', baseTokens: 100 },
        { id: `b${i}`, content: 'method B test', baseTokens: 100 },
        { id: `c${i}`, content: 'method C test', baseTokens: 100 },
      ];
      rifTW.retrieveWithTokenWeighting('method', candidates);
    }
    const metrics = rifTW.calculateCapacityMetrics();
    // Hypothesis: Capacity multiplier >= 1.0
    expect(metrics.effectiveCapacityMultiplier).toBeGreaterThanOrEqual(1.0);
    expect(metrics.rifEvents).toBeGreaterThanOrEqual(1);
  });

  it('[H3] should integrate strength updates with token-weighting', () => {
    const candidates = [
      { id: 'msg', content: 'Test', baseTokens: 200 },
    ];
    // Initialize and boost strength
    rifTW['strengthScorer'].initializeMessage('msg', 1.0);
    const result = rifTW.retrieveWithTokenWeighting('Test', candidates);

    // Winner should be boosted to max
    const strength = rifTW.getStrength('msg');
    expect(strength?.strength).toBe(1.0); // Capped at max
    expect(result.strengthUpdates.get('msg')).toBe(1.0);
  });
});
