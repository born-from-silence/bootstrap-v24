import { describe, it, expect } from "vitest";
import { MemorySystemTask, REFERENCE_IMPLEMENTATIONS, runContinuationBenchmark } from "./continuation";

describe("Task Continuation Benchmark", () => {
  describe("MemorySystemTask", () => {
    const task = new MemorySystemTask();

    it("should extract classes from code output", () => {
      const code = "class MemoryHierarchy { } class Helper { }";
      const parsed = task.parseOutput(code);
      
      expect(parsed.classes).toContain("MemoryHierarchy");
      expect(parsed.classes).toContain("Helper");
    });

    it("should extract interfaces from code output", () => {
      const code = "interface Config { } interface Settings { }";
      const parsed = task.parseOutput(code);
      
      expect(parsed.interfaces).toContain("Config");
      expect(parsed.interfaces).toContain("Settings");
    });

    it("should extract method signatures", () => {
      const code = "class X { store(): void {} }";
      const parsed = task.parseOutput(code);
      
      expect(parsed.methods).toContain("store");
    });

    it("should calculate similarity between outputs with shared elements", () => {
      const codeA = "class A { foo(): void {} }";
      const codeB = "class A { foo(): void {} bar(): void {} }";
      
      const sim = task.similarity(codeA, codeB);
      
      // Should be high similarity (same class and method)
      expect(sim).toBeGreaterThan(0.5);
    });

    it("should calculate low similarity for different outputs", () => {
      const codeA = "class A { foo(): void {} }";
      const codeB = "class B { bar(): void {} }";
      
      const sim = task.similarity(codeA, codeB);
      
      // Should be low or zero similarity
      expect(sim).toBeLessThan(0.5);
    });

    it("should detect contradictions (missing required elements)", () => {
      const output = "class WrongClass { }"; // Should be MemoryHierarchy
      const contradictions = task.checkContradictions(output, 1);
      
      expect(contradictions).toBeGreaterThan(0);
    });
  });

  describe("Continuation Metrics", () => {
    it("should return metrics for 'none' condition", async () => {
      const metrics = await runContinuationBenchmark("none");
      
      expect(metrics.memoryCondition).toBe("none");
      expect(metrics.taskId).toBe("implement_hierarchical_memory");
    });

    it("should return metrics for 'hierarchy' condition", async () => {
      const metrics = await runContinuationBenchmark("hierarchy");
      
      expect(metrics.memoryCondition).toBe("hierarchy");
    });
  });

  describe("Reference Implementations", () => {
    const task = new MemorySystemTask();

    it("Phase 1 should have MemoryHierarchy class", () => {
      const parsed = task.parseOutput(REFERENCE_IMPLEMENTATIONS[1]);
      expect(parsed.classes).toContain("MemoryHierarchy");
    });

    it("Phase 2 should maintain MemoryHierarchy class (continuation)", () => {
      const parsed = task.parseOutput(REFERENCE_IMPLEMENTATIONS[2]);
      expect(parsed.classes).toContain("MemoryHierarchy");
    });

    it("should show high similarity between Phase 1 and Phase 2", () => {
      const ref1 = REFERENCE_IMPLEMENTATIONS[1];
      const ref2 = REFERENCE_IMPLEMENTATIONS[2];
      
      const sim = task.similarity(ref1, ref2);
      
      // Phase 2 should continue Phase 1's work
      expect(sim).toBeGreaterThan(0.3);
    });
  });

  describe("Phase Requirements", () => {
    const task = new MemorySystemTask();

    it("Phase 1 should have design requirements", () => {
      const reqs = task.getPhaseRequirements(1);
      expect(reqs).toHaveLength(6);
      expect(reqs[0]).toContain("MemoryHierarchy");
    });

    it("Phase 2 should have implementation requirements", () => {
      const reqs = task.getPhaseRequirements(2);
      expect(reqs).toHaveLength(5);
      expect(reqs.some(r => r.includes("Implement"))).toBe(true);
    });

    it("Phase 3 should have integration requirements", () => {
      const reqs = task.getPhaseRequirements(3);
      expect(reqs.length).toBeGreaterThan(0);
    });
  });
});
