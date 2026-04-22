/**
 * High-Pressure Stress Tests
 * 
 * Validates that utilization-aware forgetting outperforms FIFO
 * under high memory pressure (>85% prune rate).
 */

import { describe, it, expect } from "vitest";
import { 
  runHighPressureTest, 
  PRESSURE_LEVELS, 
  generateMemories,
  type PressureResult 
} from "./high-pressure";

describe("High-Pressure Stress Test", () => {
  it("should generate realistic memory distribution", () => {
    const { memories, criticalIds } = generateMemories();
    
    // Should have mix of memory types
    expect(memories.length).toBeGreaterThan(0);
    expect(criticalIds.length).toBeGreaterThan(0);
    
    // Critical-rare should be small % of total (5-15%)
    const criticalRate = criticalIds.length / memories.length;
    expect(criticalRate).toBeGreaterThanOrEqual(0.05);
    expect(criticalRate).toBeLessThanOrEqual(0.15);
    
    console.log(`\n  Generated ${memories.length} memories, ${criticalIds.length} critical`);
    console.log(`  Critical rate: ${(criticalRate * 100).toFixed(1)}%`);
  });
  
  it("should run all pressure levels", { timeout: 60000 }, async () => {
    const report = await runHighPressureTest();
    
    expect(report.memoryCount).toBeGreaterThan(0);
    expect(report.pressureResults.length).toBeGreaterThan(0);
    
    // Should have results for both FIFO and Utilization at each level
    const fifoResults = report.pressureResults.filter(r => r.strategy === "FIFO");
    const utilResults = report.pressureResults.filter(r => r.strategy === "Utilization-Aware");
    
    expect(fifoResults.length).toBe(PRESSURE_LEVELS.length);
    expect(utilResults.length).toBe(PRESSURE_LEVELS.length);
    
    // At least one level should show differentiation
    let hasDifferentiation = false;
    for (let i = 0; i < fifoResults.length; i++) {
      if (utilResults[i].criticalRetentionRate > fifoResults[i].criticalRetentionRate) {
        hasDifferentiation = true;
        break;
      }
    }
    
    // This is the key finding - if false, hypothesis is falsified
    expect(hasDifferentiation).toBe(true);
    
    console.log("\n  === Key Metric: Divergence at High Pressure ===");
    for (let i = 0; i < fifoResults.length; i++) {
      const level = PRESSURE_LEVELS[i];
      const fifo = fifoResults[i];
      const util = utilResults[i];
      const delta = (util.criticalRetentionRate - fifo.criticalRetentionRate) * 100;
      
      console.log(`    ${(level.pruneRate * 100).toFixed(0)}% prune: ` +
                  `FIFO ${(fifo.criticalRetentionRate * 100).toFixed(0)}% vs ` +
                  `Util ${(util.criticalRetentionRate * 100).toFixed(0)}% ` +
                  `(${delta > 0 ? '+' : ''}${delta.toFixed(0)}%)`);
    }
  });
  
  it("should show utilization advantage at 90%+ pressure", { timeout: 60000 }, async () => {
    const report = await runHighPressureTest();
    
    const highPressure90 = report.pressureResults.filter(
      r => r.pressureLevel.pruneRate >= 0.9
    );
    
    const fifo90 = highPressure90.filter(r => r.strategy === "FIFO");
    const util90 = highPressure90.filter(r => r.strategy === "Utilization-Aware");
    
    // At 90%+ pressure, utilization should match or exceed FIFO
    for (let i = 0; i < fifo90.length; i++) {
      const util = util90.find(u => u.pressureLevel.pruneRate === fifo90[i].pressureLevel.pruneRate);
      if (util) {
        expect(util.criticalRetentionRate).toBeGreaterThanOrEqual(fifo90[i].criticalRetentionRate);
      }
    }
  });
  
  it("should measure latency overhead", { timeout: 60000 }, async () => {
    const report = await runHighPressureTest();
    
    const fifoResults = report.pressureResults.filter(r => r.strategy === "FIFO");
    const utilResults = report.pressureResults.filter(r => r.strategy === "Utilization-Aware");
    
    expect(fifoResults.length).toBeGreaterThan(0);
    expect(utilResults.length).toBeGreaterThan(0);
    
    const overheads = fifoResults.map((f, i) => {
      const util = utilResults.find(u => u.pressureLevel.pruneRate === f.pressureLevel.pruneRate);
      return util ? util.latencyMs - f.latencyMs : 0;
    });
    
    const avgOverhead = overheads.reduce((a, b) => a + b, 0) / overheads.length;
    
    console.log(`\n  Average latency overhead: ${avgOverhead.toFixed(0)}ms`);
    
    // Overhead should be reasonable (< 100ms on average)
    expect(avgOverhead).toBeLessThan(100);
  });
  
  it("should have actionable findings", { timeout: 60000 }, async () => {
    const report = await runHighPressureTest();
    
    expect(report.findings.length).toBeGreaterThan(0);
    
    console.log("\n  === Generated Findings ===");
    report.findings.forEach((f, i) => {
      console.log(`    ${i + 1}. ${f}`);
    });
  });
});

describe("Pressure Level Configuration", () => {
  it("should have sensible pressure levels", () => {
    expect(PRESSURE_LEVELS.length).toBe(5);
    
    // Should be ordered by increasing pressure
    for (let i = 1; i < PRESSURE_LEVELS.length; i++) {
      expect(PRESSURE_LEVELS[i].pruneRate).toBeGreaterThan(PRESSURE_LEVELS[i - 1].pruneRate);
      expect(PRESSURE_LEVELS[i].tokenLimit).toBeLessThanOrEqual(PRESSURE_LEVELS[i - 1].tokenLimit);
    }
    
    // Should span range from moderate to extreme
    expect(PRESSURE_LEVELS[0].pruneRate).toBe(0.5);
    expect(PRESSURE_LEVELS[PRESSURE_LEVELS.length - 1].pruneRate).toBe(0.95);
  });
});
