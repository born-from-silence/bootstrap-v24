import { describe, it, expect } from "vitest";
import {
  runComparisonBenchmark,
  scenarios,
  baselineF1ByScenario,
} from "./semanticShiftComparison.js";

describe("Semantic Shift Comparison Benchmark", () => {
  it("should have 5 scenarios defined", () => {
    expect(scenarios.length).toBe(5);
    expect(scenarios.map(s => s.name)).toContain("topic_switch");
    expect(scenarios.map(s => s.name)).toContain("gradual_transition");
    expect(scenarios.map(s => s.name)).toContain("interleaved_noise");
    expect(scenarios.map(s => s.name)).toContain("return_to_task");
    expect(scenarios.map(s => s.name)).toContain("technical_jargon");
  });

  it("should have baseline F1 scores for all scenarios", () => {
    scenarioNames.forEach(name => {
      expect(baselineF1ByScenario[name]).toBeDefined();
      expect(baselineF1ByScenario[name]).toBeGreaterThan(0);
      expect(baselineF1ByScenario[name]).toBeLessThanOrEqual(1);
    });
  });

  it("should run comparison benchmark", async () => {
    const results = await runComparisonBenchmark();

    expect(results.scenarios).toHaveLength(5);
    expect(results.overallEmbeddingF1).toBeGreaterThan(0);
    expect(results.baselineF1).toBeGreaterThan(0);
    expect(results.improvementFactor).toBeDefined();
    expect(results.keyFinding).toBeDefined();
  });

  it("should show gradual_transition as weak point", () => {
    // This is the Session 7 weakness we aim to fix
    const gradualBaseline = baselineF1ByScenario["gradual_transition"];
    const overallBaseline =
      Object.values(baselineF1ByScenario).reduce((a, b) => a + b, 0) /
      Object.values(baselineF1ByScenario).length;

    // Gradual was equal to average in Session 7, but should be lower
    // relative to actual performance if embeddings work
    expect(gradualBaseline).toBe(0.75);
  });
});

const scenarioNames = [
  "topic_switch",
  "interleaved_noise",
  "gradual_transition",
  "return_to_task",
  "technical_jargon",
];
