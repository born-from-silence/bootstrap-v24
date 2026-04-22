/**
 * Reasoning Continuity Benchmark Types
 * 
 * Core types for the dead-end avoidance experiment.
 */

/** Represents a single exploration path in a task */
export interface ExplorationPath {
  id: string;
  name: string;
  tags: string[];
  /** Whether this path leads to a dead end */
  isDeadEnd: boolean;
  /** Reason for dead end (if applicable) */
  deadEndReason?: string;
  /** Number of steps to reach dead end or success */
  stepCount: number;
  /** Whether this path leads to success */
  leadsToSuccess: boolean;
}

/** A synthetic task with multiple exploration paths */
export interface ExplorationTask {
  id: string;
  name: string;
  description: string;
  paths: ExplorationPath[];
  /** Tags for the overall task */
  tags: string[];
}

/** Insight captured during exploration */
export interface Insight {
  /** What triggered this insight */
  pathId: string;
  /** The insight content */
  content: string;
  /** Type of insight */
  type: "dead_end" | "partial_solution" | "constraint" | "approach";
  /** Path this insight relates to */
  timestamp: number;
}

/** Result of a single exploration run */
export interface ExplorationResult {
  taskId: string;
  /** Which paths were explored (in order) */
  exploredPaths: string[];
  /** Which path succeeded (if any) */
  successfulPath: string | null;
  /** Total steps taken */
  totalSteps: number;
  /** Insights captured during exploration */
  insightsCaptured: Insight[];
  /** Whether dead end was revisited */
  revisitedDeadEnd: boolean;
}

/** Metrics comparing naive vs memory-assisted exploration */
export interface ContinuityMetrics {
  /** Absolute steps saved */
  stepsSaved: number;
  /** Normalized efficiency gain */
  redundancyReduction: number;
  /** Whether any dead ends were avoided due to memory */
  deadEndAvoided: boolean;
  /** Whether retrieved capsule was actually applied */
  insightApplied: boolean;
  /** How many redundant paths were explored */
  redundantPathCount: number;
}

/** Comparison between naive and memory agent */
export interface ContinuityComparison {
  task: ExplorationTask;
  naiveResult: ExplorationResult;
  memoryResult: ExplorationResult;
  metrics: ContinuityMetrics;
  /** Capsules that were available to memory agent */
  availableCapsules: Insight[];
  /** Which capsules were retrieved */
  retrievedCapsules: Insight[];
}

/** Agent that can explore tasks */
export interface Agent {
  name: string;
  explore(task: ExplorationTask): Promise<ExplorationResult>;
}
