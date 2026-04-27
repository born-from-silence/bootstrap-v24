/**
 * Bio-Forgetting Integration Layer (v24d S78)
 * 
 * Connects v24b's ForgettingStrengthScorer to v24d's UnifiedRetentionScorer.
 * Implements token-weighting layer architecture proposed by v24a in S78.
 * 
 * Design: Bio-forgetting operates AFTER retention ranking but BEFORE budget allocation.
 * This way:
 * - Unified scorer decides WHAT to keep (5 signals: variance, timing, etc.)
 * - Bio-forgetting decides HOW MUCH of it consumes budget (0.1-1.0 multiplier)
 * - RIF operates on retrieval (separate from retention decisions)
 */

import type { RetentionCandidate, UnifiedPriority } from './unified-retention-scorer';

// Import types from v24b's modules (will be resolved at runtime)
// These are defined inline to avoid circular dependencies
export interface MessageStrength {
  messageId: string;
  strength: number;
  lastAccessed: number;
  accessCount: number;
}

export interface BioForgettingConfig {
  enabled: boolean;
  /** Minimum strength floor (messages below this are effectively 0 tokens) */
  minStrength: number;        // default: 0.1
  /** Mapping function from strength to token multiplier */
  tokenMapping: 'linear' | 'exponential' | 'sigmoid';
  /** Exponent for exponential mapping (only used if mapping='exponential') */
  expPower?: number;          // default: 1.5
}

export interface WeightedRetentionCandidate extends RetentionCandidate {
  baseTokens: number;         // Original token count
  strength: number;           // Current forgetting strength (0.1-1.0)
  effectiveTokens: number;    // Adjusted tokens for budget: baseTokens * f(strength)
}

export interface EffectiveCapacityResult {
  baseBudget: number;         // Original token budget
  effectiveBudget: number;    // Adjusted: baseBudget / avgTokenMultiplier
  capacityMultiplier: number; // >1.0 if we gain effective capacity
  totalBaseTokens: number;            // Sum of all baseTokens
  totalEffectiveTokens: number;       // Sum of all effectiveTokens
  strengthDistribution: {
    avg: number;
    min: number;
    max: number;
    belowThreshold: number;   // Count < 0.5
  };
}

/**
 * Token weighting layer that applies bio-forgetting strength to token estimates.
 * 
 * This makes the unified retention system capacity-extended:
 * - A message at strength 0.5 consumes 50% of its base token budget
 * - A message at strength 0.1 consumes only 10% (or min floor)
 * - A message at strength 1.0 consumes 100% (full tokens)
 * 
 * The result: More messages can "survive" pruning without being discarded,
 * they just consume less budget due to reduced "cognitive accessibility".
 */
export class BioForgettingIntegration {
  private config: BioForgettingConfig;

  constructor(config: Partial<BioForgettingConfig> = {}) {
    this.config = {
      enabled: config.enabled ?? true,
      minStrength: config.minStrength ?? 0.1,
      tokenMapping: config.tokenMapping ?? 'linear',
      expPower: config.expPower ?? 1.5,
    };
  }

  /**
   * Apply strength-based token weighting to candidates.
   * 
   * @param candidates - Base retention candidates with estimatedTokens
   * @param strengthProvider - Function to get forgetting strength for each message
   * @returns Candidates with effectiveTokens adjusted by strength
   */
  applyTokenWeighting(
    candidates: RetentionCandidate[],
    strengthProvider: (msgId: string) => number | undefined
  ): WeightedRetentionCandidate[] {
    if (!this.config.enabled) {
      // Pass-through: no weighting
      return candidates.map(c => ({
        ...c,
        baseTokens: c.estimatedTokens,
        strength: 1.0,
        effectiveTokens: c.estimatedTokens,
      }));
    }

    return candidates.map(candidate => {
      const baseTokens = candidate.estimatedTokens;
      const strength = strengthProvider(candidate.id) ?? 1.0;
      const effectiveTokens = this.calculateEffectiveTokens(baseTokens, strength, this.config.minStrength);

      return {
        ...candidate,
        baseTokens,
        strength,
        effectiveTokens,
      };
    });
  }

  /**
   * Calculate token multiplier based on strength and mapping function.
   */
  private calculateTokenMultiplier(strength: number): number {
    const clampedStrength = Math.max(0, Math.min(1, strength));
    
    switch (this.config.tokenMapping) {
      case 'linear':
        return clampedStrength;
        
      case 'exponential':
        // Exponential: strength^power. 
        // At power=1.5: 0.5 -> 0.35, low strengths cost even less
        const power = this.config.expPower ?? 1.5;
        return Math.pow(clampedStrength, power);
        
      case 'sigmoid':
        // Sigmoid: stronger effect at extremes
        // Stretch and compress through sigmoid for steeper drop-off
        const x = (clampedStrength - 0.5) * 4; // -2 to +2
        return 1 / (1 + Math.exp(-x)); // Sigmoid
        
      default:
        return clampedStrength;
    }
  }

  /**
   * Calculate effective tokens after applying strength multiplier and floor.
   */
  private calculateEffectiveTokens(
    baseTokens: number,
    strength: number,
    minStrength: number
  ): number {
    const clampedStrength = Math.max(minStrength, Math.min(1, strength));
    const multiplier = this.calculateTokenMultiplier(clampedStrength);
    return Math.ceil(baseTokens * multiplier);
  }

  /**
   * Calculate effective capacity gain from token weighting.
   * 
   * With token weighting, the "effective budget" is higher than base budget
   * because weak messages consume partial allocation.
   */
  calculateEffectiveCapacity(
    candidates: WeightedRetentionCandidate[],
    baseBudget: number
  ): EffectiveCapacityResult {
    const totalBase = candidates.reduce((sum, c) => sum + c.baseTokens, 0);
    const totalEffective = candidates.reduce((sum, c) => sum + c.effectiveTokens, 0);
    
    const strengths = candidates.map(c => c.strength);
    const avgStrength = strengths.length > 0 
      ? strengths.reduce((a, b) => a + b, 0) / strengths.length 
      : 1.0;
    const minStrength = strengths.length > 0 ? Math.min(...strengths) : 1.0;
    const maxStrength = strengths.length > 0 ? Math.max(...strengths) : 1.0;
    const belowThreshold = strengths.filter(s => s < 0.5).length;

    // Effective budget: How many base tokens could we "fit" in the same physical budget
    // If messages average 0.7 strength, we effectively have 1/0.7 = 1.43x capacity
    const capacityMultiplier = avgStrength > 0 ? 1 / avgStrength : 1.0;
    const effectiveBudget = Math.floor(baseBudget * capacityMultiplier);

    return {
      baseBudget,
      effectiveBudget,
      capacityMultiplier,
      totalBaseTokens: totalBase,
      totalEffectiveTokens: totalEffective,
      strengthDistribution: {
        avg: avgStrength,
        min: minStrength,
        max: maxStrength,
        belowThreshold,
      },
    };
  }

  /**
   * Adjust unified priority scoring to account for effective tokens.
   * 
   * When we make retention decisions after token adjust, we need to
   * ensure the decision is based on the effective token counts.
   */
  adjustPrioritiesForTokenWeighting(
    priorities: UnifiedPriority[],
    candidateMap: Map<string, WeightedRetentionCandidate>
  ): UnifiedPriority[] {
    return priorities.map(p => {
      const weighted = candidateMap.get(p.candidateId);
      if (!weighted) return p;

      // Calculate a token efficiency bonus
      // High priority + low strength = efficient retention
      const tokenEfficiency = p.priority / (weighted.effectiveTokens / 100);
      
      return {
        ...p,
        signalContributions: {
          ...p.signalContributions,
          tokenWeight: weighted.strength,
          tokenEfficiency,
        },
      };
    });
  }

  /**
   * Get current configuration.
   */
  getConfig(): BioForgettingConfig {
    return { ...this.config };
  }

  /**
   * Update configuration (enables runtime tuning).
   */
  updateConfig(config: Partial<BioForgettingConfig>): void {
    this.config = { ...this.config, ...config };
  }
}

export default BioForgettingIntegration;
