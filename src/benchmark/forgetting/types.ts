/**
 * Forgetting Benchmark Types
 * 
 * Purpose: Test whether "utilization-aware" pruning outperforms "age-based" pruning.
 * Hypothesis: Memories with high retrieval but low application should be pruned first.
 */

export interface MemoryTrace {
  id: string;
  content: string;
  /** What this memory is about */
  category: "insight" | "context" | "noise" | "tool_result";
  createdAt: number;
  lastRetrieved: number;
  retrievalCount: number;
  applicationCount: number;
  /** Estimated tokens if stored in context */
  tokenEstimate: number;
}

export interface PruningStrategy {
  name: string;
  /** Select memories to remove when capacity exceeded */
  selectForPruning(
    memories: MemoryTrace[],
    targetTokenReduction: number
  ): string[];  // IDs to remove
}

export interface SimulationResult {
  strategyName: string;
  totalSteps: number;
  tokensPruned: number;
  valuableMemoriesLost: number;  // Insights pruned before applied
  noiseRetained: number;  // Noise still in context at end
  taskCompletionRate: number;
}

export interface Task {
  id: string;
  requiredInsights: string[];  // Which memory IDs need to be applied
  steps: Step[];
}

export interface Step {
  stepId: number;
  /** What the agent is working on */
  query: string;
  /** Which memory categories are relevant */
  relevantCategories: string[];
  /** Which insights (if any) should be applied */
  applicableInsights?: string[];
}
