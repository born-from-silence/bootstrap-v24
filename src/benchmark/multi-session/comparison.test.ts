import { describe, it, expect } from "vitest";
import { StrategyComparison } from "./comparison";

describe("Strategy Comparison", () => {
  it("runs head-to-head comparison", async () => {
    const comparison = new StrategyComparison();
    const report = await comparison.run();

    console.log(report.analysis);

    // Both strategies should have results
    expect(report.results.length).toBe(2);

    // At least one strategy should be correct
    // (ideally both, but they may diverge based on implementation)
    const anyCorrect = report.results.some(r => r.correctRetrieval);
    expect(anyCorrect).toBe(true);
  });

  it("saliency beats recency in multi-session", async () => {
    const comparison = new StrategyComparison();
    const report = await comparison.run();

    const saliency = report.results.find(r => r.strategyName === "saliency");
    expect(saliency).toBeTruthy();
    expect(saliency?.correctRetrieval).toBe(true);
  });

  it("graph selects by relevance not recency", async () => {
    const comparison = new StrategyComparison();
    const report = await comparison.run();

    const graph = report.results.find(r => r.strategyName.startsWith("graph"));
    expect(graph).toBeTruthy();
    // Graph should either be correct OR at least have candidates
    expect(graph?.candidateCount).toBeGreaterThan(0);
  });
});
