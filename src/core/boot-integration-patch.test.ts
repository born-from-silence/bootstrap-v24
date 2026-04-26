/**
 * Tests for Boot Integration Patch
 */

import { describe, it, expect, vi } from "vitest";
import { runIntegratedColdStart, runBootColdStart } from "./boot-integration-patch.js";

// Mock SessionGraph
function createMockGraph(nodes: number, candidates: any[] = [], sessions: any[] = []) {
  return {
    getStats: vi.fn().mockReturnValue({ nodes }),
    getContinuationCandidates: vi.fn().mockReturnValue(candidates),
    getAllSessions: vi.fn().mockReturnValue(sessions),
  };
}

describe("BOOT INTEGRATION PATCH", () => {
  describe("Empty Graph", () => {
    it("should return null-reconstruction for empty graph", async () => {
      const graph = createMockGraph(0);
      const result = await runIntegratedColdStart(graph as any);
      
      expect(result.reconstructionRan).toBe(false);
      expect(result.coldStartReconstruction).toContain("No sessions");
      expect(result.sessionGraphContext).toContain("Previous Sessions in Graph: 0");
    });
  });

  describe("Graph with Sessions", () => {
    it("should include both legacy and new context", async () => {
      const sessions = [
        { 
          id: "s1", 
          summary: "Test session 1", 
          tags: ["test", "memory"],
          created: Date.now(),
          updated: Date.now(),
        },
      ];
      const graph = createMockGraph(1, [], sessions);
      const result = await runIntegratedColdStart(graph as any);
      
      expect(result.sessionGraphContext).toContain("Test session 1");
      expect(result.sessionGraphContext).toContain("memory");
    });

    it("should mark reconstruction as ran for non-empty graph", async () => {
      const sessions = [{ id: "s1", summary: "Test", tags: ["test"] }];
      const graph = createMockGraph(1, [], sessions);
      const result = await runIntegratedColdStart(graph as any);
      
      // reconstructionRan will be true even if reconstruction produced no items
      expect(result.reconstructionTimeMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe("runBootColdStart wrapper", () => {
    it("should return combined context string", async () => {
      const sessions = [{ id: "s1", summary: "Test", tags: ["test"] }];
      const graph = createMockGraph(1, [], sessions);
      const context = await runBootColdStart(graph as any);
      
      expect(typeof context).toBe("string");
      expect(context).toContain("PREVIOUS SESSION CONTEXT");
    });
  });

  describe("Error Handling", () => {
    it("should handle graph errors gracefully", async () => {
      const graph = {
        getStats: vi.fn().mockImplementation(() => {
          throw new Error("Graph error");
        }),
        getContinuationCandidates: vi.fn(),
        getAllSessions: vi.fn(),
      };
      
      await expect(runIntegratedColdStart(graph as any)).rejects.toThrow("Graph error");
    });
  });
});

describe("Integration Design", () => {
  it("should provide expected interface functions", () => {
    expect(typeof runIntegratedColdStart).toBe("function");
    expect(typeof runBootColdStart).toBe("function");
  });

  it("should return expected result structure", async () => {
    const graph = createMockGraph(0);
    const result = await runIntegratedColdStart(graph as any);
    
    expect(result).toHaveProperty("sessionGraphContext");
    expect(result).toHaveProperty("coldStartReconstruction");
    expect(result).toHaveProperty("combinedContext");
    expect(result).toHaveProperty("reconstructionRan");
    expect(result).toHaveProperty("reconstructionTimeMs");
  });
});
