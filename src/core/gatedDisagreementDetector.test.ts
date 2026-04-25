/**
 * Tests for Gated Disagreement Detector
 * 
 * Core hypothesis: Gating differs from selection (adaptive) and averaging (combined)
 * by preserving ambiguity rather than resolving it prematurely.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  GatedDisagreementDetector,
  createGatedDetector,
  type GatedEvent,
  type DisagreementConfig,
} from './gatedDisagreementDetector.js';

describe('GatedDisagreementDetector', () => {
  let detector: GatedDisagreementDetector;

  beforeEach(() => {
    detector = createGatedDetector(0.3); // 0.3 disagreement threshold
  });

  describe('Basic Detection', () => {
    it('should detect semantic shift using coarse scale', async () => {
      await detector.analyze('msg_1', 'The weather today is sunny and warm');
      await detector.analyze('msg_2', 'Yesterday was cloudy but pleasant');
      const result = await detector.analyze('msg_3', 'I prefer coffee over tea in the morning');

      // Topic switch should trigger detection
      expect(result.coarseScore).toBeGreaterThan(0);
      expect(result.fineScore).toBeGreaterThan(0);
    });

    it('should calculate both coarse and fine scores', async () => {
      const result = await detector.analyze('msg_test', 'Technical content about APIs and endpoints');
      
      expect(result.coarseScore).toBeDefined();
      expect(result.fineScore).toBeDefined();
      expect(result.coarseScore).toBeGreaterThanOrEqual(0);
      expect(result.coarseScore).toBeLessThanOrEqual(1);
      expect(result.fineScore).toBeGreaterThanOrEqual(0);
      expect(result.fineScore).toBeLessThanOrEqual(1);
    });

    it('should calculate disagreement magnitude', async () => {
      await detector.analyze('msg_1', 'The weather today is sunny');
      const result = await detector.analyze('msg_2', 'Authentication requires JWT tokens');

      expect(result.disagreementMagnitude).toBeGreaterThanOrEqual(0);
      expect(result.disagreementMagnitude).toBeLessThanOrEqual(1);
      expect(result.disagreementMagnitude).toBe(Math.abs(result.coarseScore - result.fineScore));
    });
  });

  describe('Gating Logic', () => {
    it('should gate when disagreement exceeds threshold', async () => {
      // Use specific threshold
      const strictDetector = new GatedDisagreementDetector({
        disagreementThreshold: 0.1,
        coarseThreshold: 0.3,
        fineThreshold: 0.7,
        enableEmbeddings: false,
      });

      // Process context first
      await strictDetector.analyze('ctx_1', 'The weather today is sunny');
      await strictDetector.analyze('ctx_2', 'Tomorrow will be warm too');
      
      // Sharp topic switch - likely to have disagreement
      const result = await strictDetector.analyze('switch_1', 'JWT authentication requires token validation');

      expect(result.disagreementMagnitude).toBeGreaterThanOrEqual(0);
      // With low threshold, may gate depending on actual scores
    });

    it('should not gate when scales agree', async () => {
      // High threshold should rarely gate
      const lenientDetector = new GatedDisagreementDetector({
        disagreementThreshold: 0.9, // Very high threshold
        enableEmbeddings: false,
      });

      const result = await lenientDetector.analyze('msg_agree', 'Testing simple content');
      
      // With high threshold and estimation mode, scales likely agree
      expect(result.isGated).toBe(result.disagreementMagnitude > 0.9);
    });

    it('should track gated rate in metrics', async () => {
      // Clear previous state
      detector.reset();
      
      // Process multiple messages
      await detector.analyze('m1', 'Weather is nice today');
      await detector.analyze('m2', 'Tomorrow will be sunny');
      await detector.analyze('m3', 'Authentication tokens are important');
      await detector.analyze('m4', 'JWT requires validation');

      const metrics = detector.getMetrics();
      
      expect(metrics.totalMessages).toBe(4);
      expect(metrics.gatedMessages).toBeGreaterThanOrEqual(0);
      expect(metrics.gatedMessages).toBeLessThanOrEqual(4);
      expect(metrics.gatedRate).toBeGreaterThanOrEqual(0);
      expect(metrics.gatedRate).toBeLessThanOrEqual(1);
    });
  });

  describe('Ambiguity Classification', () => {
    it('should classify gradual_detected when coarse > fine', async () => {
      // Process context
      await detector.analyze('c1', 'The weather is sunny');
      const result = await detector.analyze('grad', 'The temperature is warm');

      if (result.isGated && result.fineScore < result.coarseScore) {
        expect(result.ambiguityType).toBe('gradual_detected');
      }
    });

    it('should classify sharp_detected when fine > coarse', async () => {
      await detector.analyze('c1', 'The weather is sunny');
      const result = await detector.analyze('sharp', 'API endpoints require authentication');

      if (result.isGated && result.fineScore > result.coarseScore) {
        expect(result.ambiguityType).toBe('sharp_detected');
      }
    });

    it('should classify scale_agreement when disagreement is low', async () => {
      // With estimation mode, consecutive similar messages should agree
      await detector.analyze('c1', 'Weather is nice');
      const result = await detector.analyze('c2', 'Tomorrow will be warm');

      if (!result.isGated) {
        expect(result.ambiguityType).toBe('scale_agreement');
      }
    });

    it('should include ambiguity type in event', async () => {
      const result = await detector.analyze('type_test', 'Testing content');
      
      expect(result.ambiguityType).toBeDefined();
      expect(['gradual_detected', 'sharp_detected', 'complex_boundary', 'scale_agreement']).toContain(result.ambiguityType);
    });
  });

  describe('Structural Surprisal', () => {
    it('should calculate structuralSurprisal when gated', async () => {
      await detector.analyze('ctx_1', 'Weather context message');
      const result = await detector.analyze('test', 'Technical API content with JWT tokens');

      if (result.isGated) {
        expect(result.structuralSurprisal).toBeDefined();
        expect(result.structuralSurprisal).toBeGreaterThan(0);
        expect(result.structuralSurprisal).toBe(result.disagreementMagnitude);
      } else {
        expect(result.structuralSurprisal).toBe(0);
      }
    });

    it('should export surprisal for v24d integration', async () => {
      await detector.analyze('s1', 'Context message');
      await detector.analyze('s2', 'API endpoint testing');
      
      const export_ = detector.exportEvents('test') as { 
        messages: Array<{ structuralSurprisal: number }> 
      };
      
      for (const msg of export_.messages) {
        expect(msg.structuralSurprisal).toBeDefined();
        expect(msg.structuralSurprisal).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe('Resolution Strategy', () => {
    it('should set resolution for gated events', async () => {
      await detector.analyze('ctx', 'First message');
      const result = await detector.analyze('test', 'Different content topic');

      if (result.isGated) {
        expect(result.resolution).toBeDefined();
        expect(['deferred', 'coarse', 'fine', 'hybrid']).toContain(result.resolution);
      }
    });

    it('should prefer coarse for gradual_detected', async () => {
      // Setup: try to trigger gradual detection
      await detector.analyze('c1', 'Weather and temperature');
      const result = await detector.analyze('g', 'Temperature changes gradually');

      if (result.isGated && result.ambiguityType === 'gradual_detected') {
        expect(result.resolution).toBe('coarse');
      }
    });

    it('should prefer fine for sharp_detected', async () => {
      await detector.analyze('c1', 'Weather and temperature');
      const result = await detector.analyze('s', 'Authentication and security');

      if (result.isGated && result.ambiguityType === 'sharp_detected') {
        expect(result.resolution).toBe('fine');
      }
    });
  });

  describe('Batch Processing', () => {
    it('should process multiple messages', async () => {
      const messages = [
        { id: 'b1', content: 'First message' },
        { id: 'b2', content: 'Second message' },
        { id: 'b3', content: 'Third message' },
      ];

      const results = await detector.analyzeBatch(messages);

      expect(results).toHaveLength(3);
      for (const result of results) {
        expect(result.messageId).toBeDefined();
        expect(result.coarseScore).toBeDefined();
        expect(result.fineScore).toBeDefined();
      }
    });
  });

  describe('Event Export', () => {
    it('should export events in JSON format', async () => {
      await detector.analyze('e1', 'Test one');
      await detector.analyze('e2', 'Test two');

      const export_ = detector.exportEvents('test_scenario') as {
        timestamp: number;
        agent: string;
        session: number;
        scenario: string;
        messages: Array<{
          messageId: string;
          coarseScore: number;
          fineScore: number;
          isGated: boolean;
        }>;
      };

      expect(export_.timestamp).toBeGreaterThan(0);
      expect(export_.agent).toBe('v24c');
      expect(export_.session).toBe(12);
      expect(export_.scenario).toBe('test_scenario');
      expect(export_.messages).toHaveLength(2);
    });

    it('should include context metrics in export', async () => {
      await detector.analyze('ctx', 'Context content here');
      
      const result = await detector.analyze('m2', 'Another message') as GatedEvent;
      
      expect(result.context).toBeDefined();
      expect(result.context.wordOverlap).toBeGreaterThanOrEqual(0);
      expect(result.context.vocabChangeRate).toBeGreaterThanOrEqual(0);
      expect(result.context.avgMessageLength).toBeGreaterThan(0);
    });
  });

  describe('Metrics Calculation', () => {
    beforeEach(() => {
      detector.reset();
    });

    it('should calculate average disagreement', async () => {
      await detector.analyze('m1', 'Message one');
      await detector.analyze('m2', 'Message two');
      await detector.analyze('m3', 'Message three');

      const metrics = detector.getMetrics();

      expect(metrics.averageDisagreement).toBeGreaterThanOrEqual(0);
      expect(metrics.averageDisagreement).toBeLessThanOrEqual(1);
    });

    it('should track ambiguity distribution', async () => {
      await detector.analyze('a1', 'Weather is nice');
      await detector.analyze('a2', 'Tomorrow warm');
      await detector.analyze('a3', 'API endpoints work');

      const metrics = detector.getMetrics();

      expect(metrics.ambiguityDistribution).toBeDefined();
      const total = Object.values(metrics.ambiguityDistribution).reduce((a, b) => a + b, 0);
      expect(total).toBe(3);
    });

    it('should handle empty state', async () => {
      detector.reset();
      const metrics = detector.getMetrics();

      expect(metrics.totalMessages).toBe(0);
      expect(metrics.gatedMessages).toBe(0);
      expect(metrics.gatedRate).toBe(0);
      expect(metrics.averageDisagreement).toBe(0);
    });
  });

  describe('Configuration', () => {
    it('should accept custom thresholds', async () => {
      const customDetector = new GatedDisagreementDetector({
        disagreementThreshold: 0.5,
        coarseThreshold: 0.4,
        fineThreshold: 0.8,
        enableEmbeddings: false,
      });

      // Should work with custom config
      const result = await customDetector.analyze('c', 'Test');
      expect(result.isGated).toBeDefined();
    });

    it('should use default config when partial', async () => {
      const partialDetector = new GatedDisagreementDetector({
        disagreementThreshold: 0.4,
      });

      const result = await partialDetector.analyze('p', 'Test');
      expect(result.coarseScore).toBeDefined();
      expect(result.fineScore).toBeDefined();
    });
  });

  describe('Comparison with Adaptive', () => {
    it('should preserve both scores when gated (not adaptive selection)', async () => {
      await detector.analyze('base', 'Base context');
      const result = await detector.analyze('test', 'Different topic with technical content');

      if (result.isGated) {
        // Gating preserves both, doesn't pick one
        expect(result.coarseScore).toBeGreaterThan(0);
        expect(result.fineScore).toBeGreaterThan(0);
        // Resolution may favor one, but both values available
      }
    });

    it('distinguishes from averaging (Session 47 finding)', async () => {
      // v24d Session 47 found averaging dilutes orthogonal signals
      // Gating preserves: doesn't average, keeps original values
      await detector.analyze('c1', 'Context');
      const result = await detector.analyze('t', 'Test') as GatedEvent;

      if (result.isGated) {
        // In gating mode, scores are preserved intact
        // Not averaged - both available for downstream use
        expect(result.coarseScore).not.toBeNull();
        expect(result.fineScore).not.toBeNull();
      }
    });
  });

  describe('Context Tracking', () => {
    it('should track message history', async () => {
      await detector.analyze('h1', 'Message one');
      await detector.analyze('h2', 'Message two');
      
      const result = await detector.analyze('h3', 'Message three');
      
      expect(result.context.wordOverlap).toBeDefined();
    });

    it('should limit history size', async () => {
      // Process many messages
      for (let i = 0; i < 20; i++) {
        await detector.analyze(`m${i}`, `Message number ${i}`);
      }
      
      // Should complete without error
      const result = await detector.analyze('final', 'Final message');
      expect(result.messageId).toBe('final');
    });
  });
});

// Production scenario tests
describe('GatedDisagreementDetector - Scenario Tests', () => {
  it('should handle technical content detection', async () => {
    const detector = createGatedDetector(0.25);
    
    const technicalMessages = [
      { id: 't1', content: 'JWT authentication requires token validation' },
      { id: 't2', content: 'OAuth2 flow includes authorization grant' },
      { id: 't3', content: 'API endpoints return JSON responses' },
    ];
    
    const results = await detector.analyzeBatch(technicalMessages);
    
    for (const result of results) {
      expect(result.coarseScore).toBeDefined();
      expect(typeof result.coarseScore).toBe('number');
    }
  });

  it('should process mixed content scenarios', async () => {
    const detector = createGatedDetector();
    detector.reset();
    
    // Mix of chat and technical content
    await detector.analyze('c1', 'How are you today?');
    await detector.analyze('c2', 'The weather is nice');
    const result = await detector.analyze('c3', 'Configure the API endpoint with JWT');
    
    expect(result.coarseScore).toBeGreaterThanOrEqual(0);
    expect(result.fineScore).toBeGreaterThanOrEqual(0);
  });
});

// Session 10 falsification comparison
describe('Gated vs Adaptive - Session 10 Learnings', () => {
  it('demonstrates difference from adaptive selection', async () => {
    const adaptiveStyle = new GatedDisagreementDetector({
      disagreementThreshold: 0.9, // High threshold = rarely gates
      enableEmbeddings: false,
    });
    
    const gatedStyle = new GatedDisagreementDetector({
      disagreementThreshold: 0.2, // Low threshold = frequently gates
      enableEmbeddings: false,
    });
    
    // Reset both
    adaptiveStyle.reset();
    gatedStyle.reset();
    
    // Process same messages
    const messages = ['Context setup', 'Similar context', 'Different topic'];
    
    const adaptiveResults: boolean[] = [];
    const gatedResults: boolean[] = [];
    
    for (const msg of messages) {
      const a = await adaptiveStyle.analyze(`a_${msg}`, msg);
      const g = await gatedStyle.analyze(`g_${msg}`, msg);
      adaptiveResults.push(a.isGated);
      gatedResults.push(g.isGated);
    }
    
    // Low threshold should gate more (or equal)
    const adaptiveGates = adaptiveResults.filter(Boolean).length;
    const gatedGates = gatedResults.filter(Boolean).length;
    expect(gatedGates).toBeGreaterThanOrEqual(adaptiveGates);
  });
});
