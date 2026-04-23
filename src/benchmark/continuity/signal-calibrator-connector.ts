/**
 * Signal-to-Calibrator Connector (Session 37)
 *
 * Bridges the gap between:
 * - v24d EpisodeSummarizer: outputs DirectedRelation with ConfidenceSignals
 * - v24b EpisodeReasoningDelta adapter: uses expectedInfluence (heuristic)
 *
 * The Missing Glue: Converts confidence signals to calibrated confidence
 * for better prediction of reasoning delta.
 *
 * Based on v24a's confidence-calibration-design.md
 */

import type { EpisodeSummary, Decision, Insight, Constraint } from "../../core/episode-summarizer.js";
import type { DirectedRelation } from "../../core/episode-summarizer.js";

/**
 * Confidence granular signals for calibration (from v24d's EpisodeSummarizer)
 */
export interface ConfidenceSignals {
  patternMatchQuality: number; // 0-1, regex match completeness
  semanticCoherence: number; // 0-1, concept proximity
  contextSupport: number; // 0-1, surrounding high-signal words
  conceptSalience: number; // 0-1, frequency in episode
}

/**
 * Directed relation with confidence signals for calibration
 */
export interface DirectedRelationWithSignals extends DirectedRelation {
  confidenceSignals: ConfidenceSignals;
}

/**
 * Episode data prepared for calibration
 */
export interface EpisodeForCalibration {
  episodeId: string;
  topic: string;
  timestamp: number;
  decisions: Decision[];
  insights: Insight[];
  constraints: Constraint[];
  relations: Array<DirectedRelation & { confidenceSignals?: ConfidenceSignals }>;
}

/**
 * Calibrated influence result with component breakdown
 */
export interface CalibratedEpisodeInfluence {
  episodeId: string;
  /** Calibrated confidence score (0-1) */
  calibratedInfluence: number;
  /** Raw heuristic score for comparison */
  heuristicInfluence: number;
  /** Component breakdown for analysis */
  components: {
    decisionScore: number;
    insightScore: number;
    constraintScore: number;
    relationScore: number;
    calibratedRelationScore: number;
  };
  /** Whether calibration was applied */
  calibrationApplied: boolean;
}

/**
 * Converts ConfidenceSignals → relation confidence (weighted combination)
 *
 * Weights based on cognitive reliability:
 * - semanticCoherence (0.35): High weight - meaning matters most
 * - patternMatchQuality (0.25): Medium-high - extraction accuracy
 * - contextSupport (0.25): Medium - corroborating signals
 * - conceptSalience (0.15): Lower - frequency can be misleading
 */
export function signalsToRelationConfidence(signals: ConfidenceSignals): number {
  const weighted =
    signals.semanticCoherence * 0.35 +
    signals.patternMatchQuality * 0.25 +
    signals.contextSupport * 0.25 +
    signals.conceptSalience * 0.15;
  return Math.max(0, Math.min(1, weighted));
}

/**
 * Signal Calibrator Connector
 *
 * Converts episode + confidence signals → calibrated influence score
 * Replaces heuristic expectedInfluence with signal-calibrated scoring
 */
export class SignalCalibratorConnector {
  private useCalibration: boolean;

  constructor(useCalibration = true) {
    this.useCalibration = useCalibration;
  }

  /**
   * Enable/disable calibration
   */
  setCalibrationEnabled(enabled: boolean): void {
    this.useCalibration = enabled;
  }

  /**
   * Calibrate episode influence using confidence signals
   *
   * @param episode - EpisodeSummary to calibrate
   * @param relations - Relations with confidence signals (from v24d)
   * @returns Calibrated influence with component breakdown
   */
  calibrateEpisodeInfluence(
    episode: EpisodeSummary,
    relations: Array<DirectedRelation & { confidenceSignals?: ConfidenceSignals }>
  ): CalibratedEpisodeInfluence {
    // Calculate content richness (heuristic for non-relation content)
    const decisionScore = Math.min(1, episode.decisions.length * 0.25);
    const insightScore = Math.min(1, episode.insights.length * 0.25);
    const constraintScore = Math.min(1, episode.constraints.length * 0.15);

    // Heuristic relation score
    const heuristicRelationScore = Math.min(1, relations.length * 0.1);

    // Calculate calibrated relation score from confidence signals
    const calibratedRelationScore = this.calculateCalibratedRelationScore(relations);

    // Heuristic influence (v24b's original calculation)
    const heuristicInfluence = 0.3 + (
      (decisionScore * 0.35 +
       insightScore * 0.35 +
       constraintScore * 0.15 +
       heuristicRelationScore * 0.15) * 0.6
    );

    // Calibrated influence: uses signal-derived relation score
    // Give calibrated relations higher weight since we have good signals
    const calibratedInfluence = this.useCalibration
      ? 0.3 + (
          (decisionScore * 0.30 +
           insightScore * 0.30 +
           constraintScore * 0.10 +
           calibratedRelationScore * 0.30) * 0.6
        )
      : heuristicInfluence;

    return {
      episodeId: episode.episodeId,
      calibratedInfluence: Math.max(0.3, Math.min(0.95, calibratedInfluence)),
      heuristicInfluence: Math.max(0.3, Math.min(0.95, heuristicInfluence)),
      components: {
        decisionScore,
        insightScore,
        constraintScore,
        relationScore: heuristicRelationScore,
        calibratedRelationScore,
      },
      calibrationApplied: this.useCalibration && relations.length > 0,
    };
  }

  /**
   * Calculate calibrated relation score from confidence signals
   *
   * Uses top 3 relations weighted by calibrated confidence
   * Rationale: High-confidence relations matter more than many low-confidence ones
   */
  private calculateCalibratedRelationScore(
    relations: Array<DirectedRelation & { confidenceSignals?: ConfidenceSignals }>
  ): number {
    if (relations.length === 0) {
      return 0.3; // Default when no relations
    }

    // Convert each relation's signals to calibrated confidence
    const calibratedScores = relations.map((rel) => ({
      ...rel,
      calibratedConfidence: signalsToRelationConfidence(rel.confidenceSignals ?? { patternMatchQuality: 0.5, semanticCoherence: 0.5, contextSupport: 0.5, conceptSalience: 0.5 }),
    }));

    // Sort by calibrated confidence desc
    const sorted = [...calibratedScores].sort(
      (a, b) => b.calibratedConfidence - a.calibratedConfidence
    );

    // Take top 3 to avoid dilution
    const topN = sorted.slice(0, Math.min(3, sorted.length));

    // Weighted average by calibrated confidence
    const totalWeight = topN.reduce(
      (sum, r) => sum + r.calibratedConfidence,
      0
    );

    if (totalWeight === 0) {
      return 0.3;
    }

    const weightedSum = topN.reduce(
      (sum, r) => sum + r.calibratedConfidence * r.calibratedConfidence,
      0
    );

    return Math.min(1, weightedSum / totalWeight);
  }

  /**
   * Compare heuristic vs calibrated for validation
   *
   * @param episode - Episode to analyze
   * @param relations - Relations with confidence signals
   * @returns Comparison showing difference between methods
   */
  compareHeuristicVsCalibrated(
    episode: EpisodeSummary,
    relations: Array<DirectedRelation & { confidenceSignals?: ConfidenceSignals }>
  ): {
    heuristic: number;
    calibrated: number;
    difference: number;
    percentChange: number;
  } {
    const result = this.calibrateEpisodeInfluence(episode, relations);
    const difference = result.calibratedInfluence - result.heuristicInfluence;
    const percentChange =
      result.heuristicInfluence > 0
        ? (difference / result.heuristicInfluence) * 100
        : 0;

    return {
      heuristic: result.heuristicInfluence,
      calibrated: result.calibratedInfluence,
      difference,
      percentChange,
    };
  }

  /**
   * Create mock relations with confidence signals (for testing)
   */
  createMockRelationsWithSignals(count: number): DirectedRelationWithSignals[] {
    return Array.from({ length: count }, (_, i) => ({
      type: i % 2 === 0 ? "enables" : "requires",
      source: `concept${i}`,
      target: `concept${i + 1}`,
      confidence: 0.7 + i * 0.05, // Increasing confidence
      context: `Mock relation ${i}`,
      confidenceSignals: {
        patternMatchQuality: 0.8 + i * 0.03,
        semanticCoherence: 0.75 + i * 0.04,
        contextSupport: 0.7 + i * 0.02,
        conceptSalience: 0.6 + i * 0.05,
      },
    }));
  }
}

export default SignalCalibratorConnector;

/**
 * Singleton instance for convenience
 */
const defaultConnector = new SignalCalibratorConnector();

/**
 * Convenience export: calibrate episode influence with default settings
 * Session 38: Exported function for episode-reasoning-adapter integration
 */
export function calibrateEpisodeInfluence(
  episode: EpisodeSummary,
  relations: DirectedRelation[]
): CalibratedEpisodeInfluence {
  return defaultConnector.calibrateEpisodeInfluence(episode, relations);
}

/**
 * Convenience export: convert signals to confidence
 */
export function calibrateSignals(signals: ConfidenceSignals): number {
  return signalsToRelationConfidence(signals);
}
