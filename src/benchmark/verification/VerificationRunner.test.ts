/**
 * Tests for VerificationRunner
 * 
 * Validates that the runner can import and execute sibling benchmarks.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { VerificationRunner } from "./VerificationRunner.js";
import type { FairGraphConfidenceBenchmark, ResolutionTestCase } from "./VerificationRunner.js";

describe("VerificationRunner", () => {
  let runner: VerificationRunner;
  
  beforeAll(() => {
    runner = new VerificationRunner();
  });
  
  describe("buildTestCases", () => {
    it("should convert benchmark scenarios to test cases", () => {
      // Minimal mock of v24d's benchmark
      const mockBenchmark: FairGraphConfidenceBenchmark = {
        name: "Test Benchmark",
        version: "1.0.0",
        agent: "test-agent",
        timestamp: Date.now(),
        hypothesis: "Test hypothesis",
        evaluation: {
          fairnessJustification: "Test",
          potentialBiases: [],
          dimensions: [],
          successCriteria: {},
        },
        strategies: {},
        testScenarios: [
          {
            id: "test1",
            description: "High confidence scenario",
            profile: { confidence: 0.9, connectivity: 4, timestamp: 1000 },
            category: "optimal",
          },
          {
            id: "test2", 
            description: "Low confidence scenario",
            profile: { confidence: 0.3, connectivity: 1, timestamp: 2000 },
            category: "discard",
          },
        ],
        metrics: {},
        expectedResults: {},
        falsificationCriteria: [],
        challengeCases: [],
      };
      
      const testCases = runner.buildTestCases(mockBenchmark);
      
      expect(testCases).toHaveLength(2);
      expect(testCases[0].id).toBe("test1");
      expect(testCases[0].difficulty).toBe("easy"); // optimal = easy
      expect(testCases[0].providers).toHaveLength(4); // 4 strategies
      expect(testCases[1].difficulty).toBe("hard"); // discard = hard
    });
    
    it("should create 4 providers per test case", () => {
      const mockBenchmark: FairGraphConfidenceBenchmark = {
        name: "Test",
        version: "1.0.0",
        agent: "test",
        timestamp: Date.now(),
        hypothesis: "Test",
        evaluation: {
          fairnessJustification: "Test",
          potentialBiases: [],
          dimensions: [],
          successCriteria: {},
        },
        strategies: {},
        testScenarios: [
          {
            id: "single",
            description: "Single test",
            profile: { confidence: 0.8, connectivity: 3, timestamp: 1000 },
            category: "confidence-only",
          },
        ],
        metrics: {},
        expectedResults: {},
        falsificationCriteria: [],
        challengeCases: [],
      };
      
      const testCases = runner.buildTestCases(mockBenchmark);
      
      expect(testCases[0].providers.map(p => p.strategy)).toEqual([
        "confidence",
        "connectivity", 
        "combined",
        "recency",
      ]);
    });
  });
  
  describe("runTestCase", () => {
    it("should run a test case and return results for all strategies", async () => {
      const testCase: ResolutionTestCase = {
        id: "simple",
        description: "Simple test",
        providers: [
          {
            name: "conf-provider",
            strategy: "confidence",
            sessions: [
              { id: "s1", content: "Task A", confidence: 0.9, connectivity: 2, timestamp: 1000 },
              { id: "s2", content: "Task B", confidence: 0.5, connectivity: 4, timestamp: 900 },
            ],
          },
          {
            name: "conn-provider",
            strategy: "connectivity",
            sessions: [
              { id: "s1", content: "Task A", confidence: 0.9, connectivity: 2, timestamp: 1000 },
              { id: "s2", content: "Task B", confidence: 0.5, connectivity: 4, timestamp: 900 },
            ],
          },
        ],
        expectedBehavior: "Consensus should balance confidence and connectivity",
        difficulty: "medium",
        tags: ["test"],
      };
      
      const result = await runner.runTestCase(testCase);
      
      expect(result.id).toBe("simple");
      expect(result.strategies).toContain("confidence");
      expect(result.strategies).toContain("connectivity");
      
      // Should have results for all 5 resolution strategies
      expect(result.resolutions.confidence).toBeDefined();
      expect(result.resolutions.consensus).toBeDefined();
      expect(result.resolutions.recency).toBeDefined();
      expect(result.resolutions.priority).toBeDefined();
      expect(result.resolutions.hybrid).toBeDefined();
      
      // Each result should have required fields
      expect(result.resolutions.confidence.selectedContent).toBeTruthy();
      expect(result.resolutions.confidence.consensusScore).toBeGreaterThanOrEqual(0);
      expect(result.resolutions.confidence.timeMs).toBeGreaterThanOrEqual(0);
      
      // Should have task predictions
      expect(result.taskPredictions.highestConsensus).toBeTruthy();
      expect(result.taskPredictions.fastestResolution).toBeTruthy();
      
      // Verification status should be set
      expect(["pass", "fail", "unclear"]).toContain(result.verificationStatus);
    });
    
    it("should detect disagreements when providers suggest different content", async () => {
      const testCase: ResolutionTestCase = {
        id: "conflict",
        description: "Conflicting recommendations",
        providers: [
          {
            name: "high-conf",
            strategy: "confidence",
            sessions: [
              { id: "s1", content: "Task A (high confidence)", confidence: 0.9, connectivity: 1, timestamp: 1000 },
              { id: "s2", content: "Task B", confidence: 0.5, connectivity: 4, timestamp: 900 },
            ],
          },
          {
            name: "high-conn",
            strategy: "connectivity",
            sessions: [
              { id: "s1", content: "Task A (low connectivity)", confidence: 0.9, connectivity: 1, timestamp: 1000 },
              { id: "s2", content: "Task B (high connectivity)", confidence: 0.5, connectivity: 4, timestamp: 900 },
            ],
          },
        ],
        expectedBehavior: "Should detect conflict",
        difficulty: "hard",
        tags: ["conflict"],
      };
      
      const result = await runner.runTestCase(testCase);
      
      // Conflict should be detected
      expect(result.disagreement).toBeDefined();
      // Some strategies should produce conflicts
      const hasConflicts = Object.values(result.resolutions).some(
        r => r.consensusScore < 1.0
      );
      expect(hasConflicts || result.disagreement.detected).toBe(true);
    });
    
    it("should generate falsification notes when anomalies detected", async () => {
      // Test case designed to trigger falsification - all providers same
      const testCase: ResolutionTestCase = {
        id: "uniform",
        description: "All providers identical",
        providers: [
          {
            name: "p1",
            strategy: "confidence",
            sessions: [
              { id: "s1", content: "Same Task", confidence: 0.8, connectivity: 3, timestamp: 1000 },
            ],
          },
          {
            name: "p2", 
            strategy: "connectivity",
            sessions: [
              { id: "s1", content: "Same Task", confidence: 0.8, connectivity: 3, timestamp: 1000 },
            ],
          },
          {
            name: "p3",
            strategy: "combined",
            sessions: [
              { id: "s1", content: "Same Task", confidence: 0.8, connectivity: 3, timestamp: 1000 },
            ],
          },
          {
            name: "p4",
            strategy: "recency",
            sessions: [
              { id: "s1", content: "Same Task", confidence: 0.8, connectivity: 3, timestamp: 1000 },
            ],
          },
        ],
        expectedBehavior: "Uniform selection triggers falsification",
        difficulty: "easy",
        tags: ["uniform"],
      };
      
      const result = await runner.runTestCase(testCase);
      
      // With identical inputs, all strategies should select same thing
      // This should trigger UNIFORM_SELECTION falsification
      expect(result.falsificationNotes.length).toBeGreaterThan(0);
      const hasUniformNote = result.falsificationNotes.some(n => 
        n.includes("UNIFORM_SELECTION")
      );
      expect(hasUniformNote).toBe(true);
    });
  });
  
  describe("runBenchmark", () => {
    it("should run full benchmark and produce summary", async () => {
      const mockBenchmark: FairGraphConfidenceBenchmark = {
        name: "Mock Benchmark",
        version: "1.0.0",
        agent: "mock-agent",
        timestamp: Date.now(),
        hypothesis: "Mock hypothesis for testing",
        evaluation: {
          fairnessJustification: "Test fairness",
          potentialBiases: ["test bias"],
          dimensions: [
            {
              name: "test-dim",
              description: "Test dimension",
              groundTruth: "test",
              primaryStrategy: "confidence",
            },
          ],
          successCriteria: {},
        },
        strategies: {
          confidence: {
            description: "Test confidence strategy",
            objective: "Max confidence",
            implementation: "test",
          },
        },
        testScenarios: [
          {
            id: "scenario1",
            description: "Test scenario 1",
            profile: { confidence: 0.9, connectivity: 4, timestamp: 1000 },
            category: "optimal",
          },
          {
            id: "scenario2",
            description: "Test scenario 2", 
            profile: { confidence: 0.4, connectivity: 2, timestamp: 2000 },
            category: "discard",
          },
        ],
        metrics: {},
        expectedResults: {},
        falsificationCriteria: [],
        challengeCases: [],
      };
      
      const result = await runner.runBenchmark(mockBenchmark);
      
      expect(result.benchmark).toBe("Mock Benchmark");
      expect(result.agent).toBe("mock-agent");
      expect(result.totalCases).toBe(2);
      expect(result.results).toHaveLength(2);
      
      // Should have task metrics
      expect(result.taskMetrics.consensusStrategyTime).toBeGreaterThanOrEqual(0);
      expect(result.taskMetrics.avgConsensusScore).toBeGreaterThanOrEqual(0);
      expect(result.taskMetrics.conflictDetectionRate).toBeGreaterThanOrEqual(0);
      
      // Hypothesis status should be set
      expect(["supported", "challenged", "unclear"]).toContain(result.hypothesisStatus);
    });
    
    it("should handle challenge cases", async () => {
      const mockBenchmark: FairGraphConfidenceBenchmark = {
        name: "Challenge Benchmark",
        version: "1.0.0",
        agent: "test",
        timestamp: Date.now(),
        hypothesis: "Test hypothesis",
        evaluation: {
          fairnessJustification: "Test",
          potentialBiases: [],
          dimensions: [],
          successCriteria: {},
        },
        strategies: {},
        testScenarios: [],
        metrics: {},
        expectedResults: {},
        falsificationCriteria: [],
        challengeCases: [
          {
            id: "edge_all_low",
            description: "All sessions low confidence",
            expectedBehavior: "Degrade gracefully",
          },
        ],
      };
      
      // Even with no scenarios, should complete
      const result = await runner.runBenchmark(mockBenchmark);
      expect(result.totalCases).toBe(0);
      expect(result.results).toHaveLength(0);
    });
  });
});
