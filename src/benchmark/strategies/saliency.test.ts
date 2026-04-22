import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SaliencyStrategy } from "./saliency";
import type { SessionState } from "../refactoring";

describe("SaliencyStrategy", () => {
  let strategy: SaliencyStrategy;

  beforeEach(() => {
    strategy = new SaliencyStrategy();
  });

  afterEach(async () => {
    await strategy.cleanup();
  });

  const createTestState = (
    sessionId: number,
    timestamp: number,
    updatedCallers: string[],
    goal?: string,
    tags?: string[]
  ): SessionState => {
    return {
      sessionId,
      timestamp,
      files: [],
      updatedCallers,
      _metadata: goal ? {
        goal,
        tags: tags || ["task"]
      } : undefined
    } as SessionState;
  };

  it("should return null when no sessions exist", async () => {
    const loaded = await strategy.onLoad();
    expect(loaded).toBeNull();
    
    const details = await strategy.getLastRetrievalDetails();
    expect(details).toBeNull();
  });

  it("should save and load a single session", async () => {
    const state = createTestState(1, Date.now(), ["caller1"], "auth-refactor", ["auth"]);
    await strategy.onSave(state);

    const loaded = await strategy.onLoad();
    expect(loaded).toBeTruthy();
    expect(loaded?.updatedCallers).toContain("caller1");
  });

  it("should select most relevant session based on goal overlap", async () => {
    // Session 1: Authentication refactoring (older)
    const authSession = createTestState(
      1,
      Date.now() - 7200000, // 2 hours ago
      ["caller1"],
      "auth-refactor",
      ["auth", "refactor"]
    );

    // Session 2: Logging (more recent)
    const loggingSession = createTestState(
      2,
      Date.now() - 3600000, // 1 hour ago
      ["caller2"],
      "add-logging",
      ["logging"]
    );

    await strategy.onSave(authSession);
    await strategy.onSave(loggingSession);

    // Set task description that matches auth session
    strategy.setCurrentTask("Continue authentication refactoring");
    
    const loaded = await strategy.onLoad();
    const details = await strategy.getLastRetrievalDetails();

    expect(loaded).toBeTruthy();
    expect(details).toBeTruthy();
    expect(details?.candidateCount).toBe(2);
    
    // Should have retrieved auth session due to goal overlap
    // (auth appears in both task and session goal)
    expect(details?.selectedGoal).toBe("auth-refactor");
  });

  it("should fall back to recency when no goal match", async () => {
    const oldSession = createTestState(
      1,
      Date.now() - 7200000,
      ["caller1"],
      "unrelated-task",
      ["other"]
    );
    
    const newSession = createTestState(
      2,
      Date.now(),
      ["caller2"],
      "another-task",
      ["different"]
    );

    await strategy.onSave(oldSession);
    await strategy.onSave(newSession);

    strategy.setCurrentTask("totally unrelated work");

    const loaded = await strategy.onLoad();
    const details = await strategy.getLastRetrievalDetails();

    // With no goal overlap, recency bonus determines selection
    expect(details?.candidateCount).toBe(2);
    expect(loaded?.updatedCallers).toContain("caller2");
  });

  it("should cleanup all stored sessions", async () => {
    const state = createTestState(1, Date.now(), ["caller1"], "test", ["test"]);
    await strategy.onSave(state);

    // Verify save worked
    let loaded = await strategy.onLoad();
    expect(loaded).toBeTruthy();

    // Cleanup
    await strategy.cleanup();

    // After cleanup, should return null
    loaded = await strategy.onLoad();
    expect(loaded).toBeNull();
  });

  it("should expose retrieval details for metrics", async () => {
    const state = createTestState(
      1,
      Date.now(),
      ["caller1"],
      "refactor-task",
      ["refactor", "auth"]
    );
    await strategy.onSave(state);

    strategy.setCurrentTask("refactor auth system");
    await strategy.onLoad();

    const details = await strategy.getLastRetrievalDetails();
    expect(details).toBeTruthy();
    expect(details?.sourceId).toBe("session-1");
    expect(details?.relevanceScore).toBeGreaterThan(0);
    expect(details?.relevanceScore).toBeLessThanOrEqual(100);
    expect(details?.tags).toContain("refactor");
    expect(details?.selectedGoal).toBe("refactor-task");
    expect(details?.candidateCount).toBe(1);
  });
});
