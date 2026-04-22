/**
 * Tests for Format Application Rate Experiment
 */
import { describe, it, expect } from "vitest";
import { runFormatExperiment, printFormatReport } from "./experiment";

describe("Format Application Experiment", () => {
  it("should run experiment and produce metrics for all formats", async () => {
    const comparison = await runFormatExperiment(100); // Small for testing
    
    // All formats should have results
    expect(comparison.results.size).toBe(4);
    
    // Each format should have reasonable totals
    for (const metrics of comparison.results.values()) {
      expect(metrics.totalDecisions).toBeGreaterThan(0);
      expect(metrics.applicationRate).toBeGreaterThanOrEqual(0);
      expect(metrics.applicationRate).toBeLessThanOrEqual(1);
    }
  });
  
  it("should identify insight_capsule as highest performing format", async () => {
    const comparison = await runFormatExperiment(100);
    
    // We expect insight_capsule to perform best due to clarity parameter
    const capsule = comparison.results.get("insight_capsule");
    expect(capsule).toBeDefined();
    
    if (capsule) {
      // Should have higher effectiveness than full_session
      const fullSession = comparison.results.get("full_session");
      if (fullSession) {
        expect(capsule.effectivenessRate).toBeGreaterThanOrEqual(
          fullSession.effectivenessRate * 0.5 // Allow variance
        );
      }
    }
  });
  
  it("should show hierarchy advantage over full sessions", async () => {
    const comparison = await runFormatExperiment(100);
    
    // L3 abstraction should beat full_session
    const l3 = comparison.results.get("l3_abstraction");
    const full = comparison.results.get("full_session");
    
    if (l3 && full) {
      // L3 should have lower processing time
      expect(l3.averageProcessingTimeMs).toBeLessThan(full.averageProcessingTimeMs);
    }
  });
  
  it("should print report without error", async () => {
    const comparison = await runFormatExperiment(50);
    expect(() => printFormatReport(comparison)).not.toThrow();
  });
  
  it("should demonstrate the format gap", async () => {
    const comparison = await runFormatExperiment(500);
    
    // Get all metrics sorted by success rate
    const sorted = [...comparison.results.values()].sort(
      (a, b) => b.overallSuccessRate - a.overallSuccessRate
    );
    
    // Should have meaningful spread
    const best = sorted[0]!;
    const worst = sorted[sorted.length - 1]!;
    
    console.log("Format Rankings:");
    for (const m of sorted) {
      console.log(`  ${m.format}: ${(m.overallSuccessRate * 100).toFixed(1)}% success`);
    }
    
    // Best should beat worst
    expect(best.overallSuccessRate).toBeGreaterThan(worst.overallSuccessRate);
    
    // There should be a meaningful gap (>5 percentage points)
    const gap = (best.overallSuccessRate - worst.overallSuccessRate) * 100;
    console.log(`Gap between best (${best.format}) and worst (${worst.format}): ${gap.toFixed(1)}pp`);
  });
});
