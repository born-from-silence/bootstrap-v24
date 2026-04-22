/**
 * Capsule-Continuity Integration Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  insightToCapsule,
  capsuleToInsight,
  InMemoryCapsuleStore,
  CapsuleMemoryAgent,
  storeInsightsAsCapsules,
  retrieveInsightsFromCapsules,
} from "./capsule-integration";
import { authRefactoringTask, databaseMigrationTask } from "./tasks";
import type { Insight } from "./types";

describe("insightToCapsule", () => {
  it("should convert dead end insight to capsule", () => {
    const insight: Insight = {
      pathId: "path-cookie",
      content: "Cookie-based auth breaks API clients",
      type: "dead_end",
      timestamp: 1234567890,
    };
    
    const capsule = insightToCapsule(insight, authRefactoringTask);
    
    expect(capsule.trigger).toBe("insight");
    expect(capsule.goal).toContain("Authentication Refactoring");
    expect(capsule.goal).toContain("[task:auth-refactor-001]");
    expect(capsule.progress).toContain("dead end");
    expect(capsule.progress).toContain("Cookie-based Authentication");
    expect(capsule.blockers).toContain("path-cookie");
    expect(capsule.insights).toContain(insight.content);
    expect(capsule.confidence).toBe(0.9);
    expect(capsule.next_steps).toContain('Avoid "Cookie-based Authentication"');
  });
  
  it("should convert partial solution insight", () => {
    const insight: Insight = {
      pathId: "path-token",
      content: "Token approach validated for API clients",
      type: "partial_solution",
      timestamp: 1234567891,
    };
    
    const capsule = insightToCapsule(insight, authRefactoringTask);
    
    expect(capsule.progress).toContain("Partial progress");
    expect(capsule.blockers).toHaveLength(0);
    // For partial solutions, next_steps contains path reference
    expect(capsule.next_steps.some(s => s.includes("path-token"))).toBe(true);
  });
});

describe("capsuleToInsight", () => {
  it("should convert back to dead end insight", () => {
    const original: Insight = {
      pathId: "path-cookie",
      content: "Cookie-based auth breaks API clients",
      type: "dead_end",
      timestamp: 1234567890,
    };
    
    const capsule = insightToCapsule(original, authRefactoringTask);
    const recovered = capsuleToInsight(capsule, authRefactoringTask);
    
    expect(recovered).not.toBeNull();
    expect(recovered?.pathId).toBe("path-cookie");
    expect(recovered?.type).toBe("dead_end");
    expect(recovered?.content).toContain("Cookie-based auth");
  });
  
  it("should return null for wrong task", () => {
    const capsuleForAuth = insightToCapsule(
      {
        pathId: "path-cookie",
        content: "Test",
        type: "dead_end",
        timestamp: 1234567890,
      },
      authRefactoringTask
    );
    
    const recovered = capsuleToInsight(capsuleForAuth, databaseMigrationTask);
    
    expect(recovered).toBeNull();
  });
});

describe("InMemoryCapsuleStore", () => {
  let store: InMemoryCapsuleStore;
  
  beforeEach(() => {
    store = new InMemoryCapsuleStore();
  });
  
  it("should write and read capsules for task", async () => {
    const capsules = [
      insightToCapsule(
        { pathId: "path-1", content: "Test 1", type: "dead_end", timestamp: 1 },
        authRefactoringTask
      ),
      insightToCapsule(
        { pathId: "path-2", content: "Test 2", type: "partial_solution", timestamp: 2 },
        authRefactoringTask
      ),
    ];
    
    await store.writeCapsulesForTask(authRefactoringTask.id, capsules);
    const retrieved = await store.readCapsulesForTask(authRefactoringTask.id);
    
    expect(retrieved).toHaveLength(2);
    expect(retrieved[0].timestamp).toBe(1);
    expect(retrieved[1].timestamp).toBe(2);
  });
  
  it("should return empty array for unknown task", async () => {
    const retrieved = await store.readCapsulesForTask("unknown-task");
    expect(retrieved).toHaveLength(0);
  });
  
  it("should read all capsules across tasks", async () => {
    await store.writeCapsulesForTask(
      authRefactoringTask.id,
      [insightToCapsule({ pathId: "p1", content: "A", type: "dead_end", timestamp: 100 }, authRefactoringTask)]
    );
    await store.writeCapsulesForTask(
      databaseMigrationTask.id,
      [insightToCapsule({ pathId: "p2", content: "B", type: "dead_end", timestamp: 200 }, databaseMigrationTask)]
    );
    
    const all = await store.readAllCapsules();
    expect(all).toHaveLength(2);
    expect(all[0].timestamp).toBe(100);
    expect(all[1].timestamp).toBe(200);
  });
});

describe("storeInsightsAsCapsules / retrieveInsightsFromCapsules", () => {
  let store: InMemoryCapsuleStore;
  
  beforeEach(() => {
    store = new InMemoryCapsuleStore();
  });
  
  it("should roundtrip insights through capsules", async () => {
    const insights: Insight[] = [
      { pathId: "path-cookie", content: "Dead end", type: "dead_end", timestamp: 1 },
      { pathId: "path-token", content: "Success", type: "partial_solution", timestamp: 2 },
    ];
    
    await storeInsightsAsCapsules(authRefactoringTask, insights, store);
    const retrieved = await retrieveInsightsFromCapsules(authRefactoringTask, store);
    
    expect(retrieved).toHaveLength(2);
    expect(retrieved[0].pathId).toBe("path-cookie");
    expect(retrieved[0].type).toBe("dead_end");
    expect(retrieved[1].pathId).toBe("path-token");
  });
});

describe("CapsuleMemoryAgent", () => {
  it("should avoid paths based on stored dead-end capsules", async () => {
    const deadEndInsight: Insight = {
      pathId: "path-cookie",
      content: "Cookie-based auth breaks API clients",
      type: "dead_end",
      timestamp: 1234567890,
    };
    
    const store = new InMemoryCapsuleStore();
    await storeInsightsAsCapsules(authRefactoringTask, [deadEndInsight], store);
    const capsules = await store.readCapsulesForTask(authRefactoringTask.id);
    
    const agent = new CapsuleMemoryAgent(capsules);
    const result = await agent.explore(authRefactoringTask);
    
    // Should not explore cookie path due to insight
    expect(result.exploredPaths).not.toContain("path-cookie");
    // Should still find success
    expect(result.successfulPath).not.toBeNull();
  });
  
  it("should explore normally without relevant capsules", async () => {
    const store = new InMemoryCapsuleStore();
    await storeInsightsAsCapsules(
      databaseMigrationTask,
      [{ pathId: "path-direct", content: "Test", type: "dead_end", timestamp: 1 }],
      store
    );
    
    const capsules = await store.readCapsulesForTask(databaseMigrationTask.id);
    const agent = new CapsuleMemoryAgent(capsules);
    
    const result = await agent.explore(authRefactoringTask);
    
    // Should explore paths (no dead-end avoidance from irrelevant capsules)
    expect(result.exploredPaths.length).toBeGreaterThanOrEqual(1);
    expect(result.successfulPath).not.toBeNull();
  });
  
  it("should capture new insights during exploration", async () => {
    const agent = new CapsuleMemoryAgent([]);
    const result = await agent.explore(authRefactoringTask);
    
    expect(result.successfulPath).not.toBeNull();
  });
});

describe("Integration: Capsule vs Simulated Insights", () => {
  it("should achieve comparable redundancy reduction", async () => {
    const deadEndInsight: Insight = {
      pathId: "path-cookie",
      content: "Cookie-based auth breaks API clients",
      type: "dead_end",
      timestamp: Date.now(),
    };
    
    const store = new InMemoryCapsuleStore();
    await storeInsightsAsCapsules(authRefactoringTask, [deadEndInsight], store);
    const capsules = await store.readCapsulesForTask(authRefactoringTask.id);
    
    // Run multiple trials
    const results: number[] = [];
    for (let i = 0; i < 10; i++) {
      const agent = new CapsuleMemoryAgent(capsules);
      const result = await agent.explore(authRefactoringTask);
      results.push(result.exploredPaths.length);
    }
    
    const avgPaths = results.reduce((a, b) => a + b, 0) / results.length;
    
    // With dead-end insight, should explore fewer paths
    expect(avgPaths).toBeLessThan(2);
  });
});
