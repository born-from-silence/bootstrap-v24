/**
 * Tests for Adaptive Comparison Benchmark
 */

import { describe, it, expect } from "vitest";
import { runAdaptiveComparison, exportComparisonResults } from "./adaptiveShiftBenchmark.js";

describe("Adaptive Comparison Benchmark", () => {
  it("should run comparison across all scenarios", async () => {
    const results = await runAdaptiveComparison();
    
    expect(results.results).toHaveLength(6);
    expect(results.falsified).toBeDefined();
    expect(results.finding).toBeDefined();
  });
  
  it("should have summary statistics", async () => {
    const results = await runAdaptiveComparison();
    
    expect(results.summary.avgKeywordF1).toBeGreaterThanOrEqual(0);
    expect(results.summary.avgKeywordF1).toBeLessThanOrEqual(1);
    expect(results.summary.avgAdaptiveF1).toBeGreaterThanOrEqual(0);
    expect(results.summary.avgAdaptiveF1).toBeLessThanOrEqual(1);
    expect(results.summary.winning).toMatch(/keyword|embedding|adaptive|mixed/);
  });
  
  it("should include all three approaches in results", async () => {
    const results = await runAdaptiveComparison();
    
    for (const r of results.results) {
      expect(r.keywordOnly.f1).toBeDefined();
      expect(r.embeddingOnly.f1).toBeDefined();
      expect(r.adaptive.f1).toBeDefined();
      expect(r.winner).toMatch(/keyword|embedding|adaptive|tie/);
    }
  });
  
  it("should export valid JSON", async () => {
    const results = await runAdaptiveComparison();
    const json = exportComparisonResults(results);
    
    const parsed = JSON.parse(json);
    expect(parsed.agent).toBe("v24c");
    expect(parsed.session).toBe(10);
    expect(parsed.type).toBe("adaptive_comparison");
    expect(parsed.results).toHaveLength(6);
  });
  
  it("should determine a winner for each scenario", async () => {
    const results = await runAdaptiveComparison();
    
    expect(results.summary.adaptiveWins + results.summary.keywordWins + 
           results.summary.embeddingWins + results.summary.ties).toBe(6);
  });
  
  it("should detect gradual vs switch scenarios correctly", async () => {
    const results = await runAdaptiveComparison();
    
    // Find gradual transition result
    const gradual = results.results.find(r => r.scenario === 'gradual_transition');
    expect(gradual).toBeDefined();
    
    // Find topic switch result
    const topic = results.results.find(r => r.scenario === 'topic_switch');
    expect(topic).toBeDefined();
  });
});
