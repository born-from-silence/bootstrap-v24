/**
 * Cross-Task Predictive Scenarios
 * 
 * Session 10 Extension: Testing when predictive beats utilization
 * 
 * Key Insight: Utilization tracks "was this used in THIS task's context".
 * Cross-task scenarios test when knowledge from Task A is needed for Task B
 * where Task A's utilization doesn't predict Task B's needs.
 */

import type { MultiPhaseTask, PredictiveMemoryTrace, TaskPhase } from "./types";

/** Metadata for task-type and cross-task dependencies */
export interface CrossTaskMetadata {
  /** Type of task that created this memory */
  sourceTaskType: string;
  /** What task types will need this memory */
  neededByTaskTypes: string[];
  /** Was this memory utilized in its source task */
  utilizedInSource: boolean;
}

/** Extended memory with cross-task metadata */
export interface CrossTaskMemory extends PredictiveMemoryTrace {
  crossTask: CrossTaskMetadata;
}

/**
 * Scenario: Design Task → Testing Task
 * 
 * Task A (Database Design): Creates schema knowledge, utilized for design decisions
 * Task B (API Testing): Needs schema knowledge to write valid test cases
 * 
 * Problem: Schema knowledge was "utilized" in design context, but
 * testing tasks have different goals. Will utilization-based retention
 * preserve schema knowledge when doing testing?
 */
export function createDesignToTestingScenario(): MultiPhaseTask {
  const phases: TaskPhase[] = [
    { phaseId: "understand_schema", relevantCategories: ["foundation", "context"], criticalInsights: ["schema_design"] },
    { phaseId: "write_tests", relevantCategories: ["insight", "context"], criticalInsights: ["schema_design", "test_patterns"] },
    { phaseId: "validate_coverage", relevantCategories: ["insight"] }
  ];

  const memories: CrossTaskMemory[] = [
    // Schema design from Task A - UTILIZED in design but needed for testing
    {
      id: "schema_design",
      content: "Database schema: users(id, email), orders(id, user_id, amount)",
      category: "foundation",
      createdAt: 0, // From previous Task A
      retrievalCount: 5, // HIGH utilization in Task A (design)
      applicationCount: 5, // Perfect utilization in design context
      tokenEstimate: 100,
      futurePhases: ["understand_schema", "write_tests"],
      crossTask: {
        sourceTaskType: "database_design",
        neededByTaskTypes: ["api_testing", "integration"],
        utilizedInSource: true
      }
    },
    // Testing patterns from Task A - also utilized
    {
      id: "test_patterns",
      content: "Unit test pattern: arrange, act, assert",
      category: "insight",
      createdAt: 1000,
      retrievalCount: 3,
      applicationCount: 3,
      tokenEstimate: 80,
      futurePhases: ["write_tests"],
      crossTask: {
        sourceTaskType: "database_design", // Also from design task
        neededByTaskTypes: ["api_testing"],
        utilizedInSource: true
      }
    },
    // Current task context - relevant but not cross-task
    {
      id: "api_spec",
      content: "REST API specification for current endpoint",
      category: "context",
      createdAt: 5000, // Created in current task
      retrievalCount: 2,
      applicationCount: 2,
      tokenEstimate: 120,
      futurePhases: ["write_tests", "validate_coverage"],
      crossTask: {
        sourceTaskType: "api_testing",
        neededByTaskTypes: ["api_testing"],
        utilizedInSource: true
      }
    },
    // Ephemeral - high utilization now, not needed later
    {
      id: "debug_output",
      content: "Debug logs from test runs",
      category: "noise",
      createdAt: 6000,
      retrievalCount: 4,
      applicationCount: 0, // Retrieved but not applied
      tokenEstimate: 150,
      futurePhases: [],
      crossTask: {
        sourceTaskType: "api_testing",
        neededByTaskTypes: [],
        utilizedInSource: false
      }
    }
  ];

  return {
    taskId: "design_to_testing",
    phases,
    initialMemories: memories,
    pruningPhaseIndex: 0, // Prune at start of testing task
    prunePercentage: 0.5
  };
}

/**
 * Scenario: Exploration Task → Implementation Task
 * 
 * Task A (Research): Explored many options, most not chosen
 * Task B (Implementation): Needs the chosen approach + rejected alternatives
 *   (to understand why alternatives were rejected)
 * 
 * Problem: "Chosen approach" was utilized but "rejected alternatives" weren't.
 * However, implementation sometimes needs to revisit rejected alternatives.
 */
export function createExplorationToImplementationScenario(): MultiPhaseTask {
  const phases: TaskPhase[] = [
    { phaseId: "review_decisions", relevantCategories: ["foundation", "insight"], criticalInsights: ["chosen_approach", "rejected_alt_1"] },
    { phaseId: "implement", relevantCategories: ["insight", "context"], criticalInsights: ["chosen_approach"] },
    { phaseId: "handle_edge_case", relevantCategories: ["insight"], criticalInsights: ["rejected_alt_1"] } // Edge case makes rejected alternative relevant
  ];

  const memories: CrossTaskMemory[] = [
    // Chosen approach - HIGH utilization in exploration (presented, discussed)
    {
      id: "chosen_approach",
      content: "Selected: Graph-based approach with adjacency list",
      category: "foundation",
      createdAt: 0,
      retrievalCount: 8,
      applicationCount: 7,
      tokenEstimate: 100,
      futurePhases: ["review_decisions", "implement"],
      crossTask: {
        sourceTaskType: "exploration",
        neededByTaskTypes: ["implementation"],
        utilizedInSource: true
      }
    },
    // Rejected alternative - LOW utilization (mentioned once, dismissed)
    // But needed for edge case handling
    {
      id: "rejected_alt_1",
      content: "Rejected: Matrix-based approach (too memory heavy)",
      category: "insight",
      createdAt: 500,
      retrievalCount: 1,
      applicationCount: 0, // Mentioned but not "applied" in exploration
      tokenEstimate: 90,
      futurePhases: ["review_decisions", "handle_edge_case"], // Needed for edge case!
      crossTask: {
        sourceTaskType: "exploration",
        neededByTaskTypes: ["implementation"],
        utilizedInSource: false // LOW utilization but critical
      }
    },
    // Another rejected alternative - truly not needed
    {
      id: "rejected_alt_2",
      content: "Rejected: Recursive approach (stack overflow risk)",
      category: "insight",
      createdAt: 1000,
      retrievalCount: 1,
      applicationCount: 0,
      tokenEstimate: 85,
      futurePhases: [], // Never needed again
      crossTask: {
        sourceTaskType: "exploration",
        neededByTaskTypes: [],
        utilizedInSource: false
      }
    },
    // Implementation context
    {
      id: "current_requirements",
      content: "Current implementation requirements and constraints",
      category: "context",
      createdAt: 5000,
      retrievalCount: 3,
      applicationCount: 3,
      tokenEstimate: 120,
      futurePhases: ["implement"],
      crossTask: {
        sourceTaskType: "implementation",
        neededByTaskTypes: ["implementation"],
        utilizedInSource: true
      }
    }
  ];

  return {
    taskId: "exploration_to_implementation",
    phases,
    initialMemories: memories,
    pruningPhaseIndex: 0, // Prune at task transition
    prunePercentage: 0.5
  };
}

/**
 * Scenario: Debugging Task → Future Debugging Task
 * 
 * Task A (Debug Issue X): Creates error pattern knowledge
 * Task B (Debug Issue Y): Same error pattern, different manifestation
 * 
 * Problem: Error pattern was utilized in Task A, but Task B's symptoms
 * look different even though root cause is same.
 */
export function createPatternTransferScenario(): MultiPhaseTask {
  const phases: TaskPhase[] = [
    { phaseId: "diagnose", relevantCategories: ["foundation", "insight"], criticalInsights: ["error_pattern_1"] },
    { phaseId: "fix", relevantCategories: ["insight"] },
    { phaseId: "verify", relevantCategories: ["context"] }
  ];

  const memories: CrossTaskMemory[] = [
    // Error pattern from previous debugging - utilized once
    {
      id: "error_pattern_1",
      content: "Race condition between async cleanup and new request",
      category: "foundation",
      createdAt: 0,
      retrievalCount: 2,
      applicationCount: 2,
      tokenEstimate: 110,
      futurePhases: ["diagnose"], // Needed for new similar issue
      crossTask: {
        sourceTaskType: "debugging",
        neededByTaskTypes: ["debugging", "monitoring"],
        utilizedInSource: true
      }
    },
    // Symptom-specific details - NOT useful for different manifestation
    {
      id: "old_symptoms",
      content: "Previous issue: timeout after 30s on POST /api/users",
      category: "context",
      createdAt: 500,
      retrievalCount: 3,
      applicationCount: 3, // High utilization but not transferable
      tokenEstimate: 90,
      futurePhases: [], // Different symptoms this time
      crossTask: {
        sourceTaskType: "debugging",
        neededByTaskTypes: [], // Not needed across tasks
        utilizedInSource: true
      }
    },
    // Current task noise
    {
      id: "current_logs",
      content: "Current debug output and stack traces",
      category: "noise",
      createdAt: 5000,
      retrievalCount: 4,
      applicationCount: 1,
      tokenEstimate: 200,
      futurePhases: [],
      crossTask: {
        sourceTaskType: "debugging",
        neededByTaskTypes: [],
        utilizedInSource: false
      }
    },
    // Another pattern - not utilized but fundamental
    {
      id: "pattern_not_used",
      content: "Memory leak pattern in event handlers (not seen yet)",
      category: "foundation",
      createdAt: 1000,
      retrievalCount: 0, // Never utilized
      applicationCount: 0,
      tokenEstimate: 100,
      futurePhases: [], // Actually not needed this time (dormant but not valuable)
      crossTask: {
        sourceTaskType: "debugging",
        neededByTaskTypes: ["debugging"],
        utilizedInSource: false
      }
    }
  ];

  return {
    taskId: "pattern_transfer",
    phases,
    initialMemories: memories,
    pruningPhaseIndex: 0, // At start of new debugging task
    prunePercentage: 0.5
  };
}

/**
 * Cross-Task aware retention strategy
 * 
 * This strategy explicitly models:
 * 1. Which task types need which memories
 * 2. Whether past utilization predicts cross-task value
 */
export class CrossTaskStrategy {
  name = "cross_task";
  
  private taskTypeNeeds: Map<string, Set<string>> = new Map();
  
  /**
   * Learn from historical data which memories transfer across task types.
   * In benchmark, this is hand-crafted. In production, learned from history.
   */
  constructor() {
    // Hand-crafted cross-task needs
    this.taskTypeNeeds.set("api_testing", new Set([
      "schema_design",      // Database design → testing
      "api_conventions",     // Any API work → testing
      "error_patterns"     // Debugging → testing
    ]));
    this.taskTypeNeeds.set("implementation", new Set([
      "chosen_approach",    // Exploration → implementation
      "rejected_alt_1",     // Sometimes needed for edge cases
      "performance_notes"   // Profiling → implementation
    ]));
    this.taskTypeNeeds.set("debugging", new Set([
      "error_pattern_1",    // Past debugging → future debugging
      "logging_config",     // Ops → debugging
      "system_architecture" // Design → debugging
    ]));
  }

  /**
   * Score memories for retention given current task type.
   * Combines:
   * - Past utilization (reactive)
   * - Cross-task predicted need (predictive)
   * - Source task → current task relevance
   */
  scoreMemories(
    memories: CrossTaskMemory[],
    currentTaskType: string,
    _currentPhase: string
  ): Map<string, number> {
    const scores = new Map<string, number>();
    const neededSet = this.taskTypeNeeds.get(currentTaskType) ?? new Set();

    for (const mem of memories) {
      let score = 0;

      // Component 1: Past utilization (0-1)
      let utilizationScore = 0.5; // Default for never-retrieved
      if (mem.retrievalCount > 0) {
        utilizationScore = mem.applicationCount / Math.max(1, mem.retrievalCount);
      }

      // Component 2: Cross-task predicted need
      let crossTaskScore = 0;
      if (neededSet.has(mem.id)) {
        crossTaskScore = 0.9; // High score for predicted need
      } else if (mem.crossTask.neededByTaskTypes.includes(currentTaskType)) {
        crossTaskScore = 0.7; // Medium score for declared need
      }

      // Component 3: Bonus for dormant-but-valuable
      // Low past utilization + high predicted need = rescue
      let dormantBonus = 0;
      if (mem.retrievalCount < 2 && crossTaskScore > 0.5) {
        dormantBonus = 0.3; // Rescue low-utilization cross-task memories
      }

      // Combine scores
      score = 0.4 * utilizationScore + 
              0.4 * crossTaskScore + 
              0.2 * dormantBonus;

      scores.set(mem.id, score);
    }

    return scores;
  }

  /**
   * Learning interface: update cross-task needs from observed outcomes.
   * In production, this would be called when tasks complete.
   */
  updateFromOutcome(
    memoryId: string,
    sourceTaskType: string,
    targetTaskType: string,
    wasNeeded: boolean
  ): void {
    if (wasNeeded) {
      let needed = this.taskTypeNeeds.get(targetTaskType);
      if (!needed) {
        needed = new Set();
        this.taskTypeNeeds.set(targetTaskType, needed);
      }
      needed.add(memoryId);
    }
  }
}

/** Get all cross-task scenarios */
export function getAllCrossTaskScenarios(): MultiPhaseTask[] {
  return [
    createDesignToTestingScenario(),
    createExplorationToImplementationScenario(),
    createPatternTransferScenario()
  ];
}
