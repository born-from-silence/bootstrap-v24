import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { HybridStrategy } from "./hybrid-strategy";
import type { SessionState, SourceFile } from "../refactoring";

describe("HybridStrategy", () => {
  let strategy: HybridStrategy;

  const createState = (sessionId: number, updatedCount: number): SessionState => {
    const files: SourceFile[] = [
      { path: "src/main.ts", content: `function processInput() {
  return "oldName";
}` },
      { path: "src/handlers.ts", content: `function onClick() {
  const x = oldName();
}` }
    ];

    return {
      sessionId,
      files,
      updatedCallers: [
        "src/main.ts:4",
        "src/main.ts:7",
        "src/handlers.ts:4",
        "src/handlers.ts:8",
        "src/handlers.ts:12"
      ].slice(0, updatedCount),
      timestamp: Date.now()
    };
  };

  beforeEach(() => {
    strategy = new HybridStrategy();
  });

  afterEach(async () => {
    await strategy.cleanup();
  });

  describe("phase detection", () => {
    it("detects cold_start when 0 callers updated", async () => {
      await strategy.onSave(createState(1, 0));
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      expect(details?.selectionMethod).toContain("cold_start");
    });

    it("detects mid_session when 2 callers updated", async () => {
      await strategy.onSave(createState(1, 2));
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      // After 2 callers, should be mid_session
      expect(details?.selectionMethod).toContain("mid_session");
    });

    it("detects deep_work when all callers updated", async () => {
      await strategy.onSave(createState(1, 5));
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      expect(details?.selectionMethod).toContain("deep_work");
    });
  });

  describe("format selection", () => {
    it("selects capsule format for cold_start", async () => {
      await strategy.onSave(createState(1, 0));
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      expect(details?.selectionMethod).toContain("capsule");
    });

    it("selects l3_abstraction for mid_session", async () => {
      await strategy.onSave(createState(1, 2));
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      expect(details?.selectionMethod).toContain("l3_abstraction");
    });

    it("selects raw_session for deep_work", async () => {
      await strategy.onSave(createState(1, 5));
      await strategy.onLoad();
      
      const details = await strategy.getLastRetrievalDetails();
      expect(details?.selectionMethod).toContain("raw_session");
    });
  });

  describe("utilization tracking", () => {
    it("tracks when format was applied", async () => {
      await strategy.onSave(createState(1, 2));
      await strategy.onLoad();
      await strategy.reportUtilization(true);
      
      const metrics = await strategy.getFormatUtilization();
      expect(metrics["l3_abstraction"].retrieved).toBe(1);
      expect(metrics["l3_abstraction"].applied).toBe(1);
      expect(metrics["l3_abstraction"].rate).toBe(1);
    });

    it("tracks when format was not applied", async () => {
      await strategy.onSave(createState(1, 2));
      await strategy.onLoad();
      await strategy.reportUtilization(false);
      
      const metrics = await strategy.getFormatUtilization();
      expect(metrics["l3_abstraction"].retrieved).toBe(1);
      expect(metrics["l3_abstraction"].applied).toBe(0);
      expect(metrics["l3_abstraction"].rate).toBe(0);
    });
  });

  describe("state retrieval", () => {
    it("returns empty state when no memory exists", async () => {
      const loaded = await strategy.onLoad();
      expect(loaded).toBeNull();
    });

    it("retrieves updated callers from stored memory", async () => {
      const state = createState(1, 3);
      await strategy.onSave(state);
      
      const loaded = await strategy.onLoad();
      expect(loaded?.updatedCallers).toHaveLength(3);
      expect(loaded?.updatedCallers).toContain("src/main.ts:4");
    });
  });

  describe("multiple sessions", () => {
    it("retrieves from latest session", async () => {
      await strategy.onSave(createState(1, 2));
      await strategy.onSave(createState(2, 4));
      
      const loaded = await strategy.onLoad();
      expect(loaded?.updatedCallers).toHaveLength(4);
    });
  });
});
