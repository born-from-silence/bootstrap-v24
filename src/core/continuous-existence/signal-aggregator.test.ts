/**
 * Signal Aggregator Tests
 *
 * Validates SignalAggregator functionality
 */

import { describe, it, expect } from 'vitest';
import {
  SignalAggregator,
  DEFAULT_AGGREGATION_CONFIG,
  type ConfidenceSignals,
} from './signal-aggregator.js';

describe('SignalAggregator', () => {
  it('should create aggregator with default config', () => {
    const aggregator = new SignalAggregator();
    expect(aggregator).toBeDefined();
  });

  it('should calculate expectedInfluence with strong signals', () => {
    const aggregator = new SignalAggregator();

    const strongSignal: ConfidenceSignals = {
      patternMatchQuality: 0.95,
      semanticCoherence: 0.9,
      contextSupport: 0.85,
      conceptSalience: 0.8,
    };

    const episode = {
      decisions: [{ text: 'Use JWT', importance: 0.9 }],
      insights: [{ text: 'JWT enables stateless auth', novelty: 0.8 }],
      constraints: [{ text: 'Tokens expire in 24h', type: 'technical' }],
      conceptRelations: new Map([
        ['jwt', [{
          type: 'enables',
          source: 'jwt',
          target: 'auth',
          confidence: 0.9,
          signals: strongSignal,
        }]],
      ]),
    };

    const result = aggregator.calculateExpectedInfluence(episode);

    expect(result.expectedInfluence).toBeGreaterThan(0.3);
    expect(result.expectedInfluence).toBeLessThanOrEqual(0.9);
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('should fallback to heuristic when no signals', () => {
    const aggregator = new SignalAggregator();

    const episode = {
      decisions: [{ text: 'Decision 1' }],
      insights: [{ text: 'Insight 1' }],
      constraints: [],
    };

    const result = aggregator.calculateExpectedInfluence(episode);

    expect(result.expectedInfluence).toBeGreaterThanOrEqual(0.3);
    expect(result.expectedInfluence).toBeLessThanOrEqual(0.9);
    expect(result.confidence).toBeLessThan(0.5);
  });

  it('should produce different scores for different signal strengths', () => {
    const aggregator = new SignalAggregator();

    const strongSignal: ConfidenceSignals = {
      patternMatchQuality: 0.95,
      semanticCoherence: 0.9,
      contextSupport: 0.85,
      conceptSalience: 0.8,
    };

    const weakSignal: ConfidenceSignals = {
      patternMatchQuality: 0.5,
      semanticCoherence: 0.4,
      contextSupport: 0.45,
      conceptSalience: 0.3,
    };

    const strongEpisode = {
      decisions: [{ text: 'High' }],
      insights: [],
      constraints: [],
      conceptRelations: new Map([
        ['strong', [{
          type: 'enables',
          source: 'strong',
          target: 'target',
          confidence: 0.9,
          signals: strongSignal,
        }]],
      ]),
    };

    const weakEpisode = {
      decisions: [{ text: 'Low' }],
      insights: [],
      constraints: [],
      conceptRelations: new Map([
        ['weak', [{
          type: 'enables',
          source: 'weak',
          target: 'target',
          confidence: 0.9,
          signals: weakSignal,
        }]],
      ]),
    };

    const strongResult = aggregator.calculateExpectedInfluence(strongEpisode);
    const weakResult = aggregator.calculateExpectedInfluence(weakEpisode);

    expect(strongResult.expectedInfluence).toBeGreaterThan(weakResult.expectedInfluence);
  });

  it('should produce meaningful signal breakdown', () => {
    const aggregator = new SignalAggregator();

    const signal: ConfidenceSignals = {
      patternMatchQuality: 1.0,
      semanticCoherence: 0.5,
      contextSupport: 0.5,
      conceptSalience: 0.5,
    };

    const episode = {
      decisions: [],
      insights: [],
      constraints: [],
      conceptRelations: new Map([
        ['c', [{
          type: 'enables',
          source: 'c',
          target: 't',
          confidence: 0.9,
          signals: signal,
        }]],
      ]),
    };

    const result = aggregator.calculateExpectedInfluence(episode);

    const { patternWeight, semanticWeight, contextWeight, salienceWeight } = result.signalBreakdown;
    expect(patternWeight + semanticWeight + contextWeight + salienceWeight).toBe(1.0);
  });
});
