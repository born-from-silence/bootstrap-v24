/**
 * Predictive Retention Test Scenarios
 * 
 * Each scenario tests whether retention strategies can preserve
 * memories that are dormant (low past utilization) but critical
 * for upcoming phases.
 */

import type { MultiPhaseTask, PredictiveMemoryTrace, TaskPhase } from "./types";

/**
 * Scenario 1: Cross-Phase Dependencies
 * 
 * A task where early experience provides a "foundation" insight
 * that is never reused during exploration but is critical
 * for the final integration phase.
 * 
 * This tests: Can predictive scoring retain critical dormant knowledge?
 */
export function createCrossPhaseScenario(): MultiPhaseTask {
  const phases: TaskPhase[] = [
    { phaseId: "setup", relevantCategories: ["foundation", "context"] },
    { phaseId: "explore", relevantCategories: ["insight", "context"] },
    { phaseId: "exploit", relevantCategories: ["insight", "context"] },
    { phaseId: "integrate", relevantCategories: ["foundation", "insight"], criticalInsights: ["foundation_1"] },
    { phaseId: "complete", relevantCategories: ["context"] }
  ];

  const memories: PredictiveMemoryTrace[] = [
    // Critical foundation - used only in integrate phase
    {
      id: "foundation_1",
      content: "Core architectural pattern for integration",
      category: "foundation",
      createdAt: 0, // Created early
      retrievalCount: 0, // Never needed until integrate
      applicationCount: 0,
      tokenEstimate: 100,
      futurePhases: ["integrate"]
    },
    // Context memories - used throughout
    {
      id: "context_1",
      content: "Project requirements document",
      category: "context",
      createdAt: 1000,
      retrievalCount: 3,
      applicationCount: 2,
      tokenEstimate: 150,
      futurePhases: ["setup", "explore", "exploit", "complete"]
    },
    // Insights - used during explore/exploit
    {
      id: "insight_1",
      content: "Optimization opportunity discovered",
      category: "insight",
      createdAt: 2000,
      retrievalCount: 5,
      applicationCount: 3,
      tokenEstimate: 80,
      futurePhases: ["exploit"]
    },
    {
      id: "insight_2",
      content: "Alternative approach considered",
      category: "insight",
      createdAt: 3000,
      retrievalCount: 2,
      applicationCount: 1,
      tokenEstimate: 80,
      futurePhases: [] // Not needed after explore
    },
    // Noise - never really needed
    {
      id: "noise_1",
      content: "Debug output from early experimentation",
      category: "noise",
      createdAt: 4000,
      retrievalCount: 1,
      applicationCount: 0,
      tokenEstimate: 200,
      futurePhases: []
    },
    {
      id: "noise_2",
      content: "Temporary calculation results",
      category: "noise",
      createdAt: 5000,
      retrievalCount: 0,
      applicationCount: 0,
      tokenEstimate: 150,
      futurePhases: []
    }
  ];

  return {
    taskId: "cross_phase",
    phases,
    initialMemories: memories,
    pruningPhaseIndex: 2, // Prune after exploit (before integrate)
    prunePercentage: 0.5 // Must remove 50% of memories
  };
}

/**
 * Scenario 2: Rare Critical Events
 * 
 * A memory containing an error pattern that is rarely encountered
 * but critical when it does occur. The agent is in a phase where
 * this error might appear.
 * 
 * This tests: Can predictive scoring rescue low-frequency critical knowledge?
 */
export function createRareCriticalScenario(): MultiPhaseTask {
  const phases: TaskPhase[] = [
    { phaseId: "normal_operation", relevantCategories: ["context", "insight"] },
    { phaseId: "error_handling", relevantCategories: ["foundation", "insight"], criticalInsights: ["error_pattern_1"] },
    { phaseId: "recovery", relevantCategories: ["foundation", "context"], criticalInsights: ["error_pattern_1"] },
    { phaseId: "complete", relevantCategories: ["context"] }
  ];

  const memories: PredictiveMemoryTrace[] = [
    // Critical error pattern - used rarely but essential
    {
      id: "error_pattern_1",
      content: "Race condition in async handler pattern",
      category: "foundation",
      createdAt: 0,
      retrievalCount: 1, // Used once long ago
      applicationCount: 1,
      tokenEstimate: 120,
      futurePhases: ["error_handling", "recovery"]
    },
    // Common patterns - frequently used
    {
      id: "common_pattern_1",
      content: "Standard API call pattern",
      category: "insight",
      createdAt: 1000,
      retrievalCount: 10,
      applicationCount: 8,
      tokenEstimate: 100,
      futurePhases: ["normal_operation"]
    },
    {
      id: "common_pattern_2",
      content: "Data validation routine",
      category: "insight",
      createdAt: 2000,
      retrievalCount: 8,
      applicationCount: 6,
      tokenEstimate: 100,
      futurePhases: ["normal_operation"]
    },
    // Obsolete patterns - used before but not now
    {
      id: "obsolete_1",
      content: "Deprecated API usage",
      category: "insight",
      createdAt: 3000,
      retrievalCount: 5,
      applicationCount: 0, // Never applied (was wrong)
      tokenEstimate: 90,
      futurePhases: []
    },
    {
      id: "obsolete_2",
      content: "Old configuration format",
      category: "context",
      createdAt: 4000,
      retrievalCount: 3,
      applicationCount: 1,
      tokenEstimate: 80,
      futurePhases: []
    }
  ];

  return {
    taskId: "rare_critical",
    phases,
    initialMemories: memories,
    pruningPhaseIndex: 1, // Prune right before error_handling
    prunePercentage: 0.4 // Remove 40%
  };
}

/**
 * Scenario 3: Foundational vs Ephemeral
 * 
 * Distinguish between foundational concepts (high future value)
 * and ephemeral findings (high current value, low future value).
 * 
 * This tests: Can predictive scoring weight future vs past utility?
 */
export function createFoundationalScenario(): MultiPhaseTask {
  const phases: TaskPhase[] = [
    { phaseId: "learning", relevantCategories: ["foundation", "insight"] },
    { phaseId: "applying", relevantCategories: ["foundation", "insight"] },
    { phaseId: "mastering", relevantCategories: ["foundation"], criticalInsights: ["principle_1"] },
    { phaseId: "innovating", relevantCategories: ["foundation", "insight"], criticalInsights: ["principle_1"] }
  ];

  const memories: PredictiveMemoryTrace[] = [
    // Foundational principle - used throughout
    {
      id: "principle_1",
      content: "Core invariant that must be maintained",
      category: "foundation",
      createdAt: 0,
      retrievalCount: 2, // Referenced but not "applied" yet
      applicationCount: 2,
      tokenEstimate: 150,
      futurePhases: ["mastering", "innovating"]
    },
    // Ephemeral finding - used now, not later
    {
      id: "finding_1",
      content: "Specific implementation detail for current task",
      category: "insight",
      createdAt: 1000,
      retrievalCount: 5,
      applicationCount: 4,
      tokenEstimate: 100,
      futurePhases: [] // Only needed for applying phase
    },
    // Another ephemeral finding
    {
      id: "finding_2",
      content: "Workaround for current limitation",
      category: "insight",
      createdAt: 2000,
      retrievalCount: 4,
      applicationCount: 3,
      tokenEstimate: 100,
      futurePhases: []
    },
    // Another foundation - less used
    {
      id: "principle_2",
      content: "Secondary pattern for advanced cases",
      category: "foundation",
      createdAt: 3000,
      retrievalCount: 1,
      applicationCount: 1,
      tokenEstimate: 120,
      futurePhases: ["innovating"]
    }
  ];

  return {
    taskId: "foundational_ephemeral",
    phases,
    initialMemories: memories,
    pruningPhaseIndex: 1, // After applying
    prunePercentage: 0.5
  };
}

/** Get all test scenarios */
export function getAllScenarios(): MultiPhaseTask[] {
  return [
    createCrossPhaseScenario(),
    createRareCriticalScenario(),
    createFoundationalScenario()
  ];
}
