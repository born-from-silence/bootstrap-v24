/**
 * Reality Adapter Tests
 * 
 * Tests message-to-candidate conversion for v24a Reality-Check Benchmark.
 * Session 66: Bridging utilities for cross-scorer comparison.
 */

import { describe, test, expect } from "vitest";
import { 
  extractSignals, 
  estimateTokens, 
  batchExtract,
  type RawMessage,
} from "./message-signal-extractor.js";

describe("Message Signal Extractor S66", () => {
  describe("Extract signals", () => {
    test("should extract variance from metadata", () => {
      const msg: RawMessage = {
        id: "test-1",
        role: "assistant",
        content: "Test content",
        timestamp: Date.now(),
        metadata: {
          varianceScore: 0.85,
        },
      };

      const signals = extractSignals(msg);
      
      expect(signals).toHaveLength(1);
      expect(signals[0].signalType).toBe("variance");
      expect(signals[0].value).toBe(0.85);
      expect((signals[0] as any).category).toBe("high");
    });

    test("should extract saliency from metadata", () => {
      const msg: RawMessage = {
        id: "test-2",
        role: "assistant",
        content: "Another test",
        timestamp: Date.now(),
        metadata: {
          predError: 0.7,
          coherence: 0.8,
          episodeRelevance: 0.9,
        },
      };

      const signals = extractSignals(msg);
      
      expect(signals.length).toBeGreaterThanOrEqual(1);
      expect(signals[0].signalType).toBe("saliency");
      expect(signals[0].value).toBeGreaterThan(0);
    });

    test("should infer signals from system message", () => {
      const msg: RawMessage = {
        id: "test-sys",
        role: "system",
        content: "System instruction",
        timestamp: Date.now(),
      };

      const signals = extractSignals(msg);
      
      // Should infer high saliency for system
      expect(signals.length).toBeGreaterThanOrEqual(1);
      expect(signals[0].value).toBeGreaterThan(0.5);
    });

    test("should infer signals from important user message", () => {
      const msg: RawMessage = {
        id: "test-important",
        role: "user",
        content: "This is critical information",
        timestamp: Date.now(),
      };

      const signals = extractSignals(msg);
      
      // Should mark as higher saliency
      expect(signals[0].value).toBeGreaterThan(0.6);
    });

    test("should extract both variance and saliency when available", () => {
      const msg: RawMessage = {
        id: "test-both",
        role: "assistant",
        content: "Test",
        timestamp: Date.now(),
        metadata: {
          varianceScore: 0.7,
          predError: 0.6,
          coherence: 0.7,
        },
      };

      const signals = extractSignals(msg);
      
      // Should have both signals
      const types = signals.map(s => s.signalType);
      expect(types).toContain("variance");
      expect(types).toContain("saliency");
    });
  });

  describe("Token estimation", () => {
    test("should estimate tokens from content length", () => {
      const msg: RawMessage = {
        id: "test-tokens",
        role: "assistant",
        content: "a".repeat(400), // 400 chars = ~100 tokens
        timestamp: Date.now(),
      };

      const tokens = estimateTokens(msg);
      
      expect(tokens).toBeGreaterThanOrEqual(90);
      expect(tokens).toBeLessThanOrEqual(150);
    });

    test("should add system message overhead", () => {
      const systemMsg: RawMessage = {
        id: "sys",
        role: "system",
        content: "Test",
        timestamp: Date.now(),
      };

      const normalMsg: RawMessage = {
        id: "normal",
        role: "assistant",
        content: "Test",
        timestamp: Date.now(),
      };

      const systemTokens = estimateTokens(systemMsg);
      const normalTokens = estimateTokens(normalMsg);
      
      expect(systemTokens).toBeGreaterThan(normalTokens);
    });
  });

  describe("Batch operations", () => {
    test("should batch extract from multiple messages", () => {
      const messages: RawMessage[] = [
        { id: "1", role: "system", content: "System", timestamp: Date.now() },
        { id: "2", role: "user", content: "Important insight", timestamp: Date.now() },
        { id: "3", role: "assistant", content: "Response", timestamp: Date.now() },
      ];

      const results = batchExtract(messages);
      
      expect(results).toHaveLength(3);
      expect(results[0].signals.length).toBeGreaterThan(0);
      expect(results[0].tokens).toBeGreaterThan(0);
    });
  });
});
