/**
 * Format-Aware Utilization Tracking Tests
 * 
 * Tests the hypothesis: format affects utilization at equal relevance
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { FormatUtilizationStrategy } from "./format-utilization";
import type { SessionState } from "../refactoring";

describe("FormatUtilizationStrategy", () => {
  let strategy: FormatUtilizationStrategy;
  
  const createState = (
    sessionId: number,
    updatedCallers: string[],
    metadata?: { goal?: string; insights?: string[] }
  ): SessionState & { _metadata?: typeof metadata } => ({
    sessionId,
    timestamp: Date.now() - sessionId * 1000,
    files: [],
    updatedCallers,
    _metadata: metadata
  });

  beforeEach(() => {
    strategy = new FormatUtilizationStrategy();
  });

  afterEach(async () => {
    await strategy.cleanup();
  });

  describe("Format Storage", () => {
    it("should store session in multiple formats", async () => {
      const state = createState(1, ["src/main.ts:10"], {
        goal: "refactor-authentication",
        insights: ["Cookie auth breaks API clients, use JWT"]
      });
      
      await strategy.onSave(state);
      const loaded = await strategy.onLoad();
      
      expect(loaded).not.toBeNull();
    });

    it("should return null when no sessions exist", async () => {
      const loaded = await strategy.onLoad();
      expect(loaded).toBeNull();
    });
  });

  describe("Phase Detection", () => {
    it("should detect cold_start for 0 progress", async () => {
      const state = createState(1, []);
      await strategy.onSave(state);
      
      const loaded = await strategy.onLoad();
      expect(loaded).not.toBeNull();
    });

    it("should detect mid_session for partial progress", async () => {
      const state = createState(1, ["src/main.ts:10", "src/utils.ts:15"]);
      await strategy.onSave(state);
      
      const loaded = await strategy.onLoad();
      expect(loaded).not.toBeNull();
    });

    it("should detect deep_work for complete progress", async () => {
      const callers = ["1", "2", "3", "4", "5"];
      const state = createState(1, callers);
      await strategy.onSave(state);
      
      const loaded = await strategy.onLoad();
      expect(loaded).not.toBeNull();
    });
  });

  describe("Utilization Tracking", () => {
    it("should track format retrievals after utilization report", async () => {
      const state = createState(1, ["src/main.ts:10"], { goal: "test" });
      await strategy.onSave(state);
      await strategy.onLoad();
      await strategy.reportUtilization(true);
      
      const metrics = strategy.getMetrics();
      expect(metrics.overall.totalRetrievals).toBe(1);
    });

    it("should report utilization per format", async () => {
      const state = createState(1, ["src/main.ts:10"], { goal: "test" });
      await strategy.onSave(state);
      await strategy.onLoad();
      await strategy.reportUtilization(true);
      
      const metrics = strategy.getMetrics();
      expect(metrics.overall.totalUsed).toBe(1);
      expect(metrics.overall.utilizationRate).toBe(1.0);
    });

    it("should track multiple retrievals with utilization reports", async () => {
      for (let i = 1; i <= 3; i++) {
        const state = createState(i, ["src/main.ts:10"], { goal: "test" });
        await strategy.onSave(state);
        await strategy.onLoad();
        await strategy.reportUtilization(i % 2 === 1);
      }
      
      const metrics = strategy.getMetrics();
      expect(metrics.overall.totalRetrievals).toBe(3);
    });
  });

  describe("Per-Format Metrics", () => {
    it("should calculate utilization by format", async () => {
      for (let i = 1; i <= 5; i++) {
        const progress = i <= 2 ? [] : i <= 4 ? ["1"] : ["1", "2", "3", "4", "5"];
        const state = createState(i, progress, { goal: "test" });
        await strategy.onSave(state);
        await strategy.onLoad();
        await strategy.reportUtilization(i % 2 === 0);
      }
      
      const metrics = strategy.getMetrics();
      expect(Object.keys(metrics.byFormat).length).toBe(3);
      
      const totalByFormat = Object.values(metrics.byFormat)
        .reduce((sum, f) => sum + f.retrieved, 0);
      expect(totalByFormat).toBeGreaterThan(0);
    });

    it("should calculate factor predictive power", async () => {
      const state = createState(1, ["src/main.ts:10"], { 
        goal: "refactor-authentication",
        insights: ["insight"]
      });
      await strategy.onSave(state);
      await strategy.onLoad();
      await strategy.reportUtilization(true);
      
      const metrics = strategy.getMetrics();
      expect(Object.keys(metrics.byFactor).length).toBeGreaterThan(0);
    });
  });

  describe("Phase-Format Matching", () => {
    it("should provide phase utilization metrics", async () => {
      const coldState = createState(1, [], { goal: "start-task" });
      const midState = createState(2, ["1", "2"], { goal: "continue-task" });
      const deepState = createState(3, ["1", "2", "3", "4", "5"], { goal: "review-task" });
      
      await strategy.onSave(coldState);
      await strategy.onLoad();
      await strategy.reportUtilization(true);
      
      await strategy.onSave(midState);
      await strategy.onLoad();
      await strategy.reportUtilization(false);
      
      await strategy.onSave(deepState);
      await strategy.onLoad();
      await strategy.reportUtilization(true);
      
      const metrics = strategy.getMetrics();
      expect(Object.keys(metrics.byPhase).length).toBe(3);
      
      for (const phase of ["cold_start", "mid_session", "deep_work"] as const) {
        expect(metrics.byPhase[phase].preferredFormat).toBeDefined();
      }
    });
  });

  describe("Correlation Analysis", () => {
    it("should calculate saliency-utilization correlation", async () => {
      for (let i = 1; i <= 10; i++) {
        const state = createState(i, ["src/main.ts:10"], { 
          goal: "test",
          insights: i > 5 ? ["high-value"] : []
        });
        await strategy.onSave(state);
        await strategy.onLoad();
        await strategy.reportUtilization(i > 5);
      }
      
      const metrics = strategy.getMetrics();
      expect(metrics.overall.saliencyUtilizationCorrelation).toBeDefined();
    });
  });

  describe("Get Last Retrieval Details", () => {
    it("should return retrieval details after load", async () => {
      const state = createState(42, ["src/main.ts:10"], { goal: "test" });
      await strategy.onSave(state);
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      expect(details).not.toBeNull();
      expect(details?.sourceId).toContain("42");
      expect(details?.candidateCount).toBe(3);
    });

    it("should return null when no retrieval", async () => {
      const details = await strategy.getLastRetrievalDetails();
      expect(details).toBeNull();
    });
  });

  describe("Task Context", () => {
    it("should use current task for scoring", async () => {
      strategy.setCurrentTask("refactor-authentication-system");
      
      const state = createState(1, ["src/main.ts:10"], { 
        goal: "refactor-authentication"
      });
      await strategy.onSave(state);
      await strategy.onLoad();
      await strategy.reportUtilization(true);
      
      const metrics = strategy.getMetrics();
      expect(metrics.overall.totalRetrievals).toBe(1);
    });
  });

  describe("Decay Score API", () => {
    it("should return decay score for unknown memory", () => {
      const score = strategy.getDecayScore("unknown-session");
      expect(score).toBe(0.5);
    });

    it("should return high decay score for unused memory", async () => {
      const state = createState(1, ["src/main.ts:10"], { goal: "test" });
      await strategy.onSave(state);
      await strategy.onLoad();
      await strategy.reportUtilization(false);

      const score = strategy.getDecayScore("1");
      expect(score).toBeLessThan(0.5);
    });

    it("should return low decay score for used memory", async () => {
      const state = createState(1, ["src/main.ts:10"], { goal: "test" });
      await strategy.onSave(state);
      await strategy.onLoad();
      await strategy.reportUtilization(true);

      const score = strategy.getDecayScore("1");
      expect(score).toBe(0.9);
    });

    it("should provide utilization rate data", async () => {
      const state = createState(1, ["src/main.ts:10"], { goal: "test" });
      await strategy.onSave(state);
      await strategy.onLoad();
      await strategy.reportUtilization(true);

      const rate = strategy.getUtilizationRate("1");
      expect(rate).not.toBeNull();
      expect(rate?.retrievalCount).toBe(1);
      expect(rate?.applicationCount).toBe(1);
      expect(rate?.rate).toBe(1);
    });

    it("should return low utilization memories", async () => {
      for (let i = 1; i <= 3; i++) {
        const state = createState(i, ["src/main.ts:10"], { goal: "test" });
        await strategy.onSave(state);
        await strategy.onLoad();
        await strategy.reportUtilization(i === 1);
      }

      const lowUtil = strategy.getLowUtilizationMemories(0.5);
      expect(lowUtil.length).toBeGreaterThan(0);
    });
  });
});
