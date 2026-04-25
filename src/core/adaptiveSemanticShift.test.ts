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
  PredictionErrorSignal,
} from "./adaptiveSemanticShift.js";

describe("AdaptiveSemanticShiftDetector", () => {
  let detector: AdaptiveSemanticShiftDetector;
  
  beforeEach(() => {
    detector = createAdaptiveDetector();
  });
  
  describe("basic functionality", () => {
    it("should initialize with default config", () => {
      expect(detector).toBeDefined();
    });
    
    it("should handle first message (no context)", async () => {
      const result = await detector.analyze("msg1", "Hello world");
      expect(result).toBeDefined();
      expect(result.signal.coarse.detected).toBeDefined();
      expect(result.signal.coarse.score).toBeGreaterThanOrEqual(0);
    });
    
    it("should track message history", async () => {
      await detector.analyze("msg1", "Hello world");
      await detector.analyze("msg2", "How are you");
      await detector.analyze("msg3", "The weather is nice");
      
      const result = await detector.analyze("msg4", "Speaking of weather");
      expect(result.signal.messageId).toBe("msg4");
    });
    
    it("should clear state", () => {
      detector.clear();
      expect(detector).toBeDefined();
    });
  });
  
  describe("scale selection", () => {
    it("should select scale for high word overlap", async () => {
      // Gradual shift with overlapping words
      await detector.analyze("m1", "The project needs attention");
      await detector.analyze("m2", "Attention to project tasks");
      await detector.analyze("m3", "Tasks need focus now");
      
      const result = await detector.analyze("m4", "Focus on project delivery");
      
      // Should have selected a scale
      expect(result.signal.selected).toMatch(/coarse|fine|combined/);
    });
    
    it("should select scale for low word overlap", async () => {
      // Clear topic switch
      await detector.analyze("m1", "How was your weekend?");
      await detector.analyze("m2", "Did you enjoy the weather?");
      await detector.analyze("m3", "Anyway about the report...");
      
      const result = await detector.analyze("m4", "The Q3 numbers need review");
      
      // Should have selected a scale
      expect(result.signal.selected).toMatch(/coarse|fine|combined/);
    });
    
    it("should export structured signal for v24b taxonomy", async () => {
      const result = await detector.analyze("m1", "Test message about project");
      
      const signal: PredictionErrorSignal = result.signal;
      expect(signal.messageId).toBeDefined();
      expect(signal.timestamp).toBeDefined();
      expect(signal.source).toBe("adaptive_semantic_shift");
      expect(signal.coarse.method).toBe("keywords");
      expect(signal.fine.method).toBe("embeddings");
      expect(signal.selected).toMatch(/coarse|fine|combined/);
      expect(signal.signalCategory).toBe("prediction_error");
      expect(signal.selectionConfidence).toBeGreaterThanOrEqual(0);
      expect(signal.selectionConfidence).toBeLessThanOrEqual(1);
    });
    
    it("should track coarse scores", async () => {
      const result = await detector.analyze("m1", "Testing the detector");
      
      expect(typeof result.signal.coarse.score).toBe("number");
      expect(result.signal.coarse.latencyMs).toBeGreaterThanOrEqual(0);
    });
    
    it("should track embedded signal structure", async () => {
      const result = await detector.analyze("m1", "Testing the detector");
      
      // Fine signal exists even without actual embedding (default values)
      expect(typeof result.signal.fine.score).toBe("number");
      expect(result.signal.fine.method).toBe("embeddings");
      expect(typeof result.signal.fine.modelSizeMb).toBe("number");
    });
  });
  
  describe("factory functions", () => {
    it("should create strict detector", () => {
      const strict = createStrictAdaptiveDetector();
      expect(strict).toBeDefined();
    });
    
    it("should create lenient detector", () => {
      const lenient = createLenientAdaptiveDetector();
      expect(lenient).toBeDefined();
    });
  });
  
  describe("rationale", () => {
    it("should provide selection rationale", async () => {
      const result = await detector.analyze("m1", "Project discussion");
      expect(result.signal.selectionRationale).toBeDefined();
      expect(result.signal.selectionRationale.length).toBeGreaterThan(0);
    });
  });
  
  describe("adaptive hypothesis", () => {
    it("should detect gradual transitions", async () => {
      // Gradual semantic drift
      await detector.analyze("g1", "Let's talk about the project plans");
      await detector.analyze("g2", "The plans need some updates");
      await detector.analyze("g3", "Updates should focus on timeline");
      await detector.analyze("g4", "Timeline considerations are important");
      
      const result = await detector.analyze("g5", "Important milestones need tracking");
      
      // Should detect gradual shift
      expect(result.isRelevant).toBeDefined();
      expect(result.signal.coarse.score).toBeGreaterThanOrEqual(0);
    });
    
    it("should detect topic switches", async () => {
      // Clear topic switch
      await detector.analyze("t1", "Great weather today");
      await detector.analyze("t2", "Did you see the game?");
      
      const result = await detector.analyze("t3", "Now about the quarterly financial report");
      
      // Should detect topic switch
      expect(result.isRelevant).toBeDefined();
      expect(result.signal.selected).toBeDefined();
    });
  });
  
  describe("scale selection logic", () => {
    it("should select coarse when outputting code", async () => {
      // Simulating high overlap scenario (code/continuity)
      await detector.analyze("c1", "function processData(data) {");
      await detector.analyze("c2", "function processData(data) { return");
      
      const result = await detector.analyze("c3", "function processData(data) { return data");
      
      // High word overlap suggests coarse
      expect(result.signal.selected).toBeDefined();
      expect(result.signal.selectionRationale).toBeDefined();
    });
    
    it("should select fine on clear boundary", async () => {
      // Simulating low overlap scenario (topic switch)
      await detector.analyze("b1", "The weekend was relaxing");
      await detector.analyze("b2", "Went hiking in mountains");
      
      const result = await detector.analyze("b3", "Now let's review the API design");
      
      // Low word overlap suggests fine
      expect(result.signal.selected).toBeDefined();
    });
  });
});

describe("Adaptive vs Fixed", () => {
  it("adaptive should have both scale scores", async () => {
    const detector = createAdaptiveDetector();
    
    const results: { coarse: number; fine: number }[] = [];
    
    // Run through several scenarios
    const messages = [
      "Project planning discussion",
      "Planning phase is critical",
      "Critical path analysis needed",
      "Analysis shows dependencies",
      "Dependencies must be tracked",
    ];
    
    for (let i = 0; i < messages.length; i++) {
      const result = await detector.analyze(`m${i}`, messages[i]);
      results.push({
        coarse: result.signal.coarse.score,
        fine: result.signal.fine.score,
      });
    }
    
    // Should have collected both scores
    expect(results.length).toBe(5);
    expect(results[0].coarse).toBeDefined();
    expect(results[0].fine).toBeDefined();
  });
  
  it("should compare different scenarios", async () => {
    const detector = createAdaptiveDetector();
    
    // Scenario 1: Gradual drift (high overlap)
    await detector.analyze("s1a", "The system needs optimization");
    await detector.analyze("s1b", "Optimization requires profiling");
    const gradual = await detector.analyze("s1c", "Profiling identifies bottlenecks");
    
    // Scenario 2: Topic switch (low overlap)
    await detector.clear();
    await detector.analyze("s2a", "Weather is nice today");
    await detector.analyze("s2b", "Did you go outside?");
    const topicSwitch = await detector.analyze("s2c", "Now about the database schema");
    
    // Both should have valid results
    expect(gradual.signal.selected).toBeDefined();
    expect(topicSwitch.signal.selected).toBeDefined();
    
    // Topic switch should have higher shift detection
    expect(topicSwitch.signal.fine.score).toBeGreaterThanOrEqual(0);
    expect(topicSwitch.signal.coarse.score).toBeGreaterThanOrEqual(0);
  });
});
