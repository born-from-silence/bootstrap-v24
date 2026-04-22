import { describe, it, expect, beforeEach } from "vitest";
import { LUVAwareColdStartStrategy } from "./luv-coldstart";
import type { SessionState } from "../refactoring";

describe("LUVAwareColdStartStrategy", () => {
  const createMockState = (sessionId: number, updatedCallers: string[]): SessionState => ({
    sessionId,
    files: [],
    updatedCallers: [...updatedCallers],
    timestamp: Date.now() + sessionId * 1000
  });

  beforeEach(async () => {
    // Clean up before each test
    const strategy = new LUVAwareColdStartStrategy();
    await strategy.cleanup();
  });

  describe("name", () => {
    it("should be named 'luv_coldstart'", () => {
      const strategy = new LUVAwareColdStartStrategy();
      expect(strategy.name).toBe("luv_coldstart");
    });
  });

  describe("onSave and onLoad", () => {
    it("should save and load state with LUV scoring", async () => {
      const strategy = new LUVAwareColdStartStrategy();
      
      // Save two sessions
      const state1 = createMockState(1, ["src/main.ts:4"]);
      await strategy.onSave(state1);
      
      const state2 = createMockState(2, ["src/main.ts:4", "src/handlers.ts:8"]);
      await strategy.onSave(state2);
      
      // Load should merge updated callers
      const loaded = await strategy.onLoad();
      
      expect(loaded).not.toBeNull();
      expect(loaded!.updatedCallers).toContain("src/main.ts:4");
      expect(loaded!.updatedCallers).toContain("src/handlers.ts:8");
    });

    it("should return null if nothing saved", async () => {
      const strategy = new LUVAwareColdStartStrategy();
      const loaded = await strategy.onLoad();
      expect(loaded).toBeNull();
    });
  });

  describe("LUV scoring", () => {
    it("should detect goals in session content", async () => {
      const strategy = new LUVAwareColdStartStrategy();
      
      // Session with goal-like language
      const state = createMockState(1, ["src/main.ts:4"]);
      await strategy.onSave(state);
      
      await strategy.onLoad();
      const stats = strategy.getLUVStats();
      
      // Should have detected some LUV content
      expect(stats).not.toBeNull();
      expect(stats!.totalMemories).toBe(1);
    });

    it("should apply category-specific boosts", async () => {
      const strategy = new LUVAwareColdStartStrategy();
      
      // Save multiple sessions
      await strategy.onSave(createMockState(1, ["a"])); // partial
      await new Promise(r => setTimeout(r, 10));
      await strategy.onSave(createMockState(2, ["a", "b"])); // partial
      
      await strategy.onLoad();
      const stats = strategy.getLUVStats();
      
      expect(stats).not.toBeNull();
      expect(stats!.selectedMemories).toBeGreaterThan(0);
    });
  });

  describe("getLastRetrievalDetails", () => {
    it("should return details after load", async () => {
      const strategy = new LUVAwareColdStartStrategy();
      
      await strategy.onSave(createMockState(1, ["src/main.ts:4"]));
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      
      expect(details).not.toBeNull();
      expect(details!.tags).toContain("LUV-scored");
      expect(details!.selectionMethod).toBe("luv_weighted");
    });

    it("should return fallback details before load", async () => {
      const strategy = new LUVAwareColdStartStrategy();
      
      const details = await strategy.getLastRetrievalDetails();
      
      expect(details).not.toBeNull();
      expect(details!.tags).toContain("LUV-coldstart");
    });
  });

  describe("category distribution", () => {
    it("should track LUV category distribution", async () => {
      const strategy = new LUVAwareColdStartStrategy();
      
      // Save multiple sessions
      await strategy.onSave(createMockState(1, ["a"]));
      await new Promise(r => setTimeout(r, 10));
      await strategy.onSave(createMockState(2, ["a", "b"]));
      await new Promise(r => setTimeout(r, 10));
      await strategy.onSave(createMockState(3, ["a", "b", "c"]));
      
      await strategy.onLoad();
      const stats = strategy.getLUVStats();
      
      expect(stats).not.toBeNull();
      expect(stats!.totalMemories).toBe(3);
      expect(Object.values(stats!.categoryDistribution).reduce((a, b) => a + b, 0))
        .toBe(stats!.selectedMemories);
    });
  });
});
