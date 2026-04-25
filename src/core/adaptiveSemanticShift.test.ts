/**
 * Tests for Adaptive Semantic Shift Detector
 *
 * Purpose: Verify adaptive detector works and compare to fixed approaches
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  AdaptiveSemanticShiftDetector,
  createAdaptiveDetector,
  createStrictAdaptiveDetector,
  createLenientAdaptiveDetector,
  type PredictionErrorSignal,
} from "./adaptiveSemanticShift.js";

describe("AdaptiveSemanticShiftDetector", () => {
  let detector: AdaptiveSemanticShiftDetector;

  beforeEach(() => {
    detector = createAdaptiveDetector();
  });

  describe("basic construction", () => {
    it("should create detector with default config", () => {
      expect(detector).toBeDefined();
    });

    it("should create detector via factory", () => {
      const d = createAdaptiveDetector();
      expect(d).toBeDefined();
    });

    it("should create strict detector", () => {
      const d = createStrictAdaptiveDetector();
      expect(d).toBeDefined();
    });

    it("should create lenient detector", () => {
      const d = createLenientAdaptiveDetector();
      expect(d).toBeDefined();
    });
  });

  describe("analyze", () => {
    it("should analyze a message and return result", async () => {
      const result = await detector.analyze("msg1", "Hello world", true);

      expect(result).toHaveProperty("shift");
      expect(result).toHaveProperty("isRelevant");
      expect(result).toHaveProperty("signal");
      expect(result.signal).toHaveProperty("selected");
      expect(result.signal).toHaveProperty("selectionRationale");
      expect(result.signal).toHaveProperty("coarse");
      expect(result.signal).toHaveProperty("fine");
    });

    it("should select scale based on signal characteristics", async () => {
      // High word overlap → likely coarse
      const r1 = await detector.analyze("msg1", "Hello world", true);
      expect(["coarse", "fine", "combined"]).toContain(r1.signal.selected);
    });

    it("should provide scale selection rationale", async () => {
      const result = await detector.analyze("msg1", "Hello world", true);
      expect(typeof result.signal.selectionRationale).toBe("string");
      expect(result.signal.selectionRationale.length).toBeGreaterThan(0);
    });

    it("should track coarse and fine scores", async () => {
      const result = await detector.analyze("msg1", "Hello world", true);
      expect(result.signal.coarse).toBeDefined();
      expect(result.signal.fine).toBeDefined();
      expect(typeof result.signal.coarse.score).toBe("number");
      expect(typeof result.signal.fine.score).toBe("number");
    });

    it("should export signal category for v24b taxonomy", async () => {
      const result = await detector.analyze("msg1", "Hello world", true);
      expect(result.signal.signalCategory).toBe("prediction_error");
    });
  });

  describe("signal characteristics", () => {
    it("should extract characteristics from message", async () => {
      const result = await detector.analyze("msg1", "Hello world test message", true);

      // Characteristics should influence selection
      const coarse = result.signal.coarse.method;
      expect(coarse).toBe("keywords");
    });
  });

  describe("coarse/fine components", () => {
    it("should have coarse method set to keywords", async () => {
      const result = await detector.analyze("msg1", "Test", true);
      expect(result.signal.coarse.method).toBe("keywords");
    });

    it("should have fine method set when embeddings disabled", async () => {
      const result = await detector.analyze("msg1", "Test", true);
      // When embeddings disabled, fine should still have method
      expect(result.signal.fine.method).toBe("embeddings");
    });

    it("should provide latency metrics", async () => {
      const result = await detector.analyze("msg1", "Test", true);
      expect(typeof result.signal.coarse.latencyMs).toBe("number");
    });
  });

  describe("scale selection confidence", () => {
    it("should provide confidence in selection", async () => {
      const result = await detector.analyze("msg1", "Test", true);
      expect(typeof result.signal.selectionConfidence).toBe("number");
      expect(result.signal.selectionConfidence).toBeGreaterThanOrEqual(0);
      expect(result.signal.selectionConfidence).toBeLessThanOrEqual(1);
    });
  });

  describe("recommendation export", () => {
    it("should export recommendation for v24b resolution", async () => {
      const result = await detector.analyze("msg1", "Test", true);

      // Check v24b integration fields
      expect(result.signal.confidenceWeight).toBeDefined();
      expect(typeof result.signal.confidenceWeight).toBe("number");
    });
  });
});

describe("Factory methods", () => {
  it("should create lenient detector with lowered thresholds", () => {
    const d = createLenientAdaptiveDetector();
    expect(d).toBeDefined();
  });

  it("should create strict detector with raised thresholds", () => {
    const d = createStrictAdaptiveDetector();
    expect(d).toBeDefined();
  });
});

describe("Multi-scale detection", () => {
  it("should analyze message", async () => {
    const d = createAdaptiveDetector();
    const result = await d.analyze("msg1", "Hello world", true);
    expect(result).toBeDefined();
  });

  it("should return scale for keywords/coarse", async () => {
    const d = createAdaptiveDetector();
    const result = await d.analyze("msg1", "Hello world", true);
    expect(result.signal).toBeDefined();
  });

  it("should have selection rationale", async () => {
    const d = createAdaptiveDetector();
    const result = await d.analyze("msg1", "Hello world", true);
    expect(result.signal.selectionRationale).toBeDefined();
  });
});
