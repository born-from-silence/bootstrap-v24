import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { RecencyStrategy } from "./recency";
import type { SessionState } from "../refactoring";

describe("RecencyStrategy - Multi-Session Behavior", () => {
  let strategy: RecencyStrategy;

  beforeEach(() => {
    strategy = new RecencyStrategy();
  });

  afterEach(async () => {
    await strategy.cleanup();
  });

  const createSession = (id: number, timestamp: number, callers: string[]): SessionState => ({
    sessionId: id,
    timestamp,
    files: [],
    updatedCallers: callers
  });

  it("ONLY SAVES ONE SESSION - overwrites previous sessions", async () => {
    const session1 = createSession(1, Date.now() - 7200000, ["caller1"]);
    const session2 = createSession(2, Date.now() - 3600000, ["caller2"]);
    const session3 = createSession(3, Date.now(), ["caller3"]);

    // Save 3 sessions
    await strategy.onSave(session1);
    await strategy.onSave(session2);
    await strategy.onSave(session3);

    // Load returns ONLY the last one
    const loaded = await strategy.onLoad();
    
    // This is the FLAW: it only keeps the most recent
    // All other sessions are LOST
    expect(loaded?.updatedCallers).toEqual(["caller3"]);
    expect(loaded?.updatedCallers).not.toContain("caller1");
    expect(loaded?.updatedCallers).not.toContain("caller2");
  });

  it("cannot retrieve older sessions because it overwrites them", async () => {
    const oldSession = createSession(1, Date.now() - 7200000, ["old-task"]);
    const recentSession = createSession(2, Date.now() - 3600000, ["recent-task"]);

    await strategy.onSave(oldSession);
    await strategy.onSave(recentSession);

    const loaded = await strategy.onLoad();
    
    // The old session is GONE - completely overwritten
    expect(loaded?.updatedCallers).toEqual(["recent-task"]);
    expect(loaded?.updatedCallers).not.toContain("old-task");
  });
});
