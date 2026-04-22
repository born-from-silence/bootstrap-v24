/**
 * Category Count Benchmark
 * 
 * Tests: Do fewer categories achieve same retention?
 * 
 * Compares:
 * - 1 category: Config-only baseline
 * - 3 categories: Config, Normative, Meta, Operational
 * - 8 categories: Full Universal LUV
 * 
 * Key insight from v24a Session 15: Multi-pattern matching required for detection.
 * Test content includes multiple patterns to exceed threshold.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SimplifiedLUVDetector, SimplifiedLUVProvider, SimpleLUVCategory } from "./simplified-luv-provider";
import type { UtilizationDecayProvider, MemoryEntry } from "../forgetting/unified-retention";

/** Mock base provider for testing */
class MockBaseProvider implements UtilizationDecayProvider {
  private scores = new Map<string, number>();
  private utilization = new Map<string, { retrievals: number; applications: number }>();

  registerMemory(id: string, memory: MemoryEntry): void {
    this.scores.set(id, 0.5);
    this.utilization.set(id, { retrievals: 0, applications: 0 });
  }

  reportUtilization(id: string, wasUtilized: boolean): void {
    const data = this.utilization.get(id);
    if (data) {
      data.retrievals++;
      if (wasUtilized) data.applications++;
    }
  }

  getDecayScore(id: string): number {
    return this.scores.get(id) ?? 0.5;
  }

  getUtilizationRate(id: string) {
    const data = this.utilization.get(id);
    return data ? {
      retrievalCount: data.retrievals,
      applicationCount: data.applications,
      rate: data.retrievals > 0 ? data.applications / data.retrievals : 0,
      lastRetrieved: Date.now(),
    } : null;
  }

  setScore(id: string, score: number): void {
    this.scores.set(id, score);
  }
}

describe("Category Count Falsification", () => {
  let baseProvider: MockBaseProvider;
  let simplifiedProvider: SimplifiedLUVProvider;
  let detector: SimplifiedLUVDetector;

  beforeEach(() => {
    baseProvider = new MockBaseProvider();
    simplifiedProvider = new SimplifiedLUVProvider(baseProvider, { threshold: 0.5 });
    detector = new SimplifiedLUVDetector(0.5);
  });

  describe("SimplifiedLUVDetector", () => {
    it("should detect config memories", () => {
      // Multiple patterns needed to exceed threshold (v24a insight)
      const testCases = [
        { 
          content: "NODE_ENV=production DATABASE_URL=postgres://localhost PORT=3000", 
          expected: "config",
          reason: "Multiple env vars = multiple patterns"
        },
        { 
          content: "const SCHEMA = { users: { id: primaryKey } } base_url = /api/v1", 
          expected: "config",
          reason: "schema + primary_key + base_url patterns"
        },
      ];

      for (const tc of testCases) {
        const result = detector.detect(tc.content);
        expect(result.isLUV).toBe(true);
        expect(result.category).toBe(tc.expected);
      }
    });

    it("should detect normative memories (goals, constraints, policies)", () => {
      // Combine directive patterns to exceed threshold
      const testCases = [
        { 
          content: "Our objective is to reduce latency. The goal is to improve performance by Q3.", 
          expected: "normative",
          reason: "Multiple goal patterns: objective + goal"
        },
        { 
          content: "Must always validate before saving. Never bypass security checks.", 
          expected: "normative",
          reason: "Constraint patterns: must + never + always"
        },
        { 
          content: "Policy: All endpoints require auth. Standard: Validate tokens.", 
          expected: "normative",
          reason: "Policy patterns: policy + standard"
        },
        { 
          content: "The task was to implement OAuth flow. We need to validate tokens.", 
          expected: "normative",
          reason: "Task patterns: task + need"
        },
      ];

      for (const tc of testCases) {
        const result = detector.detect(tc.content);
        expect(result.isLUV).toBe(true);
        expect(result.category).toBe(tc.expected);
      }
    });

    it("should detect meta memories (insights)", () => {
      // Insight needs multiple patterns
      const testCases = [
        { 
          content: "Key insight: The bug is here. This shows that we need to refactor.", 
          expected: "meta",
          reason: "insight + shows patterns"
        },
        { 
          content: "Finding: N+1 queries cause slowdown. We discovered that caching helps.", 
          expected: "meta",
          reason: "finding + discovered patterns"
        },
        { 
          content: "Key conclusion: Async processing is necessary. Pattern: queue-based.", 
          expected: "meta",
          reason: "conclusion + pattern patterns"
        },
      ];

      for (const tc of testCases) {
        const result = detector.detect(tc.content);
        expect(result.isLUV).toBe(true);
        expect(result.category).toBe(tc.expected);
      }
    });

    it("should classify operational content as non-LUV", () => {
      const testCases = [
        "Processing request 12345",
        "User logged in successfully",
        "Job completed in 230ms",
        "Starting background task thread pool",
      ];

      for (const tc of testCases) {
        const result = detector.detect(tc);
        expect(result.isLUV).toBe(false);
        expect(result.category).toBe("operational");
      }
    });

    it("should track original subType for diagnostic purposes", () => {
      // Constraint (should be marked as constraint subType)
      const constraintResult = detector.detect("Must always validate before saving. Never skip checks.");
      expect(constraintResult.subType).toBe("constraint");

      // Goal
      const goalResult = detector.detect("Our goal is to improve. The objective is clear.");
      expect(goalResult.subType).toBe("goal");

      // Policy
      const policyResult = detector.detect("Policy: All endpoints require auth. Standard: Validate.");
      expect(policyResult.subType).toBe("policy");
    });
  });

  describe("SimplifiedLUVProvider", () => {
    it("should apply correct boost multipliers", () => {
      baseProvider.setScore("config-mem", 0.5);
      baseProvider.setScore("normative-mem", 0.5);
      baseProvider.setScore("meta-mem", 0.5);
      baseProvider.setScore("operational-mem", 0.5);

      // Config entry with multiple patterns
      const configEntry: MemoryEntry = {
        id: "config-mem",
        content: "NODE_ENV=production DATABASE_URL=localhost PORT=3000",
        created: Date.now(),
        importance: 0.5,
      };

      // Normative entry with multiple patterns
      const normativeEntry: MemoryEntry = {
        id: "normative-mem",
        content: "Must always validate before saving. Never bypass security.",
        created: Date.now(),
        importance: 0.5,
      };

      // Meta entry with multiple patterns
      const metaEntry: MemoryEntry = {
        id: "meta-mem",
        content: "Key insight: The problem is here. This demonstrates the issue.",
        created: Date.now(),
        importance: 0.5,
      };

      // Operational entry
      const opsEntry: MemoryEntry = {
        id: "operational-mem",
        content: "Processing completed successfully in background thread",
        created: Date.now(),
        importance: 0.5,
      };

      simplifiedProvider.registerMemory("config-mem", configEntry);
      simplifiedProvider.registerMemory("normative-mem", normativeEntry);
      simplifiedProvider.registerMemory("meta-mem", metaEntry);
      simplifiedProvider.registerMemory("operational-mem", opsEntry);

      // Verify boosts are applied
      expect(simplifiedProvider.getDecayScore("config-mem")).toBeCloseTo(0.5 * 1.3, 2);
      expect(simplifiedProvider.getDecayScore("normative-mem")).toBeCloseTo(0.5 * 1.45, 2);
      expect(simplifiedProvider.getDecayScore("meta-mem")).toBeCloseTo(0.5 * 1.5, 2);
      expect(simplifiedProvider.getDecayScore("operational-mem")).toBe(0.5);
    });

    it("should never exceed max score of 0.95", () => {
      baseProvider.setScore("high-score-mem", 0.9);

      const entry: MemoryEntry = {
        id: "high-score-mem",
        content: "Key insight: Very important. Key finding: Critical.",
        created: Date.now(),
        importance: 0.9,
      };

      simplifiedProvider.registerMemory("high-score-mem", entry);
      expect(simplifiedProvider.getDecayScore("high-score-mem")).toBeLessThanOrEqual(0.95);
    });

    it("should track retrieval by category", () => {
      const entries: Array<{ id: string; content: string; category: SimpleLUVCategory }> = [
        { id: "c1", content: "NODE_ENV=prod DATABASE_URL=here", category: "config" },
        { id: "c2", content: "PORT=3000 API_KEY=secret", category: "config" },
        { id: "n1", content: "Must always validate. Never skip.", category: "normative" },
        { id: "m1", content: "Key insight: Important. Finding: Critical.", category: "meta" },
      ];

      for (const e of entries) {
        simplifiedProvider.registerMemory(e.id, {
          id: e.id,
          content: e.content,
          created: Date.now(),
          importance: 0.5,
        });
      }

      const configMemories = simplifiedProvider.getMemoriesByCategory("config");
      const normativeMemories = simplifiedProvider.getMemoriesByCategory("normative");
      const metaMemories = simplifiedProvider.getMemoriesByCategory("meta");

      expect(configMemories).toContain("c1");
      expect(configMemories).toContain("c2");
      expect(normativeMemories).toContain("n1");
      expect(metaMemories).toContain("m1");
    });
  });

  describe("Category Simplification Hypothesis", () => {
    it("should demonstrate 3-category system captures 8-category content", () => {
      // Content representing all 8 categories mapped to 3
      const mappedContent = [
        {
          // config -> config
          content: "NODE_ENV=production DATABASE_URL=postgres://prod PORT=3000",
          expectedCategory: "config",
          originalCategory: "config",
        },
        {
          // definition -> config (both are "what IS")
          content: "Database schema is defined as users(id, email). Refers to table users.",
          expectedCategory: "config",
          originalCategory: "definition",
        },
        {
          // goal -> normative
          content: "Our objective is to implement auth. The goal is role-based access.",
          expectedCategory: "normative",
          originalCategory: "goal",
        },
        {
          // task_definition -> normative
          content: "The task was to refactor the API. Hypothesis: caching helps.",
          expectedCategory: "normative",
          originalCategory: "task_definition",
        },
        {
          // constraint -> normative (HIGHEST boost in 8-cat, should still be normative)
          content: "Must always validate inputs. Never bypass security. Always check.",
          expectedCategory: "normative",
          originalCategory: "constraint",
        },
        {
          // policy -> normative
          content: "Policy: All endpoints require auth. Standard: Validate tokens.",
          expectedCategory: "normative",
          originalCategory: "policy",
        },
        {
          // insight -> meta (HIGHEST boost in 8-cat)
          content: "Key insight: The bug is here. This shows the root cause.",
          expectedCategory: "meta",
          originalCategory: "insight",
        },
      ];

      for (const tc of mappedContent) {
        const result = detector.detect(tc.content);
        expect(result.category).toBe(tc.expectedCategory);
        expect(result.subType).toBe(tc.originalCategory);
      }
    });

    it("should show normative category aggregates directive content", () => {
      // All 4 directive types go to single "normative" category
      const directiveContent = [
        { text: "Our objective is to reduce latency by 50%", type: "goal" },
        { text: "The task was to implement OAuth flow", type: "task_definition" },
        { text: "Must always validate JWT before processing", type: "constraint" },
        { text: "Policy: All endpoints require authentication", type: "policy" },
      ];

      const categories = directiveContent.map(d => detector.detect(d.text).category);
      
      // All should be normative
      expect(categories.every(c => c === "normative")).toBe(true);
      
      // But subTypes should differentiate
      const subTypes = directiveContent.map(d => detector.detect(d.text).subType);
      expect(subTypes).toContain("goal");
      expect(subTypes).toContain("task_definition");
      expect(subTypes).toContain("constraint");
      expect(subTypes).toContain("policy");
    });

    it("should use intermediate boost for normative category", () => {
      // Normative boost (1.45) is between config (1.3) and meta (1.5)
      // This represents the average of goal(1.4), constraint(1.5), task(1.3), policy(1.3)
      const { SIMPLE_BOOSTS } = await import("./simplified-luv-provider");
      
      // Config < Normative < Meta
      expect(SIMPLE_BOOSTS.config).toBe(1.3);
      expect(SIMPLE_BOOSTS.normative).toBe(1.45);
      expect(SIMPLE_BOOSTS.meta).toBe(1.5);
      
      // All > Operational
      expect(SIMPLE_BOOSTS.operational).toBe(1.0);
    });
  });
});
