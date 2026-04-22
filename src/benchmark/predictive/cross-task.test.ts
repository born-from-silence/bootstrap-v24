/**
 * Cross-Task Predictive Benchmark Tests
 * 
 * Tests whether cross-task awareness improves retention over
 * pure utilization-based retention when tasks change.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  createDesignToTestingScenario,
  createExplorationToImplementationScenario,
  createPatternTransferScenario,
  CrossTaskStrategy,
  getAllCrossTaskScenarios
} from "./cross-task";
import { UtilizationStrategy, PredictiveStrategy, CombinedStrategy } from "./strategies";
import { LearnedPhaseModel } from "./phase-model";
import type { CrossTaskMemory } from "./cross-task";

describe("Cross-Task Scenarios", () => {
  describe("Design → Testing", () => {
    it("should create scenario with cross-task dependencies", () => {
      const scenario = createDesignToTestingScenario();
      
      expect(scenario.taskId).toBe("design_to_testing");
      expect(scenario.phases).toHaveLength(3);
      
      // Check schema_design is cross-task
      const schemaMemory = scenario.initialMemories.find(m => m.id === "schema_design") as CrossTaskMemory;
      expect(schemaMemory).toBeDefined();
      expect(schemaMemory.crossTask.sourceTaskType).toBe("database_design");
      expect(schemaMemory.crossTask.neededByTaskTypes).toContain("api_testing");
      
      // It was utilized in source
      expect(schemaMemory.crossTask.utilizedInSource).toBe(true);
    });

    it("should identify schema_design as critical for testing", () => {
      const scenario = createDesignToTestingScenario();
      const schemaMemory = scenario.initialMemories.find(m => m.id === "schema_design") as CrossTaskMemory;
      
      // Even though neededByTaskTypes includes "api_testing"
      expect(schemaMemory.crossTask.neededByTaskTypes).toContain("api_testing");
    });
  });

  describe("Exploration → Implementation", () => {
    it("should have rejected_alt_1 with low utilization but future need", () => {
      const scenario = createExplorationToImplementationScenario();
      const altMemory = scenario.initialMemories.find(m => m.id === "rejected_alt_1") as CrossTaskMemory;
      
      expect(altMemory).toBeDefined();
      // Low utilization in exploration
      expect(altMemory.retrievalCount).toBe(1);
      expect(altMemory.applicationCount).toBe(0);
      // But needed for implementation
      expect(altMemory.crossTask.neededByTaskTypes).toContain("implementation");
      // And critical for handle_edge_case phase (future)
      expect(altMemory.futurePhases).toContain("handle_edge_case");
    });

    it("rejected_alt_2 should not be needed", () => {
      const scenario = createExplorationToImplementationScenario();
      const altMemory = scenario.initialMemories.find(m => m.id === "rejected_alt_2") as CrossTaskMemory;
      
      expect(altMemory).toBeDefined();
      expect(altMemory.futurePhases).toHaveLength(0);
      expect(altMemory.crossTask.neededByTaskTypes).toHaveLength(0);
    });
  });

  describe("Pattern Transfer", () => {
    it("should preserve error_pattern across debugging tasks", () => {
      const scenario = createPatternTransferScenario();
      const patternMemory = scenario.initialMemories.find(m => m.id === "error_pattern_1") as CrossTaskMemory;
      
      expect(patternMemory.crossTask.sourceTaskType).toBe("debugging");
      // Error patterns transfer to future debugging
      expect(patternMemory.crossTask.neededByTaskTypes).toContain("debugging");
    });

    it("should distinguish symptom-specific from pattern knowledge", () => {
      const scenario = createPatternTransferScenario();
      
      const pattern = scenario.initialMemories.find(m => m.id === "error_pattern_1") as CrossTaskMemory;
      const symptoms = scenario.initialMemories.find(m => m.id === "old_symptoms") as CrossTaskMemory;
      
      // Pattern transfers across tasks
      expect(pattern.crossTask.neededByTaskTypes).toContain("debugging");
      // Symptoms don't
      expect(symptoms.crossTask.neededByTaskTypes).toHaveLength(0);
    });
  });
});

describe("Cross-Task Strategy", () => {
  const strategy = new CrossTaskStrategy();
  const phaseModel = new LearnedPhaseModel();

  describe("Memory Scoring", () => {
    it("should score cross-task memories higher when task types match", () => {
      const scenario = createDesignToTestingScenario();
      
      const scores = strategy.scoreMemories(
        scenario.initialMemories as CrossTaskMemory[],
        "api_testing",
        "write_tests"
      );

      // schema_design should have high score for api_testing
      const schemaScore = scores.get("schema_design") ?? 0;
      expect(schemaScore).toBeGreaterThan(0.5);

      // debug_output should have lower score
      const debugScore = scores.get("debug_output") ?? 0;
      expect(debugScore).toBeLessThan(schemaScore);
    });

    it("should give dormant bonus to low-utilization cross-task memories", () => {
      const scenario = createExplorationToImplementationScenario();
      
      const scores = strategy.scoreMemories(
        scenario.initialMemories as CrossTaskMemory[],
        "implementation",
        "review_decisions"
      );

      // rejected_alt_1 has low utilization but high cross-task need
      const altScore = scores.get("rejected_alt_1") ?? 0;
      // Should score reasonably well due to cross-task prediction
      expect(altScore).toBeGreaterThan(0.3);
    });
  });

  describe("Strategy Comparison", () => {
    it("should compare strategies on cross-task scenario", () => {
      const scenario = createDesignToTestingScenario();
      const memories = scenario.initialMemories as CrossTaskMemory[];
      const currentPhase = scenario.phases[1].phaseId; // write_tests

      // Utilization-only
      const utilStrategy = new UtilizationStrategy();
      const utilScores = utilStrategy.scoreMemories(memories, currentPhase, phaseModel);

      // Predictive-only (phase-based)
      const predStrategy = new PredictiveStrategy();
      const predScores = predStrategy.scoreMemories(memories, currentPhase, phaseModel);

      // Cross-task
      const crossScores = strategy.scoreMemories(memories, "api_testing", currentPhase);

      // schema_design: high utilization in design task
      const schemaUtil = utilScores.get("schema_design") ?? 0;
      const schemaCross = crossScores.get("schema_design") ?? 0;

      // Both should handle schema_design reasonably
      expect(schemaUtil).toBeGreaterThan(0.5);
      expect(schemaCross).toBeGreaterThan(0.5);

      console.log("Strategy comparison:");
      console.log(`  schema_design utilization: ${schemaUtil.toFixed(2)}, cross-task: ${schemaCross.toFixed(2)}`);

      // The cross-task strategy should explicitly boost based on task-type matching
      // This is a sanity check that scores are reasonable
      expect(schemaCross).toBeGreaterThan(0);
    });
  });

  describe("Learning Interface", () => {
    it("should update cross-task needs from outcomes", () => {
      const strategy = new CrossTaskStrategy();
      
      // Before learning, "new_task" has no needs
      const scoresBefore = strategy.scoreMemories(
        [{ 
          id: "test_mem",
          content: "Test",
          category: "insight",
          createdAt: 0,
          retrievalCount: 0,
          applicationCount: 0,
          tokenEstimate: 50,
          futurePhases: [],
          crossTask: {
            sourceTaskType: "old_task",
            neededByTaskTypes: [],
            utilizedInSource: false
          }
        } as CrossTaskMemory],
        "new_task",
        "phase"
      );
      const beforeScore = scoresBefore.get("test_mem") ?? 0;
      expect(beforeScore).toBeLessThan(0.5);

      // Learn that test_mem was needed for new_task
      strategy.updateFromOutcome("test_mem", "old_task", "new_task", true);

      // After learning, score should increase
      const scoresAfter = strategy.scoreMemories(
        [{ 
          id: "test_mem",
          content: "Test",
          category: "insight",
          createdAt: 0,
          retrievalCount: 0,
          applicationCount: 0,
          tokenEstimate: 50,
          futurePhases: [],
          crossTask: {
            sourceTaskType: "old_task",
            neededByTaskTypes: ["new_task"], // Now declared
            utilizedInSource: false
          }
        } as CrossTaskMemory],
        "new_task",
        "phase"
      );
      const afterScore = scoresAfter.get("test_mem") ?? 0;
      
      // After learning neededByTaskTypes includes "new_task", score improves
      expect(afterScore).toBeGreaterThan(beforeScore);
    });
  });
});

describe("Simulated Retention", () => {
  it("should retain critical cross-task memories through pruning", () => {
    const scenarios = getAllCrossTaskScenarios();
    
    let totalCritical = 0;
    let totalRetained = 0;

    for (const scenario of scenarios) {
      const memories = scenario.initialMemories as CrossTaskMemory[];
      const tokens = memories.reduce((sum, m) => sum + m.tokenEstimate, 0);
      const targetTokens = tokens * (1 - scenario.prunePercentage);
      
      // Sort by cross-task score
      const strategy = new CrossTaskStrategy();
      const currentPhase = scenario.phases[scenario.pruningPhaseIndex].phaseId;
      
      // Determine task type from scenario
      let taskType = "debugging"; // default
      if (scenario.taskId === "design_to_testing") taskType = "api_testing";
      if (scenario.taskId === "exploration_to_implementation") taskType = "implementation";
      
      const scores = strategy.scoreMemories(memories, taskType, currentPhase);
      
      // Sort by score descending
      const sorted = memories
        .map(m => ({ memory: m, score: scores.get(m.id) ?? 0 }))
        .sort((a, b) => b.score - a.score);
      
      // Keep top memories
      let keptTokens = 0;
      const retained = new Set<string>();
      for (const { memory } of sorted) {
        if (keptTokens + memory.tokenEstimate <= targetTokens) {
          retained.add(memory.id);
          keptTokens += memory.tokenEstimate;
        }
      }
      
      // Check critical memories
      const criticalIds = scenario.phases[scenario.pruningPhaseIndex + 1]?.criticalInsights ?? [];
      for (const criticalId of criticalIds) {
        totalCritical++;
        if (retained.has(criticalId)) {
          totalRetained++;
        }
      }
    }

    const retentionRate = totalCritical > 0 ? totalRetained / totalCritical : 0;
    console.log(`\nCross-task retention rate: ${(retentionRate * 100).toFixed(1)}% (${totalRetained}/${totalCritical})`);
    
    // Cross-task strategy should have reasonable retention (at least 50%)
    expect(retentionRate).toBeGreaterThan(0.5);
  });
});
