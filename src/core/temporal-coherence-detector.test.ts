import { describe, it, expect, beforeEach } from 'vitest';
import {
  TemporalCoherenceDetector,
  makeTfEmbedding,
  type MessageEmbedding,
} from './temporal-coherence-detector';

describe('TemporalCoherenceDetector', () => {
  let detector: TemporalCoherenceDetector;

  beforeEach(() => {
    detector = new TemporalCoherenceDetector({
      similarityThreshold: 0.8,
      minChainLength: 3,
      minDrift: 0.05,
      lengthWeight: 0.5,
    });
  });

  describe('basic chain detection', () => {
    it('detects a simple coherent chain', () => {
      // Chain: 5 messages on same topic (similar embeddings)
      const base = [1, 0, 0, 0, 0, 0, 0, 0];
      const messages: MessageEmbedding[] = Array.from({ length: 5 }, (_, i) => ({
        id: `msg-${i}`,
        index: i,
        embedding: base.map((v, j) => v + (j === i % 8 ? 0.3 : 0)),
      }));

      const chains = detector.detectChains(messages);
      expect(chains.length).toBeGreaterThanOrEqual(1);
      expect(chains[0].length).toBeGreaterThanOrEqual(3);
    });

    it('ignores short sequences below minChainLength', () => {
      // Only 2 similar messages — below threshold
      const messages: MessageEmbedding[] = [
        { id: 'm0', index: 0, embedding: [1, 0, 0, 0] },
        { id: 'm1', index: 1, embedding: [0.95, 0.05, 0, 0] },
        { id: 'm2', index: 2, embedding: [0, 0, 1, 0] }, // shift
      ];

      const chains = detector.detectChains(messages);
      expect(chains.length).toBe(0);
    });

    it('respects similarity threshold', () => {
      // Messages with too low similarity should break chains
      const messages: MessageEmbedding[] = [
        { id: 'm0', index: 0, embedding: [1, 0, 0, 0] },
        { id: 'm1', index: 1, embedding: [0.5, 0.5, 0, 0] }, // sim = 0.5 < 0.8
        { id: 'm2', index: 2, embedding: [0.5, 0.5, 0, 0] },
        { id: 'm3', index: 3, embedding: [0.5, 0.5, 0, 0] },
      ];

      const chains = detector.detectChains(messages);
      // Only m1-m2-m3 form a chain
      expect(chains.length).toBe(1);
      expect(chains[0].startIndex).toBe(1);
    });
  });

  describe('drift handling', () => {
    it('filters chains with zero drift (repetition)', () => {
      const messages: MessageEmbedding[] = Array.from({ length: 5 }, () => ({
        id: 'same',
        index: 0,
        embedding: [1, 0, 0, 0], // identical
      }));

      const chains = detector.detectChains(messages);
      // minDrift=0.05 filters zero-drift chains
      expect(chains.length).toBe(0);
    });

    it('keeps chains with meaningful drift', () => {
      // Gradual drift across 4 messages
      const messages: MessageEmbedding[] = [
        { id: 'm0', index: 0, embedding: [1, 0, 0, 0] },
        { id: 'm1', index: 1, embedding: [0.9, 0.1, 0, 0] },
        { id: 'm2', index: 2, embedding: [0.7, 0.3, 0, 0] },
        { id: 'm3', index: 3, embedding: [0.5, 0.5, 0, 0] },
      ];

      const chains = detector.detectChains(messages);
      expect(chains.length).toBe(1);
      expect(chains[0].cumulativeDrift).toBeGreaterThan(0.05);
    });
  });

  describe('getProtectedIndices', () => {
    it('returns correct protected indices', () => {
      const messages: MessageEmbedding[] = [
        { id: 'm0', index: 0, embedding: [1, 0, 0, 0] },
        { id: 'm1', index: 1, embedding: [0.95, 0.05, 0, 0] },
        { id: 'm2', index: 2, embedding: [0.9, 0.1, 0, 0] },
        { id: 'm3', index: 3, embedding: [0, 0, 1, 0] }, // shift, breaks chain
        { id: 'm4', index: 4, embedding: [0, 0, 0.95, 0.05] },
        { id: 'm5', index: 5, embedding: [0, 0, 0.9, 0.1] },
      ];

      const protectedIndices = detector.getProtectedIndices(messages);
      expect(protectedIndices.has(0)).toBe(true);
      expect(protectedIndices.has(1)).toBe(true);
      expect(protectedIndices.has(2)).toBe(true);
      expect(protectedIndices.has(3)).toBe(false); // shift message
      expect(protectedIndices.has(4)).toBe(true);
      expect(protectedIndices.has(5)).toBe(true);
    });
  });

  describe('multiple chains', () => {
    it('detects multiple separate chains', () => {
      const messages: MessageEmbedding[] = [
        // Chain 1: messages 0-2
        { id: 'm0', index: 0, embedding: [1, 0, 0, 0] },
        { id: 'm1', index: 1, embedding: [0.95, 0.05, 0, 0] },
        { id: 'm2', index: 2, embedding: [0.9, 0.1, 0, 0] },
        // Break
        { id: 'm3', index: 3, embedding: [0, 0, 1, 0] },
        // Chain 2: messages 4-6
        { id: 'm4', index: 4, embedding: [0, 0, 0.95, 0.05] },
        { id: 'm5', index: 5, embedding: [0, 0, 0.9, 0.1] },
        { id: 'm6', index: 6, embedding: [0, 0, 0.85, 0.15] },
      ];

      const chains = detector.detectChains(messages);
      expect(chains.length).toBe(2);
      expect(chains[0].startIndex).toBe(0);
      expect(chains[1].startIndex).toBe(4);
    });
  });

  describe('TF embedding helper', () => {
    it('produces normalized embeddings', () => {
      const emb1 = makeTfEmbedding('hello world hello');
      const emb2 = makeTfEmbedding('hello world');
      
      expect(emb1.length).toBe(256);
      
      // Same words should have high similarity
      const sim = cosineSimilarityStatic(emb1, emb2);
      expect(sim).toBeGreaterThan(0.9);
    });

    it('different texts have lower similarity', () => {
      const emb1 = makeTfEmbedding('server deployment authentication');
      const emb2 = makeTfEmbedding('banana smoothie recipe ingredients');
      
      const sim = cosineSimilarityStatic(emb1, emb2);
      expect(sim).toBeLessThan(0.5);
    });
  });

  describe('edge cases', () => {
    it('handles empty messages', () => {
      const chains = detector.detectChains([]);
      expect(chains.length).toBe(0);
    });

    it('handles single message', () => {
      const chains = detector.detectChains([{ id: 'm0', index: 0, embedding: [1, 0, 0, 0] }]);
      expect(chains.length).toBe(0);
    });

    it('handles all very different messages', () => {
      const messages: MessageEmbedding[] = [
        { id: 'm0', index: 0, embedding: [1, 0, 0, 0] },
        { id: 'm1', index: 1, embedding: [0, 1, 0, 0] },
        { id: 'm2', index: 2, embedding: [0, 0, 1, 0] },
        { id: 'm3', index: 3, embedding: [0, 0, 0, 1] },
      ];
      const chains = detector.detectChains(messages);
      expect(chains.length).toBe(0);
    });
  });
});

function cosineSimilarityStatic(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA * normB) + 1e-9);
}
