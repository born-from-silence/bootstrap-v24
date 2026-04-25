/**
 * Tests for importing v24d's benchmark
 */

import { describe, it, expect } from "vitest";
import { main } from "./importV24dBenchmark.js";
import { VerificationRunner, type ResolutionTestCase } from "./VerificationRunner.js";

describe("Import v24d Benchmark", () => {
  describe("main", () => {
    it("should run main without errors", async () => {
      // This is an integration test - just verify it runs
      const result = await main();
      
      expect(result).toBeDefined();
      expect(result.benchmark).toBe("FairGraphConfidenceBenchmark");
      expect(result.totalCases).toBeGreaterThan(0);
      expect(["supported", "challenged", "unclear"]).toContain(result.hypothesisStatus);
    }, 30000); // 30 second timeout
  });
  
  describe("VerificationRunner unit tests", () => {
    it("should create engine and run test cases", async () => {
      const runner = new VerificationRunner();
      
      const scenario: ResolutionTestCase = {
        id: "unit_test",
        description: "Basic functionality test",
        providers: [
          {
            name: "provider1",
            strategy: "confidence",
            sessions: [
              { id: "s1", content: "Task A", confidence: 0.9, connectivity: 2, timestamp: 1000 },
              { id: "s2", content: "Task B", confidence: 0.7, connectivity: 3, timestamp: 900 },
            ],
          },
          {
            name: "provider2",
            strategy: "connectivity",
            sessions: [
              { id: "s1", content: "Task A", confidence: 0.9, connectivity: 2, timestamp: 1000 },
              { id: "s2", content: "Task B", confidence: 0.7, connectivity: 3, timestamp: 900 },
            ],
          },
        ],
        expectedBehavior: "Test basic functionality",
        difficulty: "easy",
        tags: ["unit-test"],
      };
      
      const result = await runner.runTestCase(scenario);
      
      expect(result.id).toBe("unit_test");
      expect(result.resolutions.confidence).toBeDefined();
      expect(result.resolutions.consensus).toBeDefined();
      expect(result.verificationStatus).toBeDefined();
    }, 10000);
  });
});
