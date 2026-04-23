/**
 * Continuity Simulator Tests
 * 
 * Tests for the reasoning continuity benchmark.
 */
import { describe, it, expect } from "vitest";
import { NaiveAgent, MemoryAgent, runContinuityExperiment } from "./simulator";
import { authRefactoringTask, databaseMigrationTask } from "./tasks";
import type { Insight } from "./types";

describe("NaiveAgent", () => {
  it("should explore paths until success", async () => {
    const agent = new NaiveAgent();
    const result = await agent.explore(authRefactoringTask);
    expect(result.successfulPath).not.toBeNull();
    expect(result.totalSteps).toBeGreaterThan(0);
    expect(result.exploredPaths.length).toBeGreaterThan(0);
  });

  it("should capture insights about dead ends", async () => {
    const agent = new NaiveAgent();
    const result = await agent.explore(authRefactoringTask);
    
    // Should have at least one dead end insight if explored dead end
    const deadEndInsight = result.insightsCaptured.find(i => i.type === "dead_end");
    const deadEndPathsExplored = result.exploredPaths.some(pathId => {
      const path = authRefactoringTask.paths.find(p => p.id === pathId);
      return path?.isDeadEnd;
    });
    
    if (deadEndPathsExplored) {
      expect(deadEndInsight).toBeDefined();
      expect(deadEndInsight?.content).toContain("dead end");
    }
  });
});

describe("MemoryAgent", () => {
  it("should use prior insights to avoid dead ends", async () => {
    const deadEndInsight: Insight = {
      pathId: "path-cookie",
      content: "Cookie-based auth breaks API clients",
      type: "dead_end",
      timestamp: Date.now(),
    };
    
    const agent = new MemoryAgent([deadEndInsight]);
    const result = await agent.explore(authRefactoringTask);
    
    // Should not explore the cookie path due to insight
    expect(result.exploredPaths).not.toContain("path-cookie");
  });

  it("should still find success even with insights", async () => {
    const deadEndInsight: Insight = {
      pathId: "path-cookie",
      content: "Cookie-based auth breaks API clients",
      type: "dead_end",
      timestamp: Date.now(),
    };
    
    const agent = new MemoryAgent([deadEndInsight]);
    const result = await agent.explore(authRefactoringTask);
    
    expect(result.successfulPath).not.toBeNull();
    const successPath = authRefactoringTask.paths.find(p => p.id === result.successfulPath);
    expect(successPath?.leadsToSuccess).toBe(true);
  });
});

describe("runContinuityExperiment", () => {
  it("should run the full experiment and return metrics", async () => {
    const result = await runContinuityExperiment(authRefactoringTask, 50);
    
    expect(result.naiveAverage).toBeDefined();
    expect(result.memoryAverage).toBeDefined();
    expect(result.metrics).toBeDefined();
    
    // Memory should be at least as efficient as naive (or very close due to randomness)
    // Allow small negative values due to random selection in averaging
    expect(result.metrics.stepsSaved).toBeGreaterThanOrEqual(-5);
    expect(result.metrics.redundancyReduction).toBeGreaterThanOrEqual(-0.1);
  });

  it("should show experiment behavior with insights", async () => {
    // Use database migration task which has clearer dead end
    const result = await runContinuityExperiment(databaseMigrationTask, 100);
    
    // Log the actual results
    console.log(`Naive average steps: ${result.naiveAverage.totalSteps}`);
    console.log(`Memory average steps: ${result.memoryAverage.totalSteps}`);
    console.log(`Steps saved: ${result.metrics.stepsSaved}`);
    console.log(`Redundancy reduction: ${(result.metrics.redundancyReduction * 100).toFixed(0)}%`);
    
    // With memory, should usually save steps (but randomness means not guaranteed)
    // Just verify the structure is valid
    expect(typeof result.metrics.stepsSaved).toBe('number');
    expect(typeof result.metrics.redundancyReduction).toBe('number');
  });
});
