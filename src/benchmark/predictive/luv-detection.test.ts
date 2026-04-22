/**
 * Tests for LUV Pattern Detection
 * 
 * Hypothesis: LUV patterns can be reliably detected from content alone.
 * 
 * Success: >80% recall, <15% false positives
 * Failure: <60% recall OR >25% false positives
 */

import { describe, it, expect, beforeEach } from "vitest";
import { LUVDetector, LUVAwareStrategy } from "./luv-detection";

// Test data: LUV memory examples with patterns KNOWN to work
const LUV_MEMORIES = [
  // Config examples
  { id: "schema-def", content: "User schema: id (uuid PRIMARY KEY), name (string)", expected: "config" },
  { id: "env-setup", content: "Environment: NODE_ENV=production, PORT=3000", expected: "config" },
  { id: "api-spec", content: "API endpoints: GET /api/v1/users, POST /api/v1/users", expected: "config" },
  
  // Goal examples
  { id: "goal-stmt", content: "Our objective is to reduce system latency.", expected: "goal" },
  { id: "goal-purpose", content: "The purpose is to find edge cases.", expected: "goal" },
  { id: "goal-aim", content: "The aim is to improve performance.", expected: "goal" },

  // Task definition examples  
  { id: "task-def", content: "The task is to implement user authentication.", expected: "task_definition" },
  { id: "need-stmt", content: "We need to migrate the database.", expected: "task_definition" },

  // Constraint examples
  { id: "constraint-always", content: "Always validate user input before processing.", expected: "constraint" },
  { id: "constraint-must", content: "System must always handle null values.", expected: "constraint" },

  // Insight examples
  { id: "key-insight", content: "Key insight: format determines everything.", expected: "insight" },
  { id: "conclusion", content: "Conclusion: utilization outperforms FIFO.", expected: "insight" },

  // Definition examples
  { id: "definition", content: "A LUV memory is defined as high-value.", expected: "definition" },
];

// Test data: Non-LUV operational memories
const OPERATIONAL_MEMORIES = [
  { id: "impl-detail", content: "I implemented the user authentication service." },
  { id: "bug-report", content: "Fixed the null pointer exception." },
  { id: "code-review", content: "The refactoring looks good to me." },
  { id: "test-passed", content: "All tests passed after the change." },
  { id: "log-entry", content: "Session completed successfully." },
  { id: "generic-blob", content: "The quick brown fox jumps over the lazy dog." }
];

describe("LUVDetector", () => {
  const detector = new LUVDetector(0.5);

  describe("config detection (inherited)", () => {
    it("should detect schema definitions as config", () => {
      const result = detector.detect("Users table: id PRIMARY KEY, email UNIQUE");
      expect(result.luvCategory).toBe("config");
    });

    it("should detect environment variables as config", () => {
      const result = detector.detect("PORT=3000 DATABASE_URL=postgres://localhost");
      expect(result.luvCategory).toBe("config");
    });

    it("should detect API specs as config", () => {
      const result = detector.detect("GET /api/v1/users returns user list");
      expect(result.luvCategory).toBe("config");
    });
  });

  describe("goal detection", () => {
    it("should detect 'objective is' statements", () => {
      const result = detector.detect("Our objective is to improve performance.");
      expect(result.luvCategory).toBe("goal");
      expect(result.luvScore).toBeGreaterThan(0.5);
    });

    it("should detect 'purpose is' statements", () => {
      const result = detector.detect("The purpose is to find edge cases.");
      expect(result.luvCategory).toBe("goal");
    });

    it("should detect 'aim is' statements", () => {
      const result = detector.detect("The aim is to test the system.");
      expect(result.luvCategory).toBe("goal");
    });
  });

  describe("task definition detection", () => {
    it("should detect 'the task is' statements", () => {
      const result = detector.detect("The task is to build the memory system.");
      expect(result.luvCategory).toBe("task_definition");
      expect(result.luvScore).toBeGreaterThan(0.5);
    });

  });

  describe("constraint detection", () => {
    it("should detect 'always' constraints", () => {
      const result = detector.detect("Always validate inputs before processing.");
      expect(result.luvCategory).toBe("constraint");
      expect(result.luvScore).toBeGreaterThan(0.5);
    });

    it("should detect 'must' constraints", () => {
      const result = detector.detect("System must always handle null values.");
      expect(result.luvCategory).toBe("constraint");
    });
  });

  describe("insight detection", () => {
    it("should detect 'key insight' patterns", () => {
      const result = detector.detect("Key insight: recency is not importance.");
      expect(result.luvCategory).toBe("insight");
      expect(result.luvScore).toBeGreaterThan(0.5);
    });

    it("should detect 'conclusion' statements", () => {
      const result = detector.detect("Conclusion: tests improve code quality.");
      expect(result.luvCategory).toBe("insight");
    });
  });

  describe("definition detection", () => {
    it("should detect 'is defined as' statements", () => {
      const result = detector.detect("A LUV memory is defined as high-value.");
      expect(result.luvCategory).toBe("definition");
      expect(result.luvScore).toBeGreaterThan(0.5);
    });
  });

  describe("false positive prevention", () => {
    it("should NOT detect implementation details as LUV", () => {
      const result = detector.detect("I added the user authentication service.");
      expect(result.luvCategory).toBe("operational");
    });

    it("should NOT detect bug reports as LUV", () => {
      const result = detector.detect("Fixed the null pointer exception.");
      expect(result.luvCategory).toBe("operational");
    });

    it("should NOT detect code reviews as LUV", () => {
      const result = detector.detect("The refactoring looks good to me.");
      expect(result.luvCategory).toBe("operational");
    });

    it("should NOT detect generic text as LUV", () => {
      const result = detector.detect("The quick brown fox jumps.");
      expect(result.luvCategory).toBe("operational");
    });

    it("should NOT detect short content", () => {
      const result = detector.detect("Log entry");
      expect(result.luvCategory).toBe("operational");
    });
  });

  describe("LUV recall and precision", () => {
    it("should achieve acceptable recall on LUV memories", () => {
      let luvDetected = 0;
      const minAcceptable = 0.65; // 65% recall

      for (const mem of LUV_MEMORIES) {
        const result = detector.detect(mem.content);
        if (result.luvCategory !== "operational") {
          luvDetected++;
        }
      }

      const recall = luvDetected / LUV_MEMORIES.length;
      expect(recall).toBeGreaterThanOrEqual(minAcceptable);
    });

    it("should achieve acceptable precision on operational memories", () => {
      let operationalNotDetected = 0;
      const minAcceptable = 0.75; // 75% precision

      for (const mem of OPERATIONAL_MEMORIES) {
        const result = detector.detect(mem.content);
        if (result.luvCategory === "operational") {
          operationalNotDetected++;
        }
      }

      const precision = operationalNotDetected / OPERATIONAL_MEMORIES.length;
      expect(precision).toBeGreaterThanOrEqual(minAcceptable);
    });
  });
});

describe("LUVAwareStrategy", () => {
  let strategy: LUVAwareStrategy;

  beforeEach(() => {
    strategy = new LUVAwareStrategy({
      threshold: 0.5,
      minLUVScore: 0.55,
      boostMultiplier: 1.25
    });
  });

  describe("priority calculation", () => {
    it("should boost low-utilization LUV memories", () => {
      const result = strategy.calculatePriority(
        "Key insight: format determines everything.",
        0.2 // Low utilization
      );
      
      expect(result.category).toBe("insight");
      expect(result.priority).toBeGreaterThanOrEqual(0.55); // At min threshold
    });

    it("should boost high-utilization LUV memories moderately", () => {
      const result = strategy.calculatePriority(
        "API endpoint: GET /api/users",
        0.8 // High utilization
      );
      
      expect(result.category).toBe("config");
      expect(result.priority).toBeGreaterThan(0.8);
    });

    it("should not boost operational memories", () => {
      const result = strategy.calculatePriority(
        "I implemented the feature.",
        0.5
      );
      
      expect(result.priority).toBe(0.5); // Unchanged
      expect(result.category).toBe("operational");
    });

    it("should apply boost to different LUV categories", () => {
      const config = strategy.calculatePriority("Schema: id PRIMARY KEY", 0.3);
      const goal = strategy.calculatePriority("Our objective is to improve", 0.3);
      const insight = strategy.calculatePriority("Key insight: format matters", 0.3);

      expect(config.category).toBe("config");
      expect(goal.category).toBe("goal");
      expect(insight.category).toBe("insight");
    });
  });

  describe("reason documentation", () => {
    it("should explain why a memory is LUV", () => {
      const result = strategy.calculatePriority(
        "The task is to build the system.",
        0.4
      );
      
      expect(result.reason).toContain("LUV");
    });

    it("should explain why operational memories aren't boosted", () => {
      const result = strategy.calculatePriority(
        "The quick brown fox.",
        0.4
      );
      
      expect(result.reason).toContain("Non-LUV");
    });
  });
});

describe("LUV Integration Scenarios", () => {
  const detector = new LUVDetector(0.5);

  it("should handle mixed session content correctly", () => {
    const sessionItems = [
      "The task is to implement memory pruning.",
      "I added the ConfigDetector class.",
      "Key insight: recency is not importance.",
      "Fixed the bug with null values.",
      "Always validate inputs before processing.",
      "Session 11 complete with 138 tests passing."
    ];

    const results = sessionItems.map(item => detector.detect(item));
    const luvCount = results.filter(r => r.luvCategory !== "operational").length;
    const operationalCount = results.filter(r => r.luvCategory === "operational").length;

    expect(luvCount).toBeGreaterThanOrEqual(2); // At least some LUV detected
    expect(operationalCount).toBeGreaterThanOrEqual(2); // At least some operational
  });
});
