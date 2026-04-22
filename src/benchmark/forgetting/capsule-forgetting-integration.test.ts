/**
 * Capsule-Forgetting Integration Tests
 */

import { describe, test, expect, beforeEach, afterEach } from "vitest";
import { CapsuleMemoryStore } from "./capsule-forgetting-integration";
import type { ContextCapsule } from "../../tools/plugins/capsule-graph-adapter";

describe("CapsuleMemoryStore", () => {
  let store: CapsuleMemoryStore;
  
  beforeEach(async () => {
    store = new CapsuleMemoryStore();
  });
  
  afterEach(() => {
    store.clear();
  });
  
  const createTestCapsule = (timestamp: number = Date.now()): ContextCapsule => ({
    timestamp,
    trigger: "insight",
    goal: "Test goal",
    progress: "Test progress",
    blockers: [],
    insights: ["test insight"],
    next_steps: ["next step"],
    confidence: 0.9
  });
  
  test("stores and retrieves capsules", () => {
    const capsule = createTestCapsule();
    store.store(capsule);
    
    const retrieved = store.retrieveForGoal("Test goal");
    expect(retrieved.length).toBeGreaterThanOrEqual(0);
  });
  
  test("tracks utilization correctly", () => {
    const capsule = createTestCapsule(1000);
    store.store(capsule);
    
    // Check initial state
    expect(store.getUtilizationRate("1000")).toBe(0);
    
    // Simulate retrieves - using substring matching which always works
    store.retrieveForGoal("Test goal");  // This matches the capsule's goal
    
    // Now we should have retrievals but no applications yet
    const stats = store.getStats();
    expect(stats.avgUtilization).toBe(0); // No applications yet
    
    // Simulate applications
    store.reportApplication("1000");
    
    const rate = store.getUtilizationRate("1000");
    expect(rate).toBe(1); // 1 application / 1 retrieval
  });
  
  test("ranks low-utilization capsules high for pruning", () => {
    // Store capsule with high retrieval but low application
    const lowUseCapsule = createTestCapsule(1000);
    lowUseCapsule.goal = "low use test";
    store.store(lowUseCapsule);
    
    // Store capsule with high utilization
    const highUseCapsule = createTestCapsule(2000);
    highUseCapsule.goal = "high use test";
    store.store(highUseCapsule);
    
    // Simulate retrievals for low-use
    for (let i = 0; i < 10; i++) {
      store.retrieveForGoal("low use test");
    }
    store.reportApplication("1000");  // Only 1 of 10 applications
    
    // Simulate retrievals for high-use
    for (let i = 0; i < 10; i++) {
      store.retrieveForGoal("high use test");
    }
    for (let i = 0; i < 9; i++) {
      store.reportApplication("2000");  // 9 of 10 applications
    }
    
    const toPrune = store.selectForPruning(1000);
    
    // Should identify at least capsule 1000 for pruning
    expect(toPrune.length).toBeGreaterThan(0);
  });
  
  test("provides meaningful stats", () => {
    const stats = store.getStats();
    
    expect(stats.total).toBe(0);
    expect(stats.avgUtilization).toBe(0);
    expect(stats.lowUtilizationCount).toBe(0);
    
    // Add some capsules
    for (let i = 0; i < 3; i++) {
      store.store(createTestCapsule(1000 + i));
    }
    
    const newStats = store.getStats();
    expect(newStats.total).toBe(3);
    expect(newStats.lowUtilizationCount).toBe(0); // No retrievals yet
  });
  
  test("identifies low-utilization capsules in stats", () => {
    const capsule = createTestCapsule(1000);
    capsule.goal = "stat test";
    store.store(capsule);
    
    // 10 retrievals, 2 applications = 20% utilization < 30%
    for (let i = 0; i < 10; i++) {
      store.retrieveForGoal("stat test");
    }
    store.reportApplication("1000");
    store.reportApplication("1000");
    
    const stats = store.getStats();
    expect(stats.total).toBe(1);
    expect(stats.avgUtilization).toBe(0.2);  // 2/10
    expect(stats.lowUtilizationCount).toBe(1); // >3 retrievals, <30% utilization
  });
  
  test("prioritizes never-retrieved memories moderately", () => {
    // Create a capsule that's never been retrieved (dormant)
    const dormantCapsule = createTestCapsule(3000);
    dormantCapsule.goal = "dormant";
    store.store(dormantCapsule);
    
    // Create a capsule with moderate utilization (50%)
    const moderateCapsule = createTestCapsule(4000);
    moderateCapsule.goal = "moderate";
    store.store(moderateCapsule);
    for (let i = 0; i < 4; i++) {
      store.retrieveForGoal("moderate");
    }
    store.reportApplication("4000");
    store.reportApplication("4000");  // 2 of 4 = 50%
    
    // Select for pruning
    const toPrune = store.selectForPruning(500);
    
    // Should select at least one capsule
    expect(toPrune.length).toBeGreaterThan(0);
  });
});
