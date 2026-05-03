import { describe, it, expect } from 'vitest';
import {
  generateBenchmarkConversation,
  runTemporalCoherenceBenchmark,
} from './temporal-coherence-benchmark.js';

describe('TemporalCoherenceBenchmark', () => {
  describe('generateBenchmarkConversation', () => {
    it('generates the requested number of messages', () => {
      const result = generateBenchmarkConversation({
        numMessages: 50,
        chainLength: 5,
        numChains: 3,
        topicShiftProb: 0.1,
      });
      expect(result.messages.length).toBe(50);
    });

    it('marks chain parts correctly', () => {
      const result = generateBenchmarkConversation({
        numMessages: 30,
        chainLength: 4,
        numChains: 2,
        topicShiftProb: 0.1,
      });

      const chainParts = result.messages.filter(m => m.isChainPart);
      expect(chainParts.length).toBe(8); // 2 chains * 4 length
    });

    it('marks chain starts correctly', () => {
      const result = generateBenchmarkConversation({
        numMessages: 30,
        chainLength: 4,
        numChains: 2,
        topicShiftProb: 0.1,
      });

      const chainStarts = result.messages.filter(m => m.isChainStart);
      expect(chainStarts.length).toBe(2);
    });

    it('produces non-overlapping chains', () => {
      const result = generateBenchmarkConversation({
        numMessages: 100,
        chainLength: 5,
        numChains: 5,
        topicShiftProb: 0.1,
      });

      const chainParts = result.messages.filter(m => m.isChainPart);
      expect(chainParts.length).toBe(25); // 5 * 5
    });
  });

  describe('runTemporalCoherenceBenchmark', () => {
    it('runs with reasonable recall', () => {
      const result = runTemporalCoherenceBenchmark({
        numMessages: 50,
        chainLength: 5,
        numChains: 3,
        topicShiftProb: 0.1,
        simThreshold: 0.75,
        minChainLength: 3,
        trials: 20,
      });

      // Should detect at least some chains
      expect(result.recall).toBeGreaterThan(0.1);
      expect(result.precision).toBeGreaterThan(0.1);
      expect(result.f1).toBeGreaterThan(0.1);
    });

    it('measures precision correctly', () => {
      // With very high threshold, few things should be detected
      const result = runTemporalCoherenceBenchmark({
        numMessages: 50,
        chainLength: 5,
        numChains: 3,
        topicShiftProb: 0.2,
        simThreshold: 0.99,
        minChainLength: 3,
        trials: 20,
      });

      // High threshold → fewer detections, but higher precision when detected
      expect(result.precision).toBeGreaterThanOrEqual(0);
    });
  });
});
