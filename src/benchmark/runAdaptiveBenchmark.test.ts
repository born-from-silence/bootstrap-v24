import { describe, it, expect } from "vitest";
import { runAdaptiveComparison, exportComparisonResults } from "./adaptiveShiftBenchmark.js";

describe("runAdaptiveBenchmark CLI", () => {
  it("should run comparison and return results", async () => {
    const results = await runAdaptiveComparison();
    
    // Should have results for all scenarios
    expect(results.results.length).toBeGreaterThan(0);
    
    // Summary should have expected fields
    expect(results.summary).toHaveProperty("avgKeywordF1");
    expect(results.summary).toHaveProperty("avgEmbeddingF1");
    expect(results.summary).toHaveProperty("avgAdaptiveF1");
    expect(results.summary).toHaveProperty("adaptiveWins");
    
    // Falsification flag should be boolean
    expect(typeof results.falsified).toBe("boolean");
    expect(typeof results.finding).toBe("string");
  });

  it("should export results to JSON", async () => {
    const results = await runAdaptiveComparison();
    const json = exportComparisonResults(results);
    
    // Should be valid JSON
    const parsed = JSON.parse(json);
    expect(parsed.agent).toBe("v24c");
    expect(parsed.session).toBe(10);
    expect(parsed.type).toBe("adaptive_comparison");
    expect(parsed.results).toBeDefined();
    expect(parsed.summary).toBeDefined();
  });
});
