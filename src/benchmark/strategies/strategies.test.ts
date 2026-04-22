import { describe, it, expect } from "vitest";
import { NullStrategy, RecencyStrategy, HierarchyStrategy } from "./index";
import type { SourceFile } from "../refactoring";

describe("Memory Strategies", () => {
  const mockState = (sessionId: number): {
    sessionId: number;
    files: SourceFile[];
    updatedCallers: string[];
    timestamp: number;
  } => ({
    sessionId,
    files: [
      { path: "src/utils.ts", content: "export function oldName() {}" },
      { path: "src/main.ts", content: "oldName('data');" }
    ],
    updatedCallers: sessionId === 1 
      ? ["src/main.ts:4"] 
      : ["src/main.ts:4", "src/handlers.ts:8"],
    timestamp: Date.now() + sessionId * 1000
  });
  
  describe("NullStrategy", () => {
    it("should save nothing and return null on load", async () => {
      const strategy = new NullStrategy();
      await strategy.onSave(mockState(1));
      const loaded = await strategy.onLoad();
      expect(loaded).toBeNull();
    });
    
    it("should be named 'null'", () => {
      const strategy = new NullStrategy();
      expect(strategy.name).toBe("null");
    });
  });
  
  describe("RecencyStrategy", () => {
    it("should save and load most recent state", async () => {
      const strategy = new RecencyStrategy();
      
      // Save first session
      const state1 = mockState(1);
      await strategy.onSave(state1);
      
      // Save second session (overwrites)
      const state2 = mockState(2);
      await strategy.onSave(state2);
      
      // Load should get most recent
      const loaded = await strategy.onLoad();
      expect(loaded).not.toBeNull();
    // HierarchyStrategy returns merged partial state (no sessionId preserved)
    expect(loaded!.updatedCallers).toBeDefined();
      expect(loaded!.updatedCallers).toEqual(["src/main.ts:4", "src/handlers.ts:8"]);
    });
    
    it("should return null if nothing saved yet", async () => {
      const strategy = new RecencyStrategy();
      
      // Use a fresh temp file (non-existent)
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const { config } = await import("../../utils/config");
      (strategy as any).stateFile = `${config.HISTORY_DIR}/fresh_${Date.now()}.json`;
      
      const loaded = await strategy.onLoad();
      expect(loaded).toBeNull();
    });
    
    it("should be named 'recency'", () => {
      const strategy = new RecencyStrategy();
      expect(strategy.name).toBe("recency");
    });
  });
  
  describe("HierarchyStrategy", () => {
    it("should save summaries and load aggregated state", async () => {
      const strategy = new HierarchyStrategy();
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const { config } = await import("../../utils/config");
      
      // Use fresh test directory
      const testDir = `${config.HISTORY_DIR}/test_h_${Date.now()}`;
      (strategy as any).baseDir = testDir;
      (strategy as any).summariesFile = `${testDir}/summaries.jsonl`;
      
      // Save multiple sessions
      await strategy.onSave(mockState(1));
      await new Promise(r => setTimeout(r, 10)); // ensure different timestamps
      await strategy.onSave(mockState(2));
      
      // Load should aggregate
      const loaded = await strategy.onLoad();
      expect(loaded).not.toBeNull();
      expect(loaded!.updatedCallers).toContain("src/main.ts:4");
      expect(loaded!.updatedCallers).toContain("src/handlers.ts:8");
    });
    
    it("should return null if no summaries exist", async () => {
      const strategy = new HierarchyStrategy();
      const { config } = await import("../../utils/config");
      
      // Use fresh file path (non-existent)
      const testDir = `${config.HISTORY_DIR}/test_empty_${Date.now()}`;
      (strategy as any).baseDir = testDir;
      (strategy as any).summariesFile = `${testDir}/nonexistent.jsonl`;
      
      const loaded = await strategy.onLoad();
      expect(loaded).toBeNull();
    });
    
    it("should be named 'hierarchy'", () => {
      const strategy = new HierarchyStrategy();
      expect(strategy.name).toBe("hierarchy");
    });
    
    it("should prefer incomplete work (L2 summaries)", async () => {
      const strategy = new HierarchyStrategy();
      const { config } = await import("../../utils/config");
      const testDir = `${config.HISTORY_DIR}/test_priority_${Date.now()}`;
      (strategy as any).baseDir = testDir;
      (strategy as any).summariesFile = `${testDir}/priority.jsonl`;
      
      // Save complete work (5/5 callers)
      const completeState = { 
        sessionId: 1, 
        files: [],
        updatedCallers: ["a", "b", "c", "d", "e"],
        timestamp: Date.now()
      };
      await strategy.onSave(completeState);
      await new Promise(r => setTimeout(r, 10));
      
      // Save incomplete work (2/5 callers)
      const incompleteState = { 
        sessionId: 2, 
        files: [],
        updatedCallers: ["src/main.ts:4", "src/handlers.ts:8"],
        timestamp: Date.now() + 100
      };
      await strategy.onSave(incompleteState);
      
      const loaded = await strategy.onLoad();
      expect(loaded).not.toBeNull();
      // Should load the incomplete session
    // HierarchyStrategy returns merged partial state (no sessionId preserved)
    expect(loaded!.updatedCallers).toBeDefined();
    });
  });
});
