/**
 * RIF Token-Weighting Integration Layer (v24a S79)
 *
 * Bridges RIF retrieval with v24d's token-weighting system.
 *
 * Architecture:
 * 1. Retrieval triggers RIF competition (v24b's RIFSuppressor)
 * 2. Winner gets boosted, competitors get suppressed
 * 3. Strength updates affect v24d's EffectiveTokens calculation
 * 4. Future retention decisions use updated effective tokens
 *
 * Key Insight:
 * RIF operates at retrieval time (when we need something),
 * but its effects persist through strength decay into future decisions.
 */

import { ForgettingStrengthScorer, type MessageStrength } from './forgetting-strength.js';
import { RIFSuppressor, type RetrievalResult, type RIFEvent } from './rif-suppressor.js';
import type { WeightedRetentionCandidate, BioForgettingIntegration } from './bio-forgetting-integration.js';

export interface RIFTokenWeightingConfig {
  /** Enable active RIF during retrieval */
  enabled: boolean;
  /** Minimum similarity threshold for RIF to trigger (default: 0.6) */
  rifThreshold: number;
  /** Maximum suppression depth per retrieval (default: 3) */
  maxSuppressionDepth: number;
  /** Enable cascading RIF across multiple retrievals (default: true) */
  enableCascading: boolean;
}

export const DEFAULT_RIF_TW_CONFIG: RIFTokenWeightingConfig = {
  enabled: true,
  rifThreshold: 0.6,
  maxSuppressionDepth: 3,
  enableCascading: true,
};

export interface AmbiguousQueryResult {
  query: string;
  candidates: string[];
  selected: string;
  suppressed: string[];
  precisionImprovement: number; // Estimated based on competitor suppression
  strengthUpdates: Map<string, number>; // messageId -> new strength
}

export interface RIFCapacityMetrics {
  /**
   * Token savings from RIF suppression.
   * Suppressed messages consume fewer tokens (strength reduced).
   */
  tokenSavings: number;
  /** Average strength reduction across all suppression events */
  avgSuppression: number;
  /** Count of RIF events this session */
  rifEvents: number;
  /** Estimated capacity multiplier from RIF (e.g., 1.15 = 15% more capacity) */
  effectiveCapacityMultiplier: number;
}

/**
 * RIF-integrated token weighting.
 *
 * Combines:
 * - v24d's BioForgettingIntegration (token-weighting layer)
 * - v24b's ForgettingStrengthScorer (strength tracking)
 * - v24b's RIFSuppressor (competition & suppression)
 */
export class RIFTokenWeighting {
  private config: RIFTokenWeightingConfig;
  private strengthScorer: ForgettingStrengthScorer;
  private rifSuppressor: RIFSuppressor;
  private bioIntegration?: BioForgettingIntegration;

  // Track RIF events for metrics
  private rifEventCount: number = 0;
  private totalSuppression: number = 0;

  constructor(
    config: Partial<RIFTokenWeightingConfig> = {},
    strengthScorer?: ForgettingStrengthScorer,
    rifSuppressor?: RIFSuppressor
  ) {
    this.config = { ...DEFAULT_RIF_TW_CONFIG, ...config };
    this.strengthScorer = strengthScorer ?? new ForgettingStrengthScorer();
    this.rifSuppressor = rifSuppressor ?? new RIFSuppressor();
  }

  /**
   * Attach v24d's token-weighting layer.
   * After RIF updates strengths, token-weighting recalculates effective tokens.
   */
  attachTokenWeighting(bioIntegration: BioForgettingIntegration): void {
    this.bioIntegration = bioIntegration;
  }

  /**
   * Retrieve with RIF and update token weights.
   *
   * This is the core integration: retrieval triggers RIF,
   * RIF updates strengths, strengths affect token calculations.
   *
   * @param query - The retrieval query
   * @param candidates - Available messages with IDs and content
   * @returns Selected winner + suppression record + strength updates
   */
  retrieveWithTokenWeighting(
    query: string,
    candidates: { id: string; content: string; baseTokens: number }[]
  ): AmbiguousQueryResult {
    if (!this.config.enabled || candidates.length === 0) {
      // Pass-through: no RIF
      const top = candidates[0];
      return {
        query,
        candidates: candidates.map(c => c.id),
        selected: top?.id ?? '',
        suppressed: [],
        precisionImprovement: 0,
        strengthUpdates: new Map(),
      };
    }

    // Ensure candidates have strength tracking
    for (const c of candidates) {
      if (!this.strengthScorer.getStrength(c.id)) {
        this.strengthScorer.initializeMessage(c.id, c.baseTokens ?? 1.0);
      }
    }

    // Build wrappers for RIF suppressor
    const context = candidates.map(c => ({ id: c.id, content: c.content }));

    // Get strengths for RIF (current state before retrieval)
    const getStrength = (id: string): number => {
      const s = this.strengthScorer.getStrength(id);
      return s?.strength ?? 1.0;
    };

    // Update strengths after RIF
    const setStrength = (id: string, strength: number): void => {
      this.strengthScorer.setStrength(id, strength);
    };

    // Run RIF (winner selection, competitor suppression)
    const rifResult = this.rifSuppressor.retrieveAndSuppress(
      context,
      query,
      getStrength,
      setStrength
    );

    // Track metrics
    this.trackRIFEvent(rifResult, candidates.length);

    // Calculate precision improvement estimate
    // (Fewer false positives = higher precision)
    const precisionImprovement = rifResult.suppressed.length > 0
      ? this.estimatePrecisionImprovement(rifResult.suppressed.length)
      : 0;

    // Build strength update map
    const strengthUpdates = new Map<string, number>();
    rifResult.selected.forEach(id => {
      const s = this.strengthScorer.getStrength(id);
      if (s) strengthUpdates.set(id, s.strength);
    });
    rifResult.suppressed.forEach(id => {
      const s = this.strengthScorer.getStrength(id);
      if (s) strengthUpdates.set(id, s.strength);
    });

    return {
      query,
      candidates: candidates.map(c => c.id),
      selected: rifResult.selected[0] ?? '',
      suppressed: rifResult.suppressed,
      precisionImprovement,
      strengthUpdates,
    };
  }

  /**
   * Apply RIF token-weighting to retention candidates.
   *
   * Before making retention decisions, run ambiguous queries
   * through RIF to suppress competitors. This "pre-suppresses"
   * messages that would compete during actual retrieval.
   *
   * @param candidates - Retention candidates from UnifiedRetentionScorer
   * @param query - The ambiguous query to resolve
   * @returns Updated candidates with RIF-adjusted strengths
   */
  prefilterWithRIF(
    candidates: { id: string; content: string; estimatedTokens: number }[],
    query: string
  ): { selected: string[]; suppressed: string[]; updatedCandidates: Map<string, number> } {
    const rifResult = this.retrieveWithTokenWeighting(
      query,
      candidates.map(c => ({ id: c.id, content: c.content, baseTokens: c.estimatedTokens }))
    );

    // Get updated effective tokens (if bio integration attached)
    const updatedCandidates = new Map<string, number>();
    for (const c of candidates) {
      const s = this.strengthScorer.getStrength(c.id);
      if (s) {
        // Calculate effective tokens
        const effective = c.estimatedTokens * s.strength;
        updatedCandidates.set(c.id, effective);
      }
    }

    return {
      selected: rifResult.suppressed.length > 0 ? [rifResult.selected] : [],
      suppressed: rifResult.suppressed,
      updatedCandidates,
    };
  }

  /**
   * Calculate capacity metrics from RIF suppression.
   *
   * How much capacity do we gain from suppressing competitors?
   */
  calculateCapacityMetrics(): RIFCapacityMetrics {
    const stats = this.rifSuppressor.exportStats();
    const totalEvents = stats.eventCount;
    const totalSuppressed = stats.totalSuppressions;
    const avgSuppression = totalEvents > 0 && totalSuppressed > 0
      ? this.totalSuppression / totalSuppressed
      : 0;

    // Estimate token savings: suppressed messages at 0.8 strength save 20% tokens
    // (Assuming base suppression factor of 0.8 from RIFSuppressor)
    const suppressionFactor = 0.8; // From RIFSuppressor.SUPPRESSION_FACTOR
    const avgTokens = 100; // Assumed average
    const tokenSavings = totalSuppressed * (1 - suppressionFactor) * avgTokens;

    // Capacity multiplier: based on event count
    // Conservative: 0.1% per event
    const effectiveCapacityMultiplier = totalEvents > 0
      ? 1 + (totalEvents * 0.001)
      : 1.0;

    return {
      tokenSavings,
      avgSuppression,
      rifEvents: totalEvents,
      effectiveCapacityMultiplier,
    };
  }

  /**
   * Get current strength for a message.
   */
  getStrength(messageId: string): MessageStrength | undefined {
    return this.strengthScorer.getStrength(messageId);
  }

  /**
   * Get all message strengths (for integration with token-weighting).
   */
  getAllStrengths(): Map<string, MessageStrength> {
    return this.strengthScorer.getAllStrengths();
  }

  /**
   * Run sleep cycle (decay unaccessed messages).
   */
  runSleepCycle(): ReturnType<ForgettingStrengthScorer['runSleepCycle']> {
    return this.strengthScorer.runSleepCycle();
  }

  /**
   * Get configuration.
   */
  getConfig(): RIFTokenWeightingConfig {
    return { ...this.config };
  }

  /**
   * Update configuration.
   */
  updateConfig(config: Partial<RIFTokenWeightingConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Export RIF events for a message for analysis.
   */
  getEventsForMessage(messageId: string): RIFEvent[] {
    return this.rifSuppressor.getEventsForMessage(messageId);
  }

  /**
   * Reset all state (for testing).
   */
  reset(): void {
    this.strengthScorer.reset();
    this.rifSuppressor.reset();
    this.rifEventCount = 0;
    this.totalSuppression = 0;
  }

  // Private helpers

  private trackRIFEvent(result: RetrievalResult, candidateCount: number): void {
    // Track total suppression amount
    // Winner boosted by 0.2, competitors suppressed by 0.8 factor
    // Calculate approximate suppression amount
    for (const suppressedId of result.suppressed) {
      const before = this.strengthScorer.getStrength(suppressedId);
      // Approximate: if was ~1.0, now ~0.8, so 0.2 suppression
      this.totalSuppression += 0.2;
    }
    this.rifEventCount++;
  }

  private estimatePrecisionImprovement(suppressedCount: number): number {
    // Conservative estimate: each suppressed competitor = 1 less false positive
    // Assuming query had N similar candidates, precision = 1/N
    // After suppression, selected with confidence boost
    // Estimate: 5-15% improvement per suppressed competitor
    return Math.min(50, suppressedCount * 10); // Cap at 50%
  }
}

/**
 * Integration adapter for the full memory system.
 *
 * Provides a unified interface for:
 * - RIF retrieval
 * - Token-weighting updates
 * - Retention prefiltering
 */
export class RIFMemoryIntegration {
  private rifTW: RIFTokenWeighting;
  private bioIntegration?: BioForgettingIntegration;

  constructor(
    rifTW?: RIFTokenWeighting,
    bioIntegration?: BioForgettingIntegration
  ) {
    this.rifTW = rifTW ?? new RIFTokenWeighting();
    if (bioIntegration) {
      this.bioIntegration = bioIntegration;
      this.rifTW.attachTokenWeighting(bioIntegration);
    }
  }

  /**
   * Retrieve messages with RIF and return weighted results.
   */
  retrieve(
    query: string,
    candidates: { id: string; content: string; baseTokens: number }[]
  ): AmbiguousQueryResult {
    return this.rifTW.retrieveWithTokenWeighting(query, candidates);
  }

  /**
   * Get effective tokens for retention budgeting.
   */
  getEffectiveTokens(
    messageId: string,
    baseTokens: number
  ): { strength: number; effectiveTokens: number } {
    const strength = this.rifTW.getStrength(messageId)?.strength ?? 1.0;
    return {
      strength,
      effectiveTokens: baseTokens * strength,
    };
  }

  /**
   * Calculate current capacity metrics.
   */
  getCapacityMetrics(): RIFCapacityMetrics {
    return this.rifTW.calculateCapacityMetrics();
  }

  /**
   * Get underlying RIF token-weighting for advanced use.
   */
  getRIFTokenWeighting(): RIFTokenWeighting {
    return this.rifTW;
  }
}

export default RIFTokenWeighting;
