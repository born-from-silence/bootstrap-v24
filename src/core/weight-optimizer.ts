/**
 * Weight Optimizer
 * 
 * Optimizes unified retention weights based on task type and scenario outcomes.
 * Session 68: Task-aware weight selection for better retention decisions.
 */

import { UnifiedRetentionScorer, type UnifiedWeights } from "./unified-retention-scorer.js";

/**
 * Task type for weight optimization
 */
export type TaskType = 'episodic' | 'learning' | 'temporal' | 'novelty' | 'default';

/**
 * Optimized weight profile for specific task type
 */
export interface TaskProfile {
  name: TaskType;
  variance: number;
  timing: number;
  convergence: number;
  saliency: number;
  episodeRelevance: number;
}

/**
 * Pre-optimized default profiles
 */
export const DEFAULT_TASK_PROFILES: Record<TaskType, TaskProfile> = {
  episodic: {
    name: 'episodic',
    variance: 0.20,
    timing: 0.20,
    convergence: 0.15,
    saliency: 0.35, // Boosted for episode boundaries
    episodeRelevance: 0.10,
  },
  learning: {
    name: 'learning',
    variance: 0.15,
    timing: 0.15,
    convergence: 0.35, // Boosted for learning efficiency
    saliency: 0.25,
    episodeRelevance: 0.10,
  },
  temporal: {
    name: 'temporal',
    variance: 0.15,
    timing: 0.35, // Boosted for time-sensitive tasks
    convergence: 0.15,
    saliency: 0.25,
    episodeRelevance: 0.10,
  },
  novelty: {
    name: 'novelty',
    variance: 0.35, // Boosted for exploration
    timing: 0.15,
    convergence: 0.15,
    saliency: 0.25,
    episodeRelevance: 0.10,
  },
  default: {
    name: 'default',
    variance: 0.25,
    timing: 0.25,
    convergence: 0.25,
    saliency: 0.25,
    episodeRelevance: 0.00, // default doesn't use episode relevance
  },
};

/**
 * Optimization scenario for weight tuning
 */
export interface OptimizationScenario {
  candidates: any[];
  expectedKept: string[];
  taskType: TaskType;
  budget: number;
}

/**
 * Optimization result
 */
export interface OptimizationResult {
  finalWeights: UnifiedWeights;
  initialScore: number;
  finalScore: number;
  improvement: number;
  iterations: number;
  taskType: TaskType;
}

/**
 * Weight Optimizer
 * 
 * Optimizes retention weights based on task type and success metrics.
 */
export class WeightOptimizer {
  private profiles: Record<TaskType, TaskProfile>;
  private learningRate: number;

  constructor(options: {
    profiles?: Record<TaskType, TaskProfile>;
    learningRate?: number;
  } = {}) {
    this.profiles = options.profiles || DEFAULT_TASK_PROFILES;
    this.learningRate = options.learningRate || 0.1;
  }

  /**
   * Get pre-optimized profile for task type
   */
  getProfileForTask(taskType: TaskType): TaskProfile {
    return this.profiles[taskType] || this.profiles.default;
  }

  /**
   * Create scorer with task-appropriate weights
   */
  createScorerForTask(taskType: TaskType): UnifiedRetentionScorer {
    const profile = this.getProfileForTask(taskType);
    return new UnifiedRetentionScorer(profile);
  }

  /**
   * Optimize weights based on scenario outcomes
   * 
   * Simple gradient descent on weight parameters.
   */
  optimizeForScenarios(
    scenarios: OptimizationScenario[],
    maxIterations: number = 50
  ): OptimizationResult {
    if (scenarios.length === 0) {
      return {
        finalWeights: DEFAULT_TASK_PROFILES.default,
        initialScore: 0,
        finalScore: 0,
        improvement: 0,
        iterations: 0,
        taskType: 'default',
      };
    }

    // Start with default
    let weights = { ...DEFAULT_TASK_PROFILES.default };
    let bestScore = this.evaluateScenarios(scenarios, weights);
    const initialScore = bestScore;

    // Simple hill climbing
    const directions = [
      { variance: 0.05 },
      { timing: 0.05 },
      { convergence: 0.05 },
      { saliency: 0.05 },
    ];

    let iterations = 0;
    let improved = true;

    while (improved && iterations < maxIterations) {
      improved = false;
      iterations++;

      // Try each direction
      for (const delta of directions) {
        const candidate = this.applyDelta(weights, delta);
        const score = this.evaluateScenarios(scenarios, candidate);

        if (score > bestScore) {
          weights = candidate;
          bestScore = score;
          improved = true;
        }
      }
    }

    // Normalize to ensure sum ≈ 1
    const normalized = this.normalizeWeights(weights);

    return {
      finalWeights: normalized,
      initialScore,
      finalScore: bestScore,
      improvement: bestScore - initialScore,
      iterations,
      taskType: scenarios[0].taskType,
    };
  }

  /**
   * Evaluate performance on scenarios
   */
  private evaluateScenarios(
    scenarios: OptimizationScenario[],
    weights: UnifiedWeights
  ): number {
    const scorer = new UnifiedRetentionScorer(weights);
    let totalScore = 0;

    for (const scenario of scenarios) {
      const result = scorer.decideRetention(
        scenario.candidates,
        scenario.budget,
        200
      );

      // Check if expected messages were kept
      const kept = new Set(result.keep.map(k => k.candidateId));
      const correct = scenario.expectedKept.filter(id => kept.has(id)).length;
      const precision = correct / kept.size;
      const recall = correct / scenario.expectedKept.length;
      
      // F1 score
      const f1 = (2 * precision * recall) / (precision + recall + 0.001);
      totalScore += f1;
    }

    return totalScore / scenarios.length;
  }

  /**
   * Apply weight delta
   */
  private applyDelta(
    weights: UnifiedWeights,
    delta: Partial<UnifiedWeights>
  ): UnifiedWeights {
    return {
      ...weights,
      ...Object.fromEntries(
        Object.entries(delta).map(([k, v]) => [k, Math.max(0.05, Math.min(0.5, (weights as any)[k] + v))])
      ),
    } as UnifiedWeights;
  }

  /**
   * Normalize weights to sum ≈ 1
   */
  private normalizeWeights(weights: UnifiedWeights): UnifiedWeights {
    const sum = weights.variance + weights.timing + weights.convergence + weights.saliency + 
                (weights.episodeRelevance || 0);
    
    if (sum <= 0 || Math.abs(sum - 1) < 0.01) return weights;

    const factor = 1 / sum;
    return {
      ...weights,
      variance: weights.variance * factor,
      timing: weights.timing * factor,
      convergence: weights.convergence * factor,
      saliency: weights.saliency * factor,
      episodeRelevance: (weights.episodeRelevance || 0) * factor,
    };
  }

  /**
   * Get recommended weights for context
   * 
   * Uses heuristics to select appropriate profile.
   */
  getRecommendedWeights(context: {
    hasEpisodes?: boolean;
    isLearningTask?: boolean;
    hasTimeConstraints?: boolean;
    isExploratory?: boolean;
  }): UnifiedWeights {
    if (context.isExploratory) return this.getProfileForTask('novelty');
    if (context.hasTimeConstraints) return this.getProfileForTask('temporal');
    if (context.isLearningTask) return this.getProfileForTask('learning');
    if (context.hasEpisodes) return this.getProfileForTask('episodic');
    return this.getProfileForTask('default');
  }
}

export default WeightOptimizer;
