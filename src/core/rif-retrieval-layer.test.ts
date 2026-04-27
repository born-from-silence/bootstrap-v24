/**
 * RIF Retrieval Layer Tests (S79)
 *
 * Tests for Retrieval-Induced Forgetting integration with token-weighting.
 * Validates: competition selection, strength updates, integration with v24d layer.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  RIFRetrievalLayer,
  type RIFRetrievalConfig,
  DEFAULT_RIF_CONFIG,
  type RetrievableMessage,
  RIFTokenWeightingIntegration,
} from './rif-retrieval-layer.js';

describe('RIFRetrievalLayer', () => {
  let layer: RIFRetrievalLayer;
  let messages: RetrievableMessage[];

  beforeEach(() => {
    layer = new RIFRetrievalLayer();
    messages = [
      { id: 'jwt', content: 'Use JWT for authentication tokens', strength: 1.0 },
      { id: 'session', content: 'Use session cookies for web auth', strength: 0.6 },
      { id: 'oauth', content: 'OAuth for third-party auth', strength: 0.7 },
      { id: 'irrelevant', content: 'Unrelated message about deployment', strength: 0.5 },
    ];
  });

  describe('basic retrieval', () => {
    it('retrieves winner when single match', () => {
      const result = layer.retrieveWithCompetition('JWT token auth', messages);

      expect(result.winner).toBe('jwt');
      expect(result.competitors).toHaveLength(0);
      expect(result.effects.winnerBoosted).toBe(true);
    });

    it('returns empty when no matches', () => {
      const result = layer.retrieveWithCompetition('completely different', messages);

      expect(result.winner).toBe('');
      expect(result.competitors).toHaveLength(0);
      expect(result.effects.winnerBoosted).toBe(false);
    });
  });

  describe('RIF competition', () => {
    it('suppresses competitors on ambiguous query', () => {
      // "auth" should match multiple items
      const result = layer.retrieveWithCompetition('authentication method', messages);

      expect(result.winner).toBeDefined();
      expect(result.competitors.length).toBeGreaterThan(0);
      expect(result.effects.competitorsSuppressed).toBeGreaterThan(0);
    });

    it('applies strength boost to winner', () => {
      const before = layer.getStrength('jwt');
      expect(before?.strength).toBeUndefined(); // Not initialized yet

      layer.retrieveWithCompetition('JWT', messages);

      const after = layer.getStrength('jwt');
      // Initial 1.0 + Hebbian 0.1 + RIF boost 0.2 = 1.3 capped at 1.0
      expect(after?.strength).toBe(1.0);
    });

    it('reduces strength of competitors', () => {
      const result = layer.retrieveWithCompetition('authentication', messages);

      // Competitors should be suppressed
      for (const compId of result.competitors) {
        const compStrength = layer.getStrength(compId);
        expect(compStrength!.strength).toBeLessThanOrEqual(0.8); // Suppressed by 0.8 factor
      }
    });
  });

  describe('configuration', () => {
    it('respects custom suppression factor', () => {
      const customLayer = new RIFRetrievalLayer(undefined, {
        suppressionFactor: 0.5,
        similarityThreshold: 0.3,
      });

      // Initialize competitor with known strength
      customLayer['strengthScorer'].initializeMessage('session', 1.0);

      const result = customLayer.retrieveWithCompetition('auth', [
        { id: 'jwt', content: 'JWT auth', strength: 1.0 },
        { id: 'session', content: 'Session auth', strength: 1.0 },
      ]);

      // Check if session was suppressed with 0.5 factor
      if (result.competitors.includes('session')) {
        const sessionStrength = customLayer.getStrength('session');
        expect(sessionStrength!.strength).toBeCloseTo(0.5, 1); // 1.0 * 0.5
      }
    });

    it('respects maxDepth for suppression', () => {
      const customLayer = new RIFRetrievalLayer(undefined, {
        maxDepth: 1,
        similarityThreshold: 0.3,
      });

      // Add many similar messages
      const manyMessages = [
        { id: 'winner', content: 'Authentication with JWT', strength: 1.0 },
        { id: 'comp1', content: 'Auth method A', strength: 1.0 },
        { id: 'comp2', content: 'Auth method B', strength: 1.0 },
        { id: 'comp3', content: 'Auth method C', strength: 1.0 },
      ];

      const result = customLayer.retrieveWithCompetition('auth', manyMessages);
      expect(result.competitors.length).toBeLessThanOrEqual(1);
    });
  });

  describe('integration', () => {
    it('returns similarity scores for all candidates', () => {
      const result = layer.retrieveWithCompetition('JWT authentication', messages);

      expect(result.similarities.size).toBe(4);
      expect(result.similarities.has('jwt')).toBe(true);
      expect(result.similarities.has('session')).toBe(true);
    });

    it('tracks retrieval count', () => {
      expect(layer.getStats().retrievalCount).toBe(0);

      layer.retrieveWithCompetition('test', messages);
      expect(layer.getStats().retrievalCount).toBe(1);

      layer.retrieveWithCompetition('another', messages);
      expect(layer.getStats().retrievalCount).toBe(2);
    });
  });
});

describe('RIFTokenWeightingIntegration', () => {
  it('returns strength updates for v24d consumption', () => {
    const integration = new RIFTokenWeightingIntegration();

    const msgs: RetrievableMessage[] = [
      { id: 'jwt', content: 'JWT auth' },
      { id: 'session', content: 'Session auth' },
    ];

    const result = integration.retrieveAndUpdateWeights('auth', msgs);

    expect(result.winner).toBeDefined();
    expect(result.suppressed.length).toBeGreaterThan(0);
    expect(result.strengthUpdates.size).toBeGreaterThan(0);
    expect(result.strengthUpdates.has(result.winner)).toBe(true);
  });
});
