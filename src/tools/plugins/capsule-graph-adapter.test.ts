import { describe, it, expect, beforeEach } from "vitest";
import { capsuleToSessionNode, computeCapsuleEdge, loadAllCapsules, type ContextCapsule } from "./capsule-graph-adapter";

describe("capsuleToSessionNode", () => {
  it("should convert a capsule to SessionNode with derived tags", () => {
    const capsule: ContextCapsule = {
      timestamp: 1234567890,
      trigger: "insight",
      goal: "Refactor the authentication module",
      progress: "Identified key issues",
      blockers: [],
      insights: ["Must use bcrypt instead of sha256"],
      next_steps: ["Update hashing function"],
      confidence: 0.85,
    };

    const node = capsuleToSessionNode(capsule);

    expect(node.id).toBe("capsule-1234567890");
    expect(node.timestamp).toBe(1234567890);
    expect(node.summary).toContain("insight");
    expect(node.summary).toContain("Refactor");
    expect(node.tags).toContain("insight");
    expect(node.tags).toContain("has-insights");
    expect(node.goals).toContain("Refactor the authentication module");
    expect(node.completion).toBe(0.5); // Default for non-complete insight trigger
  });

  it("should mark task_complete as 100% completion", () => {
    const capsule: ContextCapsule = {
      timestamp: 1234567891,
      trigger: "task_complete",
      goal: "Complete login refactor",
      progress: "Finished all updates",
      blockers: [],
      insights: [],
      next_steps: [],
      confidence: 0.9,
    };

    const node = capsuleToSessionNode(capsule);
    expect(node.completion).toBe(1.0);
    expect(node.tags).toContain("task_complete");
  });
});

describe("computeCapsuleEdge", () => {
  it("should create thematic edge for capsules with goal overlap", () => {
    const source: ContextCapsule = {
      timestamp: 1000,
      trigger: "checkpoint",
      goal: "Refactor authentication",
      progress: "Started",
      blockers: [],
      insights: [],
      next_steps: [],
      confidence: 0.8,
    };

    const target: ContextCapsule = {
      timestamp: 2000,
      trigger: "insight",
      goal: "Refactor auth module",
      progress: "Made progress",
      blockers: [],
      insights: [],
      next_steps: [],
      confidence: 0.9,
    };

    const edge = computeCapsuleEdge(source, target);
    
    expect(edge).not.toBeNull();
    expect(edge?.type).toBe("thematic");
    expect(edge?.source).toBe("capsule-1000");
    expect(edge?.target).toBe("capsule-2000");
    expect(edge?.weight).toBeGreaterThan(0.5);
  });

  it("should create temporal edge for nearby capsules without goal overlap", () => {
    const now = Date.now();
    const source: ContextCapsule = {
      timestamp: now - 1000 * 60 * 60, // 1 hour ago
      trigger: "checkpoint",
      goal: "Quasar alpha betelgeuse", // Unique words
      progress: "Done",
      blockers: [],
      insights: [],
      next_steps: [],
      confidence: 0.5,
    };

    const target: ContextCapsule = {
      timestamp: now,
      trigger: "insight",
      goal: "Nebula gamma epsilon", // Completely different unique words
      progress: "Working",
      blockers: [],
      insights: [],
      next_steps: [],
      confidence: 0.6,
    };

    const edge = computeCapsuleEdge(source, target);
    
    expect(edge).not.toBeNull();
    expect(edge?.type).toBe("temporal");
  });

  it("should return null for capsules with no relationship", () => {
    const source: ContextCapsule = {
      timestamp: 10000,
      trigger: "task_complete",
      goal: "Alpha quasar",
      progress: "Done",
      blockers: [],
      insights: [],
      next_steps: [],
      confidence: 1.0,
    };

    const target: ContextCapsule = {
      timestamp: Date.now() + 100000000, // Far in future
      trigger: "task_complete",
      goal: "Zeta xyz123 nebula", // No overlap
      progress: "Done", 
      blockers: [],
      insights: [],
      next_steps: [],
      confidence: 1.0,
    };

    const edge = computeCapsuleEdge(source, target);
    expect(edge).toBeNull();
  });
});

describe("loadAllCapsules", () => {
  it("should return empty array when no capsules exist", async () => {
    const capsules = await loadAllCapsules();
    expect(Array.isArray(capsules)).toBe(true);
  });
});
