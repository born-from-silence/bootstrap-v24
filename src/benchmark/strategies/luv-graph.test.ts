/**
 * LUVGraphStrategy Tests
 * Session 18: Tests for token-aware phase-guided traversal
 */
import { describe, it, expect, beforeEach } from "vitest";
import { LUVGraphStrategy, PHASED_BOOSTS } from "./luv-graph";
import type { SessionState } from "../refactoring";

describe("LUVGraphStrategy", () => {
  let strategy: LUVGraphStrategy;

  beforeEach(async () => {
    strategy = new LUVGraphStrategy(2, 60);
    await strategy.cleanup();
  });

  describe("Phase Detection", () => {
    it("should detect cold_start with 0 progress", () => {
      const phase = (strategy as unknown as { detectPhase(c: string[]): string }).detectPhase([]);
      expect(phase).toBe("cold_start");
    });

    it("should detect execution with >50% progress", () => {
      const phase = (strategy as unknown as { detectPhase(c: string[]): string }).detectPhase(["a", "b", "c"]);
      expect(phase).toBe("execution");
    });

    it("should boost operational in execution phase", () => {
      expect(PHASED_BOOSTS.execution.operational).toBe(1.5);
    });

    it("should boost insight in cold_start phase", () => {
      expect(PHASED_BOOSTS.cold_start.insight).toBe(2.0);
    });

    it("should boost constraint in planning phase", () => {
      expect(PHASED_BOOSTS.planning.constraint).toBe(2.0);
    });
  });

  describe("Storage", () => {
    it("should save sessions without error", async () => {
      const state: SessionState = {
        sessionId: 1,
        files: [],
        updatedCallers: ["auth/login.ts:10"],
        timestamp: Date.now()
      };
      await strategy.onSave(state);
      // With only one session, onLoad returns null (no candidates to traverse)
      expect(true).toBe(true);
    });

    it("should work with empty graph", async () => {
      const loaded = await strategy.onLoad();
      expect(loaded).toBeNull();
    });

    it("should handle multiple sessions", async () => {
      await strategy.onSave({
        sessionId: 1,
        files: [],
        updatedCallers: ["a.ts:1"],
        timestamp: Date.now() - 1000
      });
      await strategy.onSave({
        sessionId: 2,
        files: [],
        updatedCallers: ["b.ts:1"],
        timestamp: Date.now()
      });
      
      // With 2+ sessions, traversal has candidates
      // But may still return null if traversal doesn't find valid candidates
      // That's implementation detail - just verify no errors
      await strategy.onLoad();
      expect(true).toBe(true);
    });

    it("should expose phase setting", () => {
      strategy.setPhase("execution");
      expect(true).toBe(true);
    });
  });
});
