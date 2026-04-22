/**
 * MultiFactorStrategy Tests
 * 
 * Tests the synthesis of sibling research findings.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { MultiFactorStrategy, PHASED_BOOSTS } from "./multi-factor";
import type { SessionState } from "../refactoring";

describe("MultiFactorStrategy", () => {
  let strategy: MultiFactorStrategy;
  
  beforeEach(async () => {
    strategy = new MultiFactorStrategy(2);
    await strategy.cleanup();
  });

  describe("Phase Detection", () => {
    it("should apply cold_start boosts correctly", () => {
      expect(PHASED_BOOSTS.cold_start.insight).toBeGreaterThan(
        PHASED_BOOSTS.cold_start.operational
      );
      expect(PHASED_BOOSTS.cold_start.config).toBeGreaterThan(1.0);
    });

    it("should apply planning boosts correctly", () => {
      expect(PHASED_BOOSTS.planning.constraint).toBeGreaterThan(
        PHASED_BOOSTS.planning.operational
      );
      expect(PHASED_BOOSTS.planning.goal).toBeGreaterThan(1.0);
    });

    it("should apply execution boosts correctly", () => {
      expect(PHASED_BOOSTS.execution.operational).toBeGreaterThan(
        PHASED_BOOSTS.execution.config
      );
      expect(PHASED_BOOSTS.execution.task_definition).toBeGreaterThan(1.0);
    });
  });

  describe("Storage and Retrieval", () => {
    it("should save and retrieve sessions", async () => {
      const state: SessionState = {
        sessionId: 1,
        files: [],
        updatedCallers: ["auth/login.ts:10"],
        timestamp: Date.now()
      };

      await strategy.onSave(state);
      const loaded = await strategy.onLoad();
      
      expect(loaded).toBeTruthy();
      expect(loaded?.updatedCallers).toContain("auth/login.ts:10");
    });

    it("should track retrieval count", async () => {
      const state1: SessionState = {
        sessionId: 1,
        files: [],
        updatedCallers: ["auth/login.ts:10"],
        timestamp: Date.now() - 1000
      };
      const state2: SessionState = {
        sessionId: 2,
        files: [],
        updatedCallers: [],
        timestamp: Date.now()
      };

      await strategy.onSave(state1);
      await strategy.onSave(state2);
      
      // First retrieval
      await strategy.onLoad();
      
      // Check retrieval details
      const details = await strategy.getLastRetrievalDetails();
      expect(details).toBeTruthy();
      expect(details?.selectionMethod).toMatch(/multi_factor/);
    });
  });

  describe("LUV Category Scoring", () => {
    it("should prioritize insight in cold_start phase", async () => {
      strategy.setPhase("cold_start");
      
      const state: SessionState = {
        sessionId: 1,
        files: [],
        updatedCallers: ["utils/insight.ts:5"],
        timestamp: Date.now()
      };
      
      await strategy.onSave(state);
      const loaded = await strategy.onLoad();
      
      expect(loaded).toBeTruthy();
    });
  });
});
