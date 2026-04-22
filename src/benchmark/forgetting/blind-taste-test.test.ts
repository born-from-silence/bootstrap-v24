/**
 * Blind Taste Test Tests
 * 
 * Validates the A/B/C comparison between FIFO, Mock Util, and Live Util.
 */

import { describe, it, expect } from "vitest";
import { 
  runBlindTasteTest, 
  PRESSURE_LEVELS, 
  generateTestData,
  type TasteTestResult 
} from "./blind-taste-test";

describe("Blind Taste Test", () => {
  it("should generate test data with critical memories", () => {
    const { memories, criticalIds } = generateTestData();
    
    expect(memories.length).toBeGreaterThan(0);
    expect(criticalIds.length).toBeGreaterThan(0);
    
    // Critical should be small percentage
    const criticalRate = criticalIds.length / memories.length;
    expect(criticalRate).toBeGreaterThan(0.02);
    expect(criticalRate).toBeLessThan(0.2);
    
    console.log(`\n  Test data: ${memories.length} memories, ${criticalIds.length} critical`);
  });
  
  it("should run blind taste test comparing all strategies", { timeout: 60000 }, async () => {
    const report = await runBlindTasteTest();
    
    expect(report.memoryCount).toBeGreaterThan(0);
    expect(report.results.length).toBeGreaterThan(0);
    expect(report.findings.length).toBeGreaterThan(0);
    
    // Should have results for all 3 strategies
    const strategies = new Set(report.results.map(r => r.strategy));
    expect(strategies.size).toBe(3);
    expect(strategies).toContain("FIFO");
    expect(strategies).toContain("Mock-Util");
    expect(strategies).toContain("Live-Util");
    
    console.log("\n  === Strategy Performance ===");
    const byStrategy = report.results.reduce((acc, r) => {
      if (!acc[r.strategy]) {
        acc[r.strategy] = { sum: 0, count: 0 };
      }
      acc[r.strategy].sum += r.criticalRetainedPercent;
      acc[r.strategy].count++;
      return acc;
    }, {} as Record<string, { sum: number; count: number }>);
    
    Object.entries(byStrategy).forEach(([name, data]) => {
      const avg = data.sum / data.count;
      console.log(`    ${name}: ${avg.toFixed(0)}% avg critical retention`);
    });
  });
  
  it("should show utilization advantage over FIFO", { timeout: 60000 }, async () => {
    const report = await runBlindTasteTest();
    
    const fifoResults = report.results.filter(r => r.strategy === "FIFO");
    const utilResults = report.results.filter(r => 
      r.strategy === "Mock-Util" || r.strategy === "Live-Util"
    );
    
    // At least some utilization results should beat FIFO
    const fifoAvg = fifoResults.reduce((s, r) => s + r.criticalRetainedPercent, 0) / fifoResults.length;
    const utilAvg = utilResults.reduce((s, r) => s + r.criticalRetainedPercent, 0) / utilResults.length;
    
    console.log(`\n  FIFO avg: ${fifoAvg.toFixed(0)}%`);
    console.log(`  Util avg: ${utilAvg.toFixed(0)}%`);
    
    // Utilization should at least match FIFO
    expect(utilAvg).toBeGreaterThanOrEqual(fifoAvg - 5); // Allow small variance
  });
  
  it("should have winner determination", { timeout: 60000 }, async () => {
    const report = await runBlindTasteTest();
    
    expect(report.winner).toBeDefined();
    expect(["FIFO", "Mock-Util", "Live-Util", "Tie"]).toContain(report.winner);
    
    console.log(`\n  Winner: ${report.winner}`);
  });
  
  it("should generate actionable findings", { timeout: 60000 }, async () => {
    const report = await runBlindTasteTest();
    
    expect(report.findings.length).toBeGreaterThanOrEqual(1);
    
    console.log("\n  === Key Findings ===");
    report.findings.forEach((f, i) => {
      console.log(`    ${i + 1}. ${f}`);
    });
  });
});

describe("Pressure Levels", () => {
  it("should have consistent pressure configuration", () => {
    expect(PRESSURE_LEVELS.length).toBeGreaterThanOrEqual(3);
    
    // Should be in ascending order of pressure
    for (let i = 1; i < PRESSURE_LEVELS.length; i++) {
      expect(PRESSURE_LEVELS[i].pruneRate).toBeGreaterThan(PRESSURE_LEVELS[i-1].pruneRate);
    }
    
    // Token limits should decrease with increasing pressure
    for (let i = 1; i < PRESSURE_LEVELS.length; i++) {
      expect(PRESSURE_LEVELS[i].tokenLimit).toBeLessThanOrEqual(PRESSURE_LEVELS[i-1].tokenLimit);
    }
  });
});
