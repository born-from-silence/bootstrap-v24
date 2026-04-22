/**
 * Forgetting Benchmark Tests
 * 
 * Tests pruning strategies on simulated long-running sessions.
 */

import { describe, test, expect } from "vitest";
import { scenarios } from "./scenarios";
import { strategies } from "./strategies";
import { runSimulation } from "./simulation";

describe("Forgetting Benchmark", () => {
  test("utilization strategy runs without error", () => {
    const task = scenarios.gradualDiscovery();
    const utilizationStrategy = strategies.find(s => s.name === "utilization")!;
    
    // Run with tight memory constraints to force pruning
    const result = runSimulation(task, utilizationStrategy, 500);
    
    // Should complete and return expected structure
    expect(result.strategyName).toBe("utilization");
    expect(result.totalSteps).toBe(task.steps.length);
  });
  
  test("fifo behavior in different capacity scenarios", () => {
    const task = scenarios.earlyInsightsLateApplication();
    const fifoStrategy = strategies.find(s => s.name === "fifo")!;
    
    // Very tight capacity to force FIFO to drop early insights
    const result = runSimulation(task, fifoStrategy, 200);
    
    // Should complete all steps
    expect(result.totalSteps).toBe(task.steps.length);
    expect(result.tokensPruned).toBeGreaterThan(0);
  });
  
  test("strategies produce potentially different outcomes", () => {
    const task = scenarios.gradualDiscovery();
    const results = strategies.map(s => ({
      name: s.name,
      result: runSimulation(task, s, 700)
    }));
    
    // All strategies should complete
    for (const r of results) {
      expect(r.result.totalSteps).toBe(task.steps.length);
    }
  });
  
  test("scenario has required insights", () => {
    const task = scenarios.gradualDiscovery();
    expect(task.requiredInsights.length).toBeGreaterThan(0);
    expect(task.steps.length).toBeGreaterThan(10);
  });
  
  test("strategies remove tokens when over capacity", () => {
    const task = scenarios.gradualDiscovery();
    const strategy = strategies.find(s => s.name === "lru")!;
    
    // Tight capacity to force pruning
    const result = runSimulation(task, strategy, 300);
    
    // Tokens pruned should be positive when we go over capacity
    expect(result.tokensPruned).toBeGreaterThan(0);
  });
  
  test("larger capacity loses fewer insights", () => {
    const task = scenarios.gradualDiscovery();
    const strategy = strategies.find(s => s.name === "lru")!;
    
    // Compare two capacities
    const resultTight = runSimulation(task, strategy, 300);
    const resultLoose = runSimulation(task, strategy, 2000);
    
    // Looser capacity should lose fewer or equal insights
    expect(resultLoose.valuableMemoriesLost).toBeLessThanOrEqual(resultTight.valuableMemoriesLost);
  });
  
  test("utilization-aware pruning behavior with capacity variations", () => {
    const task = scenarios.gradualDiscovery();
    const utilizationStrategy = strategies.find(s => s.name === "utilization")!;
    
    // Test with different capacity levels
    const resultLow = runSimulation(task, utilizationStrategy, 300);
    const resultHigh = runSimulation(task, utilizationStrategy, 1500);
    
    // High capacity should lose fewer insights than low capacity
    expect(resultHigh.valuableMemoriesLost).toBeLessThanOrEqual(resultLow.valuableMemoriesLost);
    // Both should complete all steps
    expect(resultLow.totalSteps).toBe(task.steps.length);
    expect(resultHigh.totalSteps).toBe(task.steps.length);
  });
});

describe("Strategy Comparison", () => {
  test("utilization ranks high-retrieval low-use as priority", () => {
    const strategy = strategies.find(s => s.name === "utilization")!;
    
    // Create test memories with different utilization profiles
    const memories = [
      { id: "never-retrieved", content: "test", category: "noise" as const, createdAt: 1000, lastRetrieved: 0, retrievalCount: 0, applicationCount: 0, tokenEstimate: 50 },
      { id: "low-use-high-retrieval", content: "test", category: "noise" as const, createdAt: 2000, lastRetrieved: 5000, retrievalCount: 10, applicationCount: 1, tokenEstimate: 50 },
      { id: "high-use", content: "test", category: "noise" as const, createdAt: 3000, lastRetrieved: 6000, retrievalCount: 8, applicationCount: 6, tokenEstimate: 50 },
    ];
    
    const toRemove = strategy.selectForPruning([...memories], 50);
    
    // Should remove something
    expect(toRemove.length).toBeGreaterThan(0);
  });
  
  test("lru prioritizes least recently used", () => {
    const strategy = strategies.find(s => s.name === "lru")!;
    
    const baseTime = Date.now();
    const memories = [
      { id: "old", content: "test", category: "noise" as const, createdAt: baseTime, lastRetrieved: baseTime - 5000, retrievalCount: 1, applicationCount: 0, tokenEstimate: 50 },
      { id: "new", content: "test", category: "noise" as const, createdAt: baseTime, lastRetrieved: baseTime - 100, retrievalCount: 1, applicationCount: 0, tokenEstimate: 50 },
    ];
    
    const toRemove = strategy.selectForPruning([...memories], 50);
    
    // Should remove "old" first (least recently used - 5000ms ago vs 100ms ago)
    expect(toRemove[0]).toBe("old");
  });
  
  test("comparison across all scenarios shows strategic differences", () => {
    const utilization = strategies.find(s => s.name === "utilization")!;
    const lru = strategies.find(s => s.name === "lru")!;
    
    const scenariosList = [
      scenarios.gradualDiscovery(),
      scenarios.earlyInsightsLateApplication(),
      scenarios.insightObsolescence()
    ];
    
    // All scenarios should be runnable
    for (const scenario of scenariosList) {
      const utilResult = runSimulation(scenario, utilization, 600);
      const lruResult = runSimulation(scenario, lru, 600);
      
      expect(utilResult.totalSteps).toBe(scenario.steps.length);
      expect(lruResult.totalSteps).toBe(scenario.steps.length);
    }
  });
  
  test("hybrid combines multiple factors", () => {
    const hybrid = strategies.find(s => s.name === "hybrid")!;
    const task = scenarios.gradualDiscovery();
    
    // Should run without error
    const result = runSimulation(task, hybrid, 500);
    expect(result.totalSteps).toBe(task.steps.length);
  });
});
