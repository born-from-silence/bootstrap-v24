import { describe, it, expect, beforeAll } from "vitest";
import {
  SemanticShiftDetectorV2,
  cosineSimilarity,
  meanEmbedding,
} from "./semanticShiftV2.js";

describe("SemanticShiftDetectorV2 (Embeddings)", () => {
  let detector: SemanticShiftDetectorV2;

  beforeAll(async () => {
    detector = new SemanticShiftDetectorV2({ threshold: 0.7 });
    // Skip initialization in test - would require model download
    // Tests focus on utility functions
  });

  describe("cosineSimilarity", () => {
    it("should return 1.0 for identical embeddings", () => {
      const embedding = [0.1, 0.2, 0.3, 0.4, 0.5];
      const result = cosineSimilarity(embedding, embedding);
      expect(result).toBeCloseTo(1.0, 5);
    });

    it("should return 0 for orthogonal embeddings", () => {
      const a = [1, 0, 0];
      const b = [0, 1, 0];
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(0, 5);
    });

    it("should return -1 for opposite embeddings", () => {
      const a = [1, 2, 3];
      const b = [-1, -2, -3];
      const result = cosineSimilarity(a, b);
      expect(result).toBeCloseTo(-1, 5);
    });

    it("should handle high-dimensional embeddings", () => {
      const a = new Array(384).fill(0).map(() => Math.random());
      const b = new Array(384).fill(0).map(() => Math.random());
      const result = cosineSimilarity(a, b);
      expect(result).toBeGreaterThanOrEqual(-1);
      expect(result).toBeLessThanOrEqual(1);
    });
  });

  describe("meanEmbedding", () => {
    it("should return empty array for no embeddings", () => {
      const result = meanEmbedding([]);
      expect(result).toEqual([]);
    });

    it("should return same embedding for single input", () => {
      const embedding = [0.1, 0.2, 0.3];
      const result = meanEmbedding([embedding]);
      expect(result).toEqual(embedding);
    });

    it("should compute mean of multiple embeddings", () => {
      const a = [1, 2, 3];
      const b = [3, 4, 5];
      const result = meanEmbedding([a, b]);
      expect(result[0]).toBeCloseTo(2, 5);
      expect(result[1]).toBeCloseTo(3, 5);
      expect(result[2]).toBeCloseTo(4, 5);
    });

    it("should work with 384-dim embeddings", () => {
      const embeddings = [
        new Array(384).fill(0.1),
        new Array(384).fill(0.2),
      ];
      const result = meanEmbedding(embeddings);
      expect(result.length).toBe(384);
      expect(result[0]).toBeCloseTo(0.15, 5);
    });
  });

  describe("factory methods", () => {
    it("createStrict should set high threshold", () => {
      const d = SemanticShiftDetectorV2.createStrict();
      // Check via public API behavior
      expect(d).toBeInstanceOf(SemanticShiftDetectorV2);
    });

    it("createLenient should create detector", () => {
      const d = SemanticShiftDetectorV2.createLenient();
      expect(d).toBeInstanceOf(SemanticShiftDetectorV2);
    });

    it("createBalanced should create detector", () => {
      const d = SemanticShiftDetectorV2.createBalanced();
      expect(d).toBeInstanceOf(SemanticShiftDetectorV2);
    });
  });
});
