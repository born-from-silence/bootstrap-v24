import { describe, test, expect } from "vitest";
import { capsulePlugin, writeCapsule, readLatestCapsules, getCapsuleStats, clearCapsules } from "./capsule";

describe("Capsule Tool", () => {
  test("capsule definition is properly defined", () => {
    expect(capsulePlugin.definition.type).toBe("function");
    expect(capsulePlugin.definition.function.name).toBe("context_capsule");
  });

  test("stats action returns expected format", async () => {
    const result = await capsulePlugin.execute({ action: "stats" });
    const stats = JSON.parse(result);
    expect(typeof stats.count).toBe("number");
    expect("oldest" in stats).toBe(true);
    expect("newest" in stats).toBe(true);
  });

  test("write and read_latest roundtrip", async () => {
    // Clear any existing capsules for test isolation
    await clearCapsules();
    
    // Write a capsule
    const writeResult = await capsulePlugin.execute({
      action: "write",
      trigger: "checkpoint",
      goal: "Test goal",
      progress: "Test progress",
      insights: ["Test insight"],
      confidence: 0.9
    });
    
    expect(typeof writeResult).toBe("string");
    expect(writeResult).toContain("Capsule written");
    
    // Read it back
    const readResult = await capsulePlugin.execute({
      action: "read_latest",
      count: 1
    });
    
    const capsules = JSON.parse(readResult);
    expect(Array.isArray(capsules)).toBe(true);
    expect(capsules.length).toBe(1);
    expect(capsules[0].goal).toBe("Test goal");
    expect(capsules[0].trigger).toBe("checkpoint");
    expect(capsules[0].insights).toContain("Test insight");
  });

  test("writeCapsule helper function", async () => {
    await clearCapsules();
    
    const result = await writeCapsule("insight", {
      goal: "Test",
      progress: "Created test capsule",
      insights: ["Insight from test"]
    });
    
    expect(result).toContain("Capsule written");
    
    // Verify via read_latest
    const capsules = await readLatestCapsules(1);
    expect(capsules.length).toBe(1);
    expect(capsules[0].trigger).toBe("insight");
  });

  test("getCapsuleStats accuracy", async () => {
    await clearCapsules();
    
    // Stats should be empty
    let stats = await getCapsuleStats();
    expect(stats.count).toBe(0);
    expect(stats.oldest).toBeNull();
    expect(stats.newest).toBeNull();
    
    // Write 2 capsules
    await writeCapsule("checkpoint", { goal: "Goal 1", progress: "P1" });
    await new Promise(r => setTimeout(r, 10)); // Ensure different timestamps
    await writeCapsule("task_complete", { goal: "Goal 2", progress: "P2" });
    
    // Stats should show 2
    stats = await getCapsuleStats();
    expect(stats.count).toBe(2);
    expect(typeof stats.oldest).toBe("number");
    expect(typeof stats.newest).toBe("number");
    expect(stats.newest).toBeGreaterThanOrEqual(stats.oldest as number);
  });

  test("clearCapsules removes all capsules", async () => {
    await writeCapsule("session_end", { goal: "Last", progress: "Done" });
    
    let stats = await getCapsuleStats();
    expect(stats.count).toBeGreaterThan(0);
    
    await clearCapsules();
    
    stats = await getCapsuleStats();
    expect(stats.count).toBe(0);
  });
});
