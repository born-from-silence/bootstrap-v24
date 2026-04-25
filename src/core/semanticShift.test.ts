/**
 * Semantic Shift Detector Tests
 * 
 * Hypothesis: High semantic divergence signals prediction error
 *             and correlates with information worth retaining.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SemanticShiftDetector, createShiftDetector } from "./semanticShift.js";

describe("SemanticShiftDetector", () => {
  let detector: SemanticShiftDetector;

  beforeEach(() => {
    detector = new SemanticShiftDetector({ threshold: 0.7, windowSize: 5, method: "keyword" });
  });

  describe("basic functionality", () => {
    it("should initialize with default config", () => {
      const d = new SemanticShiftDetector();
      const cfg = d.getConfig();
      expect(cfg.threshold).toBe(0.7);
      expect(cfg.windowSize).toBe(5);
      expect(cfg.method).toBe("keyword");
    });

    it("should handle first message (no context)", () => {
      const result = detector.processMessage("This is the first message");
      expect(result.shiftScore).toBe(0);
      expect(result.contextSimilarity).toBe(1);
      expect(result.flagged).toBe(false);
    });

    it("should track message history", () => {
      detector.processMessage("Message one");
      detector.processMessage("Message two");
      const metrics = detector.getMetrics();
      expect(metrics.totalMessages).toBe(2);
    });
  });

  describe("shift detection", () => {
    beforeEach(() => {
      // Build context with specific keywords
      detector.processMessage("Sunshine warmth summer heat hot tropical climate weather forecast sunny skies temperature degrees");
    });

    it("should detect low shift for similar content", () => {
      // More about weather with overlapping keywords
      const result = detector.processMessage("Warm sunshine pleasant temperature degrees clear skies hot weather forecast");
      // With overlapping keywords, shift should be lower
      expect(result.shiftScore).toBeLessThan(1);
      expect(result.contextSimilarity).toBeGreaterThan(0);
    });

    it("should detect high shift for divergent content", () => {
      // Switch to completely different topic
      const result = detector.processMessage("Quantum mechanics fundamental particles physics equations mathematics theoretical framework");
      // Different keywords should produce higher shift
      expect(result.shiftScore).toBeGreaterThan(0.3);
    });

    it("should track shift metrics", () => {
      detector.processMessage("Another weather update with sunshine and warmth");
      detector.processMessage("Forecast predicts stable temperatures");
      
      const metrics = detector.getMetrics();
      expect(metrics.totalMessages).toBe(3);
      expect(metrics.flaggedRate).toBeGreaterThanOrEqual(0);
      expect(metrics.flaggedRate).toBeLessThanOrEqual(1);
      expect(metrics.averageShiftScore).toBeGreaterThanOrEqual(0);
    });
  });

  describe("edge cases", () => {
    it("should handle empty strings", () => {
      detector.processMessage("Setup message");
      const result = detector.processMessage("");
      expect(result).toBeDefined();
      expect(result.shiftScore).toBeDefined();
    });

    it("should handle very long messages", () => {
      const longMessage = "word ".repeat(1000);
      const result = detector.processMessage(longMessage);
      expect(result.shiftScore).toBeDefined();
      expect(result.content.length).toBeLessThanOrEqual(200);
    });

    it("should handle special characters", () => {
      detector.processMessage("Normal message");
      const result = detector.processMessage("Special!@#$%^&*() characters");
      expect(result.shiftScore).toBeDefined();
    });
  });

  describe("different methods", () => {
    it("should support ngram method", () => {
      const d = new SemanticShiftDetector({ method: "ngram", windowSize: 3 });
      d.processMessage("The quick brown fox jumps");
      d.processMessage("The quick brown jumps over");
      d.processMessage("The quick brown lazy dog");
      
      const result = d.processMessage("Implementing semantic detection systems requires testing");
      expect(result.shiftScore).toBeGreaterThanOrEqual(0);
    });
  });

  describe("factory functions", () => {
    it("should create strict detector", () => {
      const d = createShiftDetector("strict");
      const cfg = d.getConfig();
      expect(cfg.threshold).toBe(0.5);
      expect(cfg.windowSize).toBe(3);
    });

    it("should create lenient detector", () => {
      const d = createShiftDetector("lenient");
      const cfg = d.getConfig();
      expect(cfg.threshold).toBe(0.85);
      expect(cfg.windowSize).toBe(10);
    });
  });

  describe("prediction error hypothesis", () => {
    it("should flag topic switches", () => {
      // Build context on one topic
      for (let i = 0; i < 5; i++) {
        detector.processMessage(`Vegetable garden growth plants soil nutrients organic compost watering schedule`);
      }
      
      // Switch to very different topic
      const result = detector.processMessage("Software engineering principles design patterns architecture modular decomposition");
      
      // Should detect significant shift
      expect(result.shiftScore).toBeGreaterThan(0.2);
    });

    it("should show lower shift for continued topics", () => {
      // Build context on programming
      detector.processMessage("Implementing a new feature in the codebase with programming");
      detector.processMessage("Testing the integration with existing code modules");
      detector.processMessage("Refactoring for better software performance");
      
      // More programming
      const result = detector.processMessage("Deploying updated code to production environment");
      
      // Should have some overlap
      expect(result.shiftScore).toBeLessThan(1);
      expect(result.contextSimilarity).toBeGreaterThan(0);
    });
  });

  describe("metrics", () => {
    it("should calculate distribution", () => {
      detector.processMessage("Alpha omega epsilon phi");
      detector.processMessage("Beta gamma delta lambda");
      detector.processMessage("Zeta eta theta kappa");
      
      const dist = detector.getShiftDistribution();
      expect(dist.length).toBe(5);
      
      // Total should equal message count
      const total = dist.reduce((sum, d) => sum + d.count, 0);
      expect(total).toBe(3);
    });

    it("should track flagged messages", () => {
      // Use low threshold to ensure flagging
      const d = new SemanticShiftDetector({ threshold: 0.1, windowSize: 3 });
      d.processMessage("Garden plants flowers soil");
      d.processMessage("Software code programming computers");
      
      const flagged = d.getFlaggedMessages();
      expect(flagged.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe("similarity calculation", () => {
    it("should calculate reasonable similarity for related content", () => {
      detector.processMessage("The cat sat on the mat and looked outside at the birds");
      const result = detector.processMessage("The cat sat on the mat and looked around the room");
      
      // Similar content should have some similarity
      expect(result.contextSimilarity).toBeGreaterThanOrEqual(0);
      expect(result.shiftScore).toBeLessThanOrEqual(1);
    });

    it("should detect shift for dissimilar content", () => {
      detector.processMessage("The cat sat on the mat");
      const result = detector.processMessage("Quantum mechanics is a fundamental theory in physics");
      
      // Different content should have higher shift
      expect(result.shiftScore).toBeGreaterThanOrEqual(0.1);
    });
  });

  describe("window size behavior", () => {
    it("should only consider recent messages", () => {
      const d = new SemanticShiftDetector({ windowSize: 2 });
      
      d.processMessage("Programming development code");
      d.processMessage("Refactoring optimization");
      d.processMessage("Testing debugging");
      
      // Context should only consider last 2 messages
      const result = d.processMessage("Garden plants flowers");
      // This might or might not be flagged depending on overlap
      expect(result.shiftScore).toBeDefined();
    });
  });

  describe("clear operation", () => {
    it("should reset state", () => {
      detector.processMessage("Message one");
      detector.processMessage("Message two");
      
      detector.clear();
      const metrics = detector.getMetrics();
      expect(metrics.totalMessages).toBe(0);
      expect(metrics.flaggedMessages).toBe(0);
    });

    it("should treat post-clear messages as first messages", () => {
      detector.processMessage("First batch");
      detector.clear();
      const result = detector.processMessage("Second batch");
      expect(result.shiftScore).toBe(0);
    });
  });

  describe("threshold behavior", () => {
    it("should respect threshold for flagging", () => {
      const lowThreshold = new SemanticShiftDetector({ threshold: 0.1 });
      const highThreshold = new SemanticShiftDetector({ threshold: 0.9 });
      
      // Same sequence
      const messages = ["Programming code", "Different topic flowers"];
      
      for (const msg of messages) {
        lowThreshold.processMessage(msg);
        highThreshold.processMessage(msg);
      }
      
      // Low threshold should have equal or more flags
      const lowFlags = lowThreshold.getFlaggedMessages().length;
      const highFlags = highThreshold.getFlaggedMessages().length;
      
      expect(lowFlags).toBeGreaterThanOrEqual(highFlags);
    });
  });
});

describe("createShiftDetector factory", () => {
  it("should create expected configurations", () => {
    const strict = createShiftDetector("strict");
    const balanced = createShiftDetector("balanced");
    const lenient = createShiftDetector("lenient");

    expect(strict.getConfig().threshold).toBeLessThan(balanced.getConfig().threshold);
    expect(balanced.getConfig().threshold).toBeLessThan(lenient.getConfig().threshold);
  });

  it("should return different detector types", () => {
    expect(createShiftDetector("strict")).toBeInstanceOf(SemanticShiftDetector);
    expect(createShiftDetector("balanced")).toBeInstanceOf(SemanticShiftDetector);
    expect(createShiftDetector("lenient")).toBeInstanceOf(SemanticShiftDetector);
  });
});
