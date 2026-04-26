/**
 * Weight Optimizer
 * 
 * Provides task-appropriate weight profiles for unified retention scoring.
 * Session 68: Task-aware weight selection for better retention decisions.
 * 
 * UPDATED S77: Aligned with nested weight structure.
 */
import { UnifiedRetentionScorer, DEFAULT_UNIFIED_WEIGHTS, type UnifiedWeights } from "./unified-retention-scorer.js";

/**
 * Task type for weight optimization
 */
export type TaskType = 'episodic' | 'learning' | 'temporal' | 'novelty' | 'default';

/**
 * Task-associated weights for retention decisions.
 * 
 * NOTE: These are TOP-LEVEL weights that scale the entire signal category.
 * The nested weights from DEFAULT_UNIFIED_WEIGHTS are applied within each category.
 * 
 * Example: variance=0.25 means "variance signals get 25% of total weight",
 * and within variance, {high: 0.8, medium: 0.5, low: 0.3} apply.
 */
export interface TaskProfile {
  name: TaskType;
  /** Weight for variance signals (0-1) */
  variance: number;
  /** Weight for timing signals (0-1) */
  timing: number;
  /** Weight for convergence signals (0-1) */
  convergence: number;
  /** Weight for saliency signals (0-1) */
  saliency: number;
  /** Weight for contradiction signals (0-1) */
  contradiction: number;
  /** Episode relevance boost (0-1) */
  episodeRelevance: number;
}

/**
 * Pre-optimized default profiles
 * 
 * These scale how much attention each signal category receives.
 * Base weights from DEFAULT_UNIFIED_WEIGHTS are preserved.
 */
export const DEFAULT_TASK_PROFILES: Record<TaskType, TaskProfile> = {
  episodic: {
    name: 'episodic',
    variance: 0.20,
    timing: 0.15,
    convergence: 0.15,
    saliency: 0.25,
    contradiction: 0.15,
    episodeRelevance: 0.10,
  },
  learning: {
    name: 'learning',
    variance: 0.15,
    timing: 0.15,
    convergence: 0.35, // Boosted for learning efficiency
    saliency: 0.15,
    contradiction: 0.20, // Important to track what's still valid
    episodeRelevance: 0.00,
  },
  temporal: {
    name: 'temporal',
    variance: 0.15,
    timing: 0.35, // Boosted for time-sensitive tasks
    convergence: 0.15,
    saliency: 0.15,
    contradiction: 0.15,
    episodeRelevance: 0.05,
  },
  novelty: {
    name: 'novelty',
    variance: 0.30, // Boosted for exploration
    timing: 0.15,
    convergence: 0.15,
    saliency: 0.25,
    contradiction: 0.10,
    episodeRelevance: 0.05,
  },
  default: {
    name: 'default',
    variance: 0.20,
    timing: 0.20,
    convergence: 0.20,
    saliency: 0.20,
    contradiction: 0.20,
    episodeRelevance: 0.00,
  },
};

/**
 * Convert flat TaskProfile to nested UnifiedWeights
 * 
 * The TaskProfile defines category-level priorities.
 * We apply these as multipliers to the base DEFAULT_UNIFIED_WEIGHTS.
 */
function profileToUnifiedWeights(profile: TaskProfile): UnifiedWeights {
  // Calculate normalization factor so weights sum to ~1
  const total = profile.variance + profile.timing + profile.convergence + 
                profile.saliency + profile.contradiction;
  const norm = total > 0 ? 1 / total : 1;
  
  // Apply category multipliers to base weights
  // This preserves the internal category structure while adjusting overall priority
  return {
    variance: {
      high: DEFAULT_UNIFIED_WEIGHTS.variance.high * profile.variance * norm * 4,
      medium: DEFAULT_UNIFIED_WEIGHTS.variance.medium * profile.variance * norm * 4,
      low: DEFAULT_UNIFIED_WEIGHTS.variance.low * profile.variance * norm * 4,
    },
    timing: {
      fresh: DEFAULT_UNIFIED_WEIGHTS.timing.fresh * profile.timing * norm * 4,
      stabilizing: DEFAULT_UNIFIED_WEIGHTS.timing.stabilizing * profile.timing * norm * 4,
      stable: DEFAULT_UNIFIED_WEIGHTS.timing.stable * profile.timing * norm * 4,
      overlearned: DEFAULT_UNIFIED_WEIGHTS.timing.overlearned * profile.timing * norm * 4,
    },
    convergence: {
      instant: DEFAULT_UNIFIED_WEIGHTS.convergence.instant * profile.convergence * norm * 4,
      fast: DEFAULT_UNIFIED_WEIGHTS.convergence.fast * profile.convergence * norm * 4,
      medium: DEFAULT_UNIFIED_WEIGHTS.convergence.medium * profile.convergence * norm * 4,
      slow: DEFAULT_UNIFIED_WEIGHTS.convergence.slow * profile.convergence * norm * 4,
      failed: DEFAULT_UNIFIED_WEIGHTS.convergence.failed * profile.convergence * norm * 4,
    },
    saliency: {
      predErr: DEFAULT_UNIFIED_WEIGHTS.saliency.predErr * profile.saliency * norm * 4,
      coherence: DEFAULT_UNIFIED_WEIGHTS.saliency.coherence * profile.saliency * norm * 4,
      accessRehearsal: DEFAULT_UNIFIED_WEIGHTS.saliency.accessRehearsal * profile.saliency * norm * 4,
      episodeRelevance: DEFAULT_UNIFIED_WEIGHTS.saliency.episodeRelevance * profile.saliency * norm * 4 + 
                       profile.episodeRelevance * 0.5, // Additional boost
    },
    contradiction: {
      deprecated: DEFAULT_UNIFIED_WEIGHTS.contradiction.deprecated,
      valid: DEFAULT_UNIFIED_WEIGHTS.contradiction.valid,
      neutral: DEFAULT_UNIFIED_WEIGHTS.contradiction.neutral,
    },
  };
}

/**
 * Weight Optimizer
 * 
 * Provides task-appropriate scorer configurations.
 * Simplified S77: Removed complex optimization; use pre-calculated profiles.
 */
export class WeightOptimizer {
  private profiles: Record<TaskType, TaskProfile>;
  
  constructor(options: {
    profiles?: Record<TaskType, TaskProfile>;
  } = {}) {
    this.profiles = options.profiles || DEFAULT_TASK_PROFILES;
  }
  
  /**
   * Get profile for task type
   */
  getProfileForTask(taskType: TaskType): TaskProfile {
    return this.profiles[taskType] || this.profiles.default;
  }
  
  /**
   * Create scorer with task-appropriate weights
   * 
   * Converts TaskProfile to nested UnifiedWeights structure.
   */
  createScorerForTask(taskType: TaskType): UnifiedRetentionScorer {
    const profile = this.getProfileForTask(taskType);
    const weights = profileToUnifiedWeights(profile);
    return new UnifiedRetentionScorer(weights);
  }
  
  /**
   * Get recommended weights for context
   */
  getRecommendedWeights(context: {
    hasEpisodes?: boolean;
    isLearningTask?: boolean;
    hasTimeConstraints?: boolean;
    isExploratory?: boolean;
  }): UnifiedWeights {
    if (context.isExploratory) {
      return profileToUnifiedWeights(this.profiles.novelty);
    }
    if (context.hasTimeConstraints) {
      return profileToUnifiedWeights(this.profiles.temporal);
    }
    if (context.isLearningTask) {
      return profileToUnifiedWeights(this.profiles.learning);
    }
    if (context.hasEpisodes) {
      return profileToUnifiedWeights(this.profiles.episodic);
    }
    return profileToUnifiedWeights(this.profiles.default);
  }
}

export default WeightOptimizer;
