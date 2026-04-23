/**
 * Cold Start Calibration Index
 * 
 * Bridges calibration scores to weighted cold-start episode selection.
 * 
 * Problem: ColdStartOrchestrator selects episodes by recency only.
 * Solution: Add confidence-weighted selection using calibrated episode scores.
 * 
 * Integration:
 * - v24d SessionConfidenceStore: persistence
 * - v24d ConfidenceSchema: tier classification  
 * - v24b EpisodeSummary: episode data with averageConfidence
 */

import type { EpisodeSummary } from "./episode-summarizer.js";

// ============================================================================
// Types
// ============================================================================

export type SelectionStrategy = "confidence" | "recency" | "hybrid";

export type PriorityTier = "critical" | "high" | "medium" | "low";

export interface HybridConfig {
  confidenceWeight: number;
  recencyWeight: number;
  recencyHalflifeMs: number;
}

export interface WeightedEpisode {
  episode: EpisodeSummary;
  confidenceScore: number;
  recencyScore: number;
  hybridScore: number;
  priorityTier: PriorityTier;
}

export interface SelectionResult {
  selected: WeightedEpisode[];
  strategy: SelectionStrategy;
  metrics: {
    avgConfidence: number;
    avgRecency: number;
    highConfidenceCount: number; // episodes with confidence >= 0.6
    precisionAtK: number;
    recallAtK: number;
  };
}

// ============================================================================
// Configuration
// ============================================================================

export const DEFAULT_HYBRID_CONFIG: HybridConfig = {
  confidenceWeight: 0.6,
  recencyWeight: 0.4,
  recencyHalflifeMs: 24 * 60 * 60 * 1000, // 1 day
};

// Tier thresholds from v24d's ConfidenceSchema
export const TIER_THRESHOLDS: Record<PriorityTier, number> = {
  critical: 0.85,
  high: 0.65,
  medium: 0.45,
  low: 0.0,
};

// ============================================================================
// Cold Start Calibration Index
// ============================================================================

export class ColdStartCalibrationIndex {
  private episodes: Map<string, EpisodeSummary> = new Map();
  private currentTime: number = Date.now();
  private hybridConfig: HybridConfig;
  private referenceTime: number;

  constructor(
    hybridConfig: Partial<HybridConfig> = {},
    referenceTime: number = Date.now()
  ) {
    this.hybridConfig = { ...DEFAULT_HYBRID_CONFIG, ...hybridConfig };
    this.referenceTime = referenceTime;
    this.currentTime = referenceTime;
  }

  /**
   * Register an episode with its calibration score.
   * Called when new episodes are created or loaded from persistence.
   */
  registerEpisode(episode: EpisodeSummary): void {
    this.episodes.set(episode.episodeId, episode);
  }

  /**
   * Register multiple episodes at once.
   */
  registerEpisodes(episodes: EpisodeSummary[]): void {
    for (const episode of episodes) {
      this.registerEpisode(episode);
    }
  }

  /**
   * Calculate normalized confidence score (0-1)
   */
  calculateConfidenceScore(episode: EpisodeSummary): number {
    // averageConfidence is already normalized 0-1 from EpisodeSummary
    // Use a sigmoid to amplify differences for high-confidence episodes
    const rawConfidence = episode.averageConfidence ?? 0.5;
    
    // Squaring amplifies high confidence, reduces low confidence
    // 0.9^2 = 0.81, 0.5^2 = 0.25, 0.3^2 = 0.09
    return Math.pow(rawConfidence, 2);
  }

  /**
   * Calculate normalized recency score (0-1)
   * Uses exponential decay: newer = higher
   */
  calculateRecencyScore(episode: EpisodeSummary): number {
    const ageMs = this.referenceTime - episode.timestamp;
    const halflife = this.hybridConfig.recencyHalflifeMs;
    
    // Exponential decay: score = 0.5^(age/halflife)
    // When age = 0, score = 1
    // When age = halflife, score = 0.5
    // When age = 2*halflife, score = 0.25
    const decay = Math.pow(0.5, ageMs / halflife);
    
    // Normalize to 0-1
    return Math.max(0, Math.min(1, decay));
  }

  /**
   * Calculate hybrid score combining confidence and recency.
   * Hybrid = weight * confidence + weight * recency
   */
  calculateHybridScore(episode: EpisodeSummary): number {
    const confidenceScore = this.calculateConfidenceScore(episode);
    const recencyScore = this.calculateRecencyScore(episode);

    const hybrid =
      this.hybridConfig.confidenceWeight * confidenceScore +
      this.hybridConfig.recencyWeight * recencyScore;

    return Math.max(0, Math.min(1, hybrid));
  }

  /**
   * Determine priority tier based on confidence.
   */
  calculatePriorityTier(confidence: number): PriorityTier {
    if (confidence >= TIER_THRESHOLDS.critical) return "critical";
    if (confidence >= TIER_THRESHOLDS.high) return "high";
    if (confidence >= TIER_THRESHOLDS.medium) return "medium";
    return "low";
  }

  /**
   * Create a weighted episode with all scores calculated.
   */
  createWeightedEpisode(episode: EpisodeSummary): WeightedEpisode {
    const confidenceScore = this.calculateConfidenceScore(episode);
    const recencyScore = this.calculateRecencyScore(episode);
    const hybridScore = this.calculateHybridScore(episode);

    return {
      episode,
      confidenceScore,
      recencyScore,
      hybridScore,
      priorityTier: this.calculatePriorityTier(episode.averageConfidence ?? 0.5),
    };
  }

  /**
   * Select episodes using specified strategy.
   * 
   * @param maxEpisodes Maximum number to select
   * @param strategy Selection strategy: "confidence" | "recency" | "hybrid"
   * @returns Selection result with metrics
   */
  selectEpisodes(
    maxEpisodes: number,
    strategy: SelectionStrategy = "hybrid"
  ): SelectionResult {
    const allEpisodes = Array.from(this.episodes.values());
    
    if (allEpisodes.length === 0) {
      return {
        selected: [],
        strategy,
        metrics: {
          avgConfidence: 0,
          avgRecency: 0,
          highConfidenceCount: 0,
          precisionAtK: 0,
          recallAtK: 0,
        },
      };
    }

    // Calculate weighted scores for all episodes
    const weighted = allEpisodes.map((ep) => this.createWeightedEpisode(ep));

    // Sort by appropriate score
    let sorted: WeightedEpisode[];
    switch (strategy) {
      case "confidence":
        sorted = weighted.sort((a, b) => b.confidenceScore - a.confidenceScore);
        break;
      case "recency":
        sorted = weighted.sort((a, b) => b.recencyScore - a.recencyScore);
        break;
      case "hybrid":
      default:
        sorted = weighted.sort((a, b) => b.hybridScore - a.hybridScore);
        break;
    }

    // Select top-K
    const selected = sorted.slice(0, Math.min(maxEpisodes, sorted.length));

    // Calculate metrics
    const highConfidenceThreshold = 0.6;
    const highConfidenceCount = selected.filter(
      (w) => (w.episode.averageConfidence ?? 0) >= highConfidenceThreshold
    ).length;

    const totalHighConfidence = allEpisodes.filter(
      (ep) => (ep.averageConfidence ?? 0) >= highConfidenceThreshold
    ).length;

    const precisionAtK = totalHighConfidence > 0 ? highConfidenceCount / selected.length : 0;
    const recallAtK = totalHighConfidence > 0 ? highConfidenceCount / totalHighConfidence : 0;

    return {
      selected,
      strategy,
      metrics: {
        avgConfidence:
          selected.reduce((sum, w) => sum + (w.episode.averageConfidence ?? 0), 0) /
          selected.length,
        avgRecency:
          selected.reduce((sum, w) => sum + w.recencyScore, 0) / selected.length,
        highConfidenceCount,
        precisionAtK,
        recallAtK,
      },
    };
  }

  /**
   * Get episodes by priority tier (for focused selection).
   */
  getEpisodesByTier(tier: PriorityTier): WeightedEpisode[] {
    const allEpisodes = Array.from(this.episodes.values());
    const threshold = TIER_THRESHOLDS[tier];
    const nextTierThreshold =
      tier === "critical"
        ? 1.0
        : tier === "high"
        ? TIER_THRESHOLDS.critical
        : tier === "medium"
        ? TIER_THRESHOLDS.high
        : TIER_THRESHOLDS.medium;

    return allEpisodes
      .filter((ep) => {
        const conf = ep.averageConfidence ?? 0;
        return conf >= threshold && conf < nextTierThreshold;
      })
      .map((ep) => this.createWeightedEpisode(ep))
      .sort((a, b) => b.hybridScore - a.hybridScore);
  }

  /**
   * Clear all registered episodes.
   */
  clear(): void {
    this.episodes.clear();
  }

  /**
   * Get count of registered episodes.
   */
  getEpisodeCount(): number {
    return this.episodes.size;
  }

  /**
   * Set reference time (for deterministic testing).
   */
  setReferenceTime(time: number): void {
    this.referenceTime = time;
  }
}

/**
 * Factory function for creating configured index.
 */
export function createColdStartCalibrationIndex(
  config?: Partial<HybridConfig>,
  referenceTime?: number
): ColdStartCalibrationIndex {
  return new ColdStartCalibrationIndex(config, referenceTime);
}

export default ColdStartCalibrationIndex;
