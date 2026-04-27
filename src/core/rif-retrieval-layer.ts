/**
 * RIF Retrieval Layer (S79)
 *
 * Adds Retrieval-Induced Forgetting to v24d's token-weighting layer.
 *
 * Architecture:
 * Messages → Unified Scorer → Token-Weighting (v24d) → RIF Retrieval → Results
 *                         ↓                          ↓
 *                    (strength-weight)       (competition suppression)
 *
 * What This Does:
 * - When retrieving: finds ALL matches, selects winner, suppresses competitors
 * - Integrates with v24d's token-weighting to update strengths
 * - Provides retrieval precision improvement on ambiguous queries
 *
 * Key Insight from Anderson et al. (2016):
 * "Retrieval induces adaptive forgetting via cortical pattern suppression"
 * - Winner: +0.2 strength (Hebbian + RIF boost)
 * - Competitors: ×0.8 strength (active inhibition)
 */

import type { MessageStrength } from './forgetting-strength.js';
import { ForgettingStrengthScorer } from './forgetting-strength.js';

export interface RIFRetrievalConfig {
  /** Similarity threshold for competition (default: 0.6) */
  similarityThreshold: number;
  /** Strength boost for winner (default: 0.2) */
  winnerBoost: number;
  /** Suppression factor for competitors (default: 0.8) */
  suppressionFactor: number;
  /** Maximum suppression depth (default: 3) */
  maxDepth: number;
  /** Enable cascading suppression (default: true) */
  cascadeSuppression: boolean;
}

export const DEFAULT_RIF_CONFIG: RIFRetrievalConfig = {
  similarityThreshold: 0.6,
  winnerBoost: 0.2,
  suppressionFactor: 0.8,
  maxDepth: 3,
  cascadeSuppression: true,
};

export interface RIFRetrievalResult {
  /** Selected winner message ID */
  winner: string;
  /** Suppressed competitor IDs */
  competitors: string[];
  /** Raw similarity scores for all candidates */
  similarities: Map<string, number>;
  /** RIF effects applied */
  effects: {
    winnerBoosted: boolean;
    competitorsSuppressed: number;
  };
}

export interface RetrievableMessage {
  id: string;
  content: string;
  strength?: number;
}

/**
 * RIF Retrieval Layer
 *
 * Implements active competition during retrieval.
 * Works alongside v24d's token-weighting layer.
 */
export class RIFRetrievalLayer {
  private config: RIFRetrievalConfig;
  private strengthScorer: ForgettingStrengthScorer;
  private retrievalCount = 0;

  constructor(
    strengthScorer?: ForgettingStrengthScorer,
    config?: Partial<RIFRetrievalConfig>
  ) {
    this.strengthScorer = strengthScorer ?? new ForgettingStrengthScorer();
    this.config = { ...DEFAULT_RIF_CONFIG, ...config };
  }

  /**
   * Retrieve with RIF competition
   *
   * Core mechanism:
   * 1. Find all candidates above similarity threshold
   * 2. If single match: standard retrieve
   * 3. If multiple competitors: apply RIF
   *    - Select winner (highest similarity × strength)
   *    - Boost winner strength
   *    - Suppress all competitors
   * 4. Return winner + suppression record
   *
   * @param query - Retrieval query
   * @param candidates - Available message candidates
   */
  retrieveWithCompetition(
    query: string,
    candidates: RetrievableMessage[]
  ): RIFRetrievalResult {
    this.retrievalCount++;

    // Ensure all candidates have strength tracking
    for (const msg of candidates) {
      if (!this.strengthScorer.getStrength(msg.id)) {
        this.strengthScorer.initializeMessage(msg.id, msg.strength ?? 1.0);
      }
    }

    // Calculate similarities
    const similarities = this.calculateSimilarities(query, candidates);

    // Find competitors above threshold
    const qualifiedCandidates = candidates
      .map((msg) => ({
        id: msg.id,
        similarity: similarities.get(msg.id) ?? 0,
        strength: this.strengthScorer.getStrength(msg.id)!.strength,
      }))
      .filter((c) => c.similarity >= this.config.similarityThreshold);

    if (qualifiedCandidates.length === 0) {
      return {
        winner: '',
        competitors: [],
        similarities,
        effects: { winnerBoosted: false, competitorsSuppressed: 0 },
      };
    }

    // Single match - no competition, just boost
    if (qualifiedCandidates.length === 1) {
      const winnerId = qualifiedCandidates[0].id;
      this.applyHebbianStrengthening(winnerId);
      return {
        winner: winnerId,
        competitors: [],
        similarities,
        effects: { winnerBoosted: true, competitorsSuppressed: 0 },
      };
    }

    // Multiple competitors - apply full RIF competition
    return this.applyRIFCompetition(qualifiedCandidates, similarities);
  }

  /**
   * Apply RIF competition: select winner, suppress competitors
   */
  private applyRIFCompetition(
    candidates: { id: string; similarity: number; strength: number }[],
    allSimilarities: Map<string, number>
  ): RIFRetrievalResult {
    // Select winner: highest (similarity × strength) for memory-strength weighted relevance
    const scored = candidates.map((c) => ({
      ...c,
      score: c.similarity * c.strength, // Weighted by memory strength
    }));
    scored.sort((a, b) => b.score - a.score);

    const winner = scored[0];
    const competitors = scored.slice(1);

    // Apply RIF effects
    this.applyHebbianStrengthening(winner.id);
    this.applyRIFBoost(winner.id);
    const suppressedIds = this.suppressCompetitors(competitors);

    // Log to v24d's token-weighting layer (via strength scorer)
    this.logRIFEvent(winner.id, suppressedIds);

    return {
      winner: winner.id,
      competitors: suppressedIds,
      similarities: allSimilarities,
      effects: {
        winnerBoosted: true,
        competitorsSuppressed: suppressedIds.length,
      },
    };
  }

  /**
   * Calculate similarity scores (placeholder for embeddings)
   * Simple keyword overlap for now
   */
  private calculateSimilarities(
    query: string,
    messages: RetrievableMessage[]
  ): Map<string, number> {
    const queryTerms = new Set(this.tokenize(query));
    const similarities = new Map<string, number>();

    for (const msg of messages) {
      const msgTerms = new Set(this.tokenize(msg.content));
      const intersection = new Set([...queryTerms].filter((t) => msgTerms.has(t)));
      const union = new Set([...queryTerms, ...msgTerms]);
      const jaccard = union.size > 0 ? intersection.size / union.size : 0;
      similarities.set(msg.id, jaccard);
    }

    return similarities;
  }

  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^\w\s]/g, '')
      .split(/\s+/)
      .filter((t) => t.length > 2);
  }

  /**
   * Standard Hebbian strengthening on access
   */
  private applyHebbianStrengthening(messageId: string): void {
    this.strengthScorer.accessMessage(messageId);
  }

  /**
   * Additional RIF-specific boost for winner
   */
  private applyRIFBoost(messageId: string): void {
    const strength = this.strengthScorer.getStrength(messageId);
    if (strength) {
      strength.strength = Math.min(
        1.0,
        strength.strength + this.config.winnerBoost
      );
    }
  }

  /**
   * Suppress competitors via strength reduction
   */
  private suppressCompetitors(
    competitors: { id: string }[]
  ): string[] {
    const suppressed: string[] = [];
    const limit = Math.min(competitors.length, this.config.maxDepth);

    for (let i = 0; i < limit; i++) {
      const competitor = competitors[i];
      const current = this.strengthScorer.getStrength(competitor.id);
      if (current) {
        current.strength = Math.max(
          0.1,
          current.strength * this.config.suppressionFactor
        );
        suppressed.push(competitor.id);
      }
    }

    return suppressed;
  }

  /**
   * Log RIF event for analysis
   */
  private logRIFEvent(winner: string, suppressed: string[]): void {
    // This is where integration with v24d's tracking could happen
    // For now: just increment counter
  }

  /**
   * Get current strength for a message
   */
  getStrength(messageId: string): MessageStrength | undefined {
    return this.strengthScorer.getStrength(messageId);
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<RIFRetrievalLayer['config']>): void {
    Object.assign(this.config, config);
  }

  /**
   * Get retrieval statistics
   */
  getStats(): {
    retrievalCount: number;
    config: RIFRetrievalConfig;
  } {
    return {
      retrievalCount: this.retrievalCount,
      config: { ...this.config },
    };
  }
}

/**
 * Integration adapter for v24d's token-weighting layer
 *
 * Provides interface between RIF retrieval and token-weighting.
 */
export class RIFTokenWeightingIntegration {
  private rifLayer: RIFRetrievalLayer;

  constructor(rifLayer?: RIFRetrievalLayer) {
    this.rifLayer = rifLayer ?? new RIFRetrievalLayer();
  }

  /**
   * Retrieve and automatically update token weights
   *
   * This bridges RIF retrieval results with v24d's token-weighting.
   * After retrieval, strengths are updated, which affects:
   * - BioForgettingIntegration's token calculations
   * - UnifiedRetentionScorer's budget allocation
   *
   * @param query - The retrieval query
   * @param candidates - Available candidates (from unified scorer)
   * @returns Winner ID + updated strength values
   */
  retrieveAndUpdateWeights(
    query: string,
    candidates: RetrievableMessage[]
  ): {
    winner: string;
    suppressed: string[];
    strengthUpdates: Map<string, number>;
  } {
    const result = this.rifLayer.retrieveWithCompetition(query, candidates);

    // Build strength update map for v24d's layer
    const strengthUpdates = new Map<string, number>();

    // Winner boosted
    const winnerStrength = this.rifLayer.getStrength(result.winner);
    if (winnerStrength) {
      strengthUpdates.set(result.winner, winnerStrength.strength);
    }

    // Competitors suppressed
    for (const competitorId of result.competitors) {
      const compStrength = this.rifLayer.getStrength(competitorId);
      if (compStrength) {
        strengthUpdates.set(competitorId, compStrength.strength);
      }
    }

    return {
      winner: result.winner,
      suppressed: result.competitors,
      strengthUpdates,
    };
  }

  /**
   * Access underlying RIF layer
   */
  getRIFLayer(): RIFRetrievalLayer {
    return this.rifLayer;
  }
}

export default RIFRetrievalLayer;
