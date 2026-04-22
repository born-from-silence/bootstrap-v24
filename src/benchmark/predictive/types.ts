/**
 * Predictive Retention Benchmark
 * 
 * Purpose: Test whether anticipatory scoring ("will this be needed soon?")
 * outperforms reactive scoring ("was this used recently?") for retention decisions.
 * 
 * Hypothesis: Memories with low past utilization but high predicted future utility
 * deserve retention under memory pressure.
 */

/** A phase in a multi-stage task */
export interface TaskPhase {
  phaseId: string;
  /**
   * Which memory categories are most relevant in this phase.
   * Used to compute predictive scores.
   */
  relevantCategories: string[];
  /**
   * Which specific insights (if any) are critical for this phase.
   * Used to validate predictive scoring.
   */
  criticalInsights?: string[];
}

/** 
 * A memory trace with predictive metadata.
 * Extends basic MemoryTrace with forward-looking scores.
 */
export interface PredictiveMemoryTrace {
  id: string;
  content: string;
  category: "foundation" | "insight" | "context" | "noise";
  createdAt: number;
  /** Past utilization metrics */
  retrievalCount: number;
  applicationCount: number;
  tokenEstimate: number;
  /** 
   * Known future relevance.
   * In real systems this would be predicted.
   * In benchmark, this is ground truth for validation.
   */
  futurePhases: string[]; // Phases where this memory will be critical
}

/** Machine-learned or hand-crafted phase transition model */
export interface PhaseTransitionModel {
  /** 
   * Given current phase, predict likely next phases with probabilities.
   * Returns phases sorted by likelihood.
   */
  predictNextPhases(currentPhase: string): { phaseId: string; probability: number }[];
  
  /**
   * Predict which categories will be important in a given phase.
   */
  predictRelevantCategories(phaseId: string): string[];
}

/** 
 * Scoring strategy for memory retention.
 * Different strategies use different signals.
 */
export interface RetentionStrategy {
  name: string;
  /**
   * Score memories for retention priority.
   * Higher score = should be retained.
   * 
   * @param memories - Available memories
   * @param currentPhase - Current task phase
   * @param phaseModel - Phase transition model (for predictive strategies)
   * @returns Map of memory ID to retention score
   */
  scoreMemories(
    memories: PredictiveMemoryTrace[],
    currentPhase: string,
    phaseModel: PhaseTransitionModel
  ): Map<string, number>;
}

/** A multi-phase task with dependencies across phases */
export interface MultiPhaseTask {
  taskId: string;
  phases: TaskPhase[];
  /** 
   * Memory traces available at start.
   * Some are critical for later but not early phases.
   */
  initialMemories: PredictiveMemoryTrace[];
  /** 
   * At which phase does memory pressure force pruning?
   */
  pruningPhaseIndex: number;
  /** 
   * What percentage of memories must be pruned?
   */
  prunePercentage: number;
}

/** Result of a single simulation run */
export interface SimulationResult {
  strategyName: string;
  taskId: string;
  /** How many critical memories were retained through pruning */
  criticalMemoriesRetained: number;
  totalCriticalMemories: number;
  /** 
   * Memories retained that were never needed (inefficiency).
   * Lower is better.
   */
  wastedRetention: number;
  /** 
   * Task completion success in later phases.
   * Depends on whether critical insights were retained.
   */
  laterPhaseSuccess: number; // 0-1
}

/** Aggregate results across multiple scenarios */
export interface BenchmarkResult {
  strategyName: string;
  scenariosRun: number;
  /** Average retention of critical memories */
  avgCriticalRetention: number;
  /** Average wasted retention */
  avgWastedRetention: number;
  /** Average later phase success */
  avgLaterPhaseSuccess: number;
  /** Comparison to baseline (recency-only strategy) */
  vsBaseline: {
    criticalRetentionDelta: number;
    laterPhaseSuccessDelta: number;
  };
}
