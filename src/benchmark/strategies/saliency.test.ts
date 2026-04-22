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

  const createSession = (
    sessionId: number,
    timestamp: number,
    callers: string[],
    goal: string = "refactoring-task",
    tags: string[] = ["refactor", "task"]
  ): SessionState & { _metadata: { goal: string; tags: string[] } } => ({
    sessionId,
    timestamp,
    files: [],
    updatedCallers: callers,
    _metadata: { goal, tags }
  });

  it("returns null when no sessions", async () => {
    const loaded = await strategy.onLoad();
    expect(loaded).toBeNull();
    const details = await strategy.getLastRetrievalDetails();
    expect(details).toBeNull();
  });

  it("saves and loads single session", async () => {
    const state = createSession(1, Date.now(), ["caller1"], "auth-refactor", ["auth"]);
    await strategy.onSave(state);

    const loaded = await strategy.onLoad();
    expect(loaded).toBeTruthy();
    expect(loaded?.updatedCallers).toContain("caller1");
  });

  it("selects relevant session over recent", async () => {
    const authSession = createSession(1, Date.now() - 7200000, ["caller1"], "auth-refactor", ["auth", "refactor"]);
    const loggingSession = createSession(2, Date.now() - 3600000, ["caller2"], "add-logging", ["logging"]);

    await strategy.onSave(authSession);
    await strategy.onSave(loggingSession);

    strategy.setCurrentTask("Continue authentication refactoring");
    
    const loaded = await strategy.onLoad();
    const details = await strategy.getLastRetrievalDetails();

    expect(details?.candidateCount).toBe(2);
    // Should prefer auth (relevant) over logging (recent)
    expect(details?.goals?.[0]).toBe("auth-refactor");
  });

  it("falls back to recency when no match", async () => {
    const oldSession = createSession(1, Date.now() - 7200000, ["caller1"], "task-a", ["other"]);
    const newSession = createSession(2, Date.now(), ["caller2"], "task-b", ["different"]);

    await strategy.onSave(oldSession);
    await strategy.onSave(newSession);

    strategy.setCurrentTask("unrelated work");
    const loaded = await strategy.onLoad();
    const details = await strategy.getLastRetrievalDetails();

    expect(details?.candidateCount).toBe(2);
    expect(loaded?.updatedCallers).toContain("caller2");
  });

  it("exposes retrieval details for metrics", async () => {
    const state = createSession(1, Date.now(), ["caller1"], "my-task", ["refactor", "auth"]);
    await strategy.onSave(state);

    strategy.setCurrentTask("refactor auth system");
    await strategy.onLoad();

    const details = await strategy.getLastRetrievalDetails();
    expect(details?.sourceId).toBe("session-1");
    expect(details?.relevanceScore).toBeGreaterThan(0);
    expect(details?.relevanceScore).toBeLessThanOrEqual(1);
    expect(details?.tags).toContain("refactor");
    expect(details?.goals?.[0]).toBe("my-task");
    expect(details?.candidateCount).toBe(1);
    expect(details?.selectionMethod).toBe("saliency-semantic");
  });
});
