import { describe, it, expect } from "vitest";
import { MultiSessionBenchmark } from "./benchmark";

describe("MultiSessionBenchmark", () => {
  it("runs complete benchmark", async () => {
    const benchmark = new MultiSessionBenchmark();
    const report = await benchmark.run();

    expect(report.timestamp).toBeGreaterThan(0);
    expect(report.priorSessions).toHaveLength(2);
    expect(report.results).toHaveLength(2);
  });

  it("demonstrates saliency advantage", async () => {
    const benchmark = new MultiSessionBenchmark();
    const report = await benchmark.run();

    const saliency = report.results.find(r => r.strategyName === "saliency");
    const recency = report.results.find(r => r.strategyName === "recency");

    expect(saliency).toBeTruthy();
    expect(recency).toBeTruthy();

    // Saliency considers multiple candidates
    expect(saliency!.candidateCount).toBe(2);
    // Recency only has 1 (overwrites previous)
    expect(recency!.candidateCount).toBe(1);

    console.log("Saliency:");
    console.log(`  Candidates: ${saliency!.candidateCount}`);
    console.log(`  Selected goal: ${saliency!.selectedGoal}`);
    console.log(`  Relevance: ${saliency!.relevanceScore}/1.0`);
    console.log(`  Correct: ${saliency!.correctRetrieval}`);
    
    console.log("\nRecency:");
    console.log(`  Only has: ${recency!.selectedGoal}`);
    console.log(`  Correct: ${recency!.correctRetrieval}`);
  });
});
