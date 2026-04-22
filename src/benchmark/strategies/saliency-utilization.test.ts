import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SaliencyUtilizationStrategy } from "./saliency-utilization";
import type { SessionState } from "../refactoring";

describe("SaliencyUtilizationStrategy", () => {
  let strategy: SaliencyUtilizationStrategy;

  const createState = (
    sessionId: number,
    goal: string,
    tags: string[],
    insights: string[] = [],
    callers: string[] = []
  ): SessionState & { _metadata: { goal: string; tags: string[]; insights?: string[] } } => ({
    sessionId,
    timestamp: Date.now() - sessionId * 1000,
    files: [],
    updatedCallers: callers,
    _metadata: { goal, tags, insights }
  });

  beforeEach(() => {
    strategy = new SaliencyUtilizationStrategy();
  });

  afterEach(async () => {
    await strategy.cleanup();
  });

  describe("Basic Operations", () => {
    it("should save and load sessions", async () => {
      const state = createState(1, "refactor-authentication", ["auth", "refactor"]);
      await strategy.onSave(state);

      strategy.setCurrentTask("continue authentication refactoring");
      const loaded = await strategy.onLoad();

      expect(loaded).not.toBeNull();
    });

    it("should return null when no sessions exist", async () => {
      strategy.setCurrentTask("any task");
      const loaded = await strategy.onLoad();

      expect(loaded).toBeNull();
    });
  });

  describe("Utilization Tracking", () => {
    it("should track retrievals in hit log", async () => {
      // Save a session
      const state = createState(1, "refactor-authentication", ["auth"]);
      await strategy.onSave(state);

      // Load it
      strategy.setCurrentTask("work on auth");
      await strategy.onLoad();

      // Check hit log
      const hitLog = strategy.getHitLog();
      expect(hitLog.length).toBe(1);
      expect(hitLog[0]!.wasUsed).toBe(false); // Initially not used
      expect(hitLog[0]!.taskDescription).toBe("work on auth");
    });

    it("should report utilization and update hit log", async () => {
      // Save and load a session
      const state = createState(1, "refactor-authentication", ["auth"]);
      await strategy.onSave(state);

      strategy.setCurrentTask("work on auth");
      await strategy.onLoad();

      const sessionId = strategy.getHitLog()[0]!.sessionId;

      // Report it was used
      await strategy.reportUtilization(sessionId, true);

      // Check it was updated
      const hitLog = strategy.getHitLog();
      expect(hitLog[0]!.wasUsed).toBe(true);
      expect(hitLog[0]!.lastReportedAt).toBeDefined();
    });

    it("should calculate utilization metrics correctly", async () => {
      // Simulate 3 retrievals
      for (let i = 1; i <= 3; i++) {
        const state = createState(i, "task", ["tag"]);
        await strategy.onSave(state);
      }

      strategy.setCurrentTask("task");

      // Load 3 times
      await strategy.onLoad();
      const id1 = strategy.getHitLog()[0]!.sessionId;
      
      await strategy.onLoad();
      const id2 = strategy.getHitLog()[1]!.sessionId;
      
      await strategy.onLoad();

      // Report first two as used, third not
      await strategy.reportUtilization(id1, true);
      await strategy.reportUtilization(id2, true);

      const metrics = strategy.getUtilizationMetrics();
      expect(metrics.totalRetrievals).toBe(3);
      expect(metrics.totalUsed).toBe(2);
      expect(metrics.utilizationRate).toBeCloseTo(2/3, 2);
    });

    it("should handle late utilization reports", async () => {
      // When we report utilization for a session that was fetched,
      // the existing entry gets updated (not a new one created)
      const state = createState(1, "task", ["tag"]);
      await strategy.onSave(state);

      await strategy.onLoad();

      // Report the same session (updates existing entry)
      const sessionId = strategy.getHitLog()[0]!.sessionId;
      await strategy.reportUtilization(sessionId, true);

      const hitLog = strategy.getHitLog();
      expect(hitLog.length).toBe(1); // Same entry, updated
      expect(hitLog[0]!.wasUsed).toBe(true);
    });

    it("should create new entry for unknown session reports", async () => {
      // If we report for a session never fetched, create new entry
      await strategy.reportUtilization("session-unknown", true);

      const hitLog = strategy.getHitLog();
      expect(hitLog.length).toBe(1);
      expect(hitLog[0]!.sessionId).toBe("session-unknown");
    });
  });

  describe("Session Selection", () => {
    it("should prefer sessions matching current task goal", async () => {
      // Save two sessions with different goals
      const authSession = createState(1, "refactor-authentication", ["auth"], ["insight"]);
      const loggingSession = createState(2, "add-logging", ["logging"]);

      await strategy.onSave(authSession);
      await strategy.onSave(loggingSession);

      // Load with auth-related task
      strategy.setCurrentTask("fix authentication login bug");
      await strategy.onLoad();

      const hitLog = strategy.getHitLog();
      expect(hitLog[0]!.sessionId).toContain("session-1");
    });

    it("should select sessions with insights for exploration tasks", async () => {
      const noInsight = createState(1, "simple-task", ["task"]);
      const withInsight = createState(2, "auth-task", ["auth"], ["dead-end-auth"]);

      await strategy.onSave(noInsight);
      await strategy.onSave(withInsight);

      strategy.setCurrentTask("explore authentication options");
      await strategy.onLoad();

      const hitLog = strategy.getHitLog();
      // Should prefer insight-containing session
      expect(hitLog[0]!.sessionId).toContain("session-2");
    });
  });

  describe("Insights Preservation", () => {
    it("should preserve and retrieve insights", async () => {
      const state = createState(1, "explore-task", ["explore"], ["circular-dependency", "auth-broken"]);
      await strategy.onSave(state);

      strategy.setCurrentTask("continue exploration");
      await strategy.onLoad();

      const insights = strategy.getLastRetrievedInsights();
      expect(insights).toContain("circular-dependency");
      expect(insights).toContain("auth-broken");
    });
  });

  describe("Retrieval Details", () => {
    it("should provide detailed retrieval info", async () => {
      const state = createState(1, "auth-task", ["auth", "security"]);
      await strategy.onSave(state);

      strategy.setCurrentTask("auth work");
      await strategy.onLoad();

      const details = await strategy.getLastRetrievalDetails();
      expect(details).not.toBeNull();
      expect(details!.sourceId).toContain("session-1");
      expect(details!.candidateCount).toBe(1);
      expect(details!.selectionMethod).toBe("saliency-with-tracking");
      expect(details!.relevanceScore).toBeGreaterThan(0);
    });
  });
});
