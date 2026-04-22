import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GraphStrategy } from "./graph";

describe("GraphStrategy - Fixed Semantic Selection", () => {
  let strategy: GraphStrategy;

  beforeEach(() => {
    strategy = new GraphStrategy(2);
  });

  afterEach(async () => {
    await strategy.cleanup();
  });

  it("selects most relevant session, not just most recent", async () => {
    // Session 1: Authentication task
    const authSession = {
      sessionId: 1,
      timestamp: Date.now() - 7200000, // 2 hours ago
      files: [],
      updatedCallers: ["src/auth.ts:1", "src/auth.ts:2"],
      _metadata: {
        goal: "refactor-authentication",
        tags: ["auth", "login", "refactor"]
      }
    };

    // Session 2: Logging task (more recent)
    const loggingSession = {
      sessionId: 2,
      timestamp: Date.now() - 3600000, // 1 hour ago
      files: [],
      updatedCallers: ["src/logger.ts:1"],
      _metadata: {
        goal: "add-logging",
        tags: ["logging", "observability"]
      }
    };

    // Save both sessions
    await strategy.onSave(authSession);
    await strategy.onSave(loggingSession);

    // Current task is about authentication
    strategy.setCurrentTask("Continue authentication refactoring");
    
    // Load should prefer auth session despite being older
    const loaded = await strategy.onLoad();
    const details = await strategy.getLastRetrievalDetails();

    expect(details).not.toBeNull();
    expect(details?.sourceId).toBe("session-1"); // NOT session-2
    expect(details?.relevanceScore).toBeGreaterThan(0.1);
  });

  it("scores sessions by task relevance using tags and goals", async () => {
    const session1 = {
      sessionId: 1,
      timestamp: Date.now() - 7200000,
      files: [],
      updatedCallers: ["src/auth.ts:1"],
      _metadata: {
        goal: "refactor-authentication",
        tags: ["auth", "refactor", "security"]
      }
    };

    const session2 = {
      sessionId: 2,
      timestamp: Date.now() - 3600000,
      files: [],
      updatedCallers: ["src/logger.ts:1"],
      _metadata: {
        goal: "instrument-monitoring",
        tags: ["logging", "metrics", "performance"]
      }
    };

    await strategy.onSave(session1);
    await strategy.onSave(session2);

    // Query for "refactor" should prefer session 1
    strategy.setCurrentTask("refactor code");
    await strategy.onLoad();
    const details1 = await strategy.getLastRetrievalDetails();
    expect(details1?.sourceId).toBe("session-1");

    // Switch to "logging" task
    await strategy.cleanup();
    strategy = new GraphStrategy(2);
    await strategy.onSave(session1);
    await strategy.onSave(session2);
    
    strategy.setCurrentTask("improve logging");
    await strategy.onLoad();
    const details2 = await strategy.getLastRetrievalDetails();
    expect(details2?.sourceId).toBe("session-2");
  });

  it("finds connected sessions within traversal depth", async () => {
    const session1 = {
      sessionId: 1,
      timestamp: Date.now() - 7200000,
      files: [],
      updatedCallers: ["src/a.ts:1"],
      _metadata: {
        goal: "base-task",
        tags: ["a", "b"]
      }
    };

    const session2 = {
      sessionId: 2,
      timestamp: Date.now() - 3600000,
      files: [],
      updatedCallers: ["src/b.ts:1"],
      _metadata: {
        goal: "base-task", // Same goal creates edge
        tags: ["a", "b"]
      }
    };

    await strategy.onSave(session1);
    await strategy.onSave(session2);

    strategy.setCurrentTask("continue base task");
    await strategy.onLoad();
    const details = await strategy.getLastRetrievalDetails();

    // Should have considered both sessions
    expect(details?.candidateCount).toBeGreaterThanOrEqual(2);
  });

  it("returns null when no sessions exist", async () => {
    strategy.setCurrentTask("any task");
    const loaded = await strategy.onLoad();
    expect(loaded).toBeNull();
  });

  it("handles cleanup correctly", async () => {
    const session = {
      sessionId: 1,
      timestamp: Date.now(),
      files: [],
      updatedCallers: ["src/test.ts:1"],
      _metadata: {
        goal: "test-task",
        tags: ["test"]
      }
    };

    await strategy.onSave(session);
    await strategy.cleanup();
    
    strategy.setCurrentTask("test task");
    const loaded = await strategy.onLoad();
    expect(loaded).toBeNull();
  });
});
