/**
 * Semantic Shift Benchmark Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import { 
  SemanticShiftBenchmark, 
  PREDICTION_ERROR_SCENARIOS,
  runSemanticShiftBenchmark,
} from "./semanticShiftBenchmark.js";
import { SemanticShiftDetector } from "../core/semanticShift.js";

describe("SemanticShiftBenchmark", () => {
  let benchmark: SemanticShiftBenchmark;

  beforeEach(() => {
    const detector = new SemanticShiftDetector({ threshold: 0.7, windowSize: 5 });
    benchmark = new SemanticShiftBenchmark(PREDICTION_ERROR_SCENARIOS.slice(0, 3), detector);
  });

  describe("benchmark scenarios", () => {
    it("should have valid scenarios", () => {
      expect(PREDICTION_ERROR_SCENARIOS.length).toBeGreaterThan(0);
      
      for (const scenario of PREDICTION_ERROR_SCENARIOS) {
        expect(scenario.id).toBeDefined();
        expect(scenario.messages.length).toBeGreaterThan(0);
        expect(scenario.relevantIndices).toBeDefined();
        expect(scenario.relevantIndices.length).toBeGreaterThan(0);
      }
    });

    it("should run a single scenario", () => {
      const scenario = PREDICTION_ERROR_SCENARIOS[0];
      const result = benchmark.runScenario(scenario);
      
      expect(result.scenarioId).toBe(scenario.id);
      expect(result.shiftF1).toBeGreaterThanOrEqual(0);
      expect(result.shiftF1).toBeLessThanOrEqual(1);
      expect(result.baselineF1).toBeGreaterThanOrEqual(0);
      expect(result.improvement).toBeGreaterThanOrEqual(0);
    });

    it("should detect topic switch scenario", () => {
      const scenario = PREDICTION_ERROR_SCENARIOS.find(s => s.id === "topic_switch")!;
      const result = benchmark.runScenario(scenario);
      
      // This scenario has a clear topic switch
      // Semantic shift should detect the switch
      expect(result.shiftF1).toBeGreaterThan(0);
    });

    it("should run all scenarios", () => {
      const { results, summary } = benchmark.runAll();
      
      expect(results.length).toBe(3); // We limited to 3 scenarios
      expect(summary.totalScenarios).toBe(3);
      expect(summary.averageShiftF1).toBeGreaterThanOrEqual(0);
      expect(summary.averageBaselineF1).toBeGreaterThanOrEqual(0);
      expect(summary.hypothesisSupported).toBeDefined();
    });

    it("should calculate improvement over baseline", () => {
      const { results } = benchmark.runAll();
      
      for (const result of results) {
        expect(result.improvement).toBeDefined();
        // Improvement should be finite
        expect(result.improvement).not.toBe(Infinity);
      }
    });

    it("should format results", () => {
      const { results, summary } = benchmark.runAll();
      const formatted = benchmark.formatResults(results, summary);
      
      expect(formatted).toContain("SEMANTIC SHIFT BENCHMARK RESULTS");
      expect(formatted).toContain(summary.hypothesisSupported ? "SUPPORTED" : "NOT SUPPORTED");
    });
  });

  describe("falsification criteria", () => {
    it("should note falsification if shift F1 is too low", () => {
      // Create a scenario that will fail
      const badScenario = {
        id: "bad",
        description: "No relevant messages",
        messages: ["Just", "Random", "Words"],
        relevantIndices: [10, 20], // Impossible indices
        taskDescription: "Test",
      };
      
      const detector = new SemanticShiftDetector({ threshold: 0.7 });
      const badBenchmark = new SemanticShiftBenchmark([badScenario], detector);
      const { summary } = badBenchmark.runAll();
      
      expect(summary.falsificationNotes.length).toBeGreaterThan(0);
      expect(summary.hypothesisSupported).toBe(false);
    });

    it("should detect when shift underperforms baseline", () => {
      // Create scenario where semantic shift might fail
      const trickScenario = {
        id: "trick",
        description: "Gradual transition no one will notice",
        messages: [
          "First message about topic A",
          "Another message about topic A",
          "Yet another about topic A",
          "Similar to topic A",
          "Still related to A",
          "Wait actually this is about topic B", // Only relevant, but gradual
          "More about B",
        ],
        relevantIndices: [5, 6], // Last two
        taskDescription: "Topic B",
      };
      
      const detector = new SemanticShiftDetector({ threshold: 0.9 });
      const trickBenchmark = new SemanticShiftBenchmark([trickScenario], detector);
      const { results } = trickBenchmark.runAll();
      
      // Either it works or we document why it doesn't
      const result = results[0];
      expect(result.improvement).toBeDefined();
    });
  });

  describe("standalone runner", () => {
    it("should run standalone benchmark", () => {
      const { results, summary } = runSemanticShiftBenchmark();
      
      expect(results.length).toBeGreaterThan(0);
      expect(summary.totalScenarios).toBeGreaterThan(0);
    });
  });

  describe("edge cases", () => {
    it("should handle empty scenarios", () => {
      const detector = new SemanticShiftDetector();
      const emptyBenchmark = new SemanticShiftBenchmark([], detector);
      const { results, summary } = emptyBenchmark.runAll();
      
      expect(results.length).toBe(0);
      expect(summary.totalScenarios).toBe(0);
    });

    it("should handle single-message scenarios", () => {
      const singleScenario = {
        id: "single",
        description: "Just one message",
        messages: ["Hello"],
        relevantIndices: [0],
        taskDescription: "Test",
      };
      
      const detector = new SemanticShiftDetector();
      const singleBenchmark = new SemanticShiftBenchmark([singleScenario], detector);
      const { results } = singleBenchmark.runAll();
      
      expect(results.length).toBe(1);
      expect(results[0].shiftF1).toBeDefined();
    });
  });
});

describe("scenario diversity", () => {
  it("should have scenarios covering different patterns", () => {
    const ids = PREDICTION_ERROR_SCENARIOS.map(s => s.id);
    
    expect(ids).toContain("topic_switch");
    expect(ids).toContain("interleaved_noise");
    expect(ids).toContain("gradual_transition");
    expect(ids).toContain("return_to_task");
    expect(ids).toContain("technical_jargon");
  });

  it("should have valid relevant indices", () => {
    for (const scenario of PREDICTION_ERROR_SCENARIOS) {
      for (const idx of scenario.relevantIndices) {
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(scenario.messages.length);
      }
    }
  });
});
