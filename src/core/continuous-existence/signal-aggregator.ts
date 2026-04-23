/**
 * Signal Aggregator: Confidence Signal → Expected Influence
 *
 * Session 40: Bridges v24d's ConfidenceSignals with v24b's expectedInfluence.
 *
 * The Missing Connector:
 * v24d EpisodeSummarizer extracts 4 confidence signals per relation
 * v24b adapter needs expectedInfluence to predict reasoning delta
 * This module: aggregates signals → calibrated influence score
 *
 * Research Question:
 * Does signal-aggregated confidence predict reasoning delta better
 * than heuristic content-counting?
 */

export interface ConfidenceSignals {
  patternMatchQuality: number; // 0-1 (v24d: capture completeness)
  semanticCoherence: number; // 0-1 (v24d: concept proximity)
  contextSupport: number; // 0-1 (v24d: signal words present)
  conceptSalience: number; // 0-1 (v24d: concept frequency)
}

export interface CalibratedInfluence {
  expectedInfluence: number; // 0-1 calibrated score
  confidence: number; // overall confidence in calibration
  signalBreakdown: {
    patternWeight: number;
    semanticWeight: number;
    contextWeight: number;
    salienceWeight: number;
  };
}

export interface AggregationConfig {
  // Dimension weights (calibration parameters)
  weights: {
    patternMatchQuality: number;
    semanticCoherence: number;
    contextSupport: number;
    conceptSalience: number;
  };
  // Score thresholds
  minConfidenceThreshold: number; // Filter low-confidence signals
  maxRelationsForCalculation: number; // Limit relations to consider
  // Output calibration
  minOutput: number; // Minimum expectedInfluence
  maxOutput: number; // Maximum expectedInfluence
}

export const DEFAULT_AGGREGATION_CONFIG: AggregationConfig = {
  weights: {
    patternMatchQuality: 0.30, // Pattern match = base reliability
    semanticCoherence: 0.25, // Coherence = relation strength
    contextSupport: 0.25, // Context = signal environment
    conceptSalience: 0.20, // Salience = importance in episode
  },
  minConfidenceThreshold: 0.5,
  maxRelationsForCalculation: 10,
  minOutput: 0.3,
  maxOutput: 0.9,
};

interface RelationWithSignals {
  type: string;
  source: string;
  target: string;
  confidence: number;
  signals?: ConfidenceSignals;
}

interface EpisodeContent {
  decisions: { text: string; importance?: number }[];
  insights: { text: string; novelty?: number }[];
  constraints: { text: string; type?: string }[];
  conceptRelations?: Map<string, RelationWithSignals[]>;
}

/**
 * SignalAggregator
 *
 * Aggregates v24d's granular ConfidenceSignals into expectedInfluence.
 * Replaces heuristic content-counting with calibrated signal aggregation.
 */
export class SignalAggregator {
  private config: AggregationConfig;

  constructor(config: Partial<AggregationConfig> = {}) {
    this.config = { ...DEFAULT_AGGREGATION_CONFIG, ...config };
  }

  /**
   * Calculate expectedInfluence from episode content with confidence signals
   *
   * This replaces v24b's heuristic:
   *   decisions.length * 0.25 + insights.length * 0.25 ...
   *
   * With signal-calibrated aggregation:
   *   aggregate(signals from relations with confidence)
   *
   * @param episode - Episode containing decisions, insights, constraints, relations
   * @returns CalibratedInfluence for ReasoningDelta adapter
   */
  calculateExpectedInfluence(episode: EpisodeContent): CalibratedInfluence {
    // Extract confidence signals from relations
    const signals = this.extractSignals(episode);

    if (signals.length === 0) {
      // Fallback to heuristic if no signals
      return this.heuristicFallback(episode);
    }

    // Aggregate signals across all relations
    const aggregated = this.aggregateSignals(signals);

    // Blend signal-based score with content richness
    const richnessScore = this.calculateRichnessScore(episode);

    // Combined: 70% signal-based, 30% content richness
    const combinedScore = aggregated * 0.7 + richnessScore * 0.3;

    // Calibrate to output range
    const calibrated = this.calibrateOutput(combinedScore);

    // Calculate per-dimension contribution
    const breakdown = this.calculateSignalBreakdown(signals);

    return {
      expectedInfluence: calibrated,
      confidence: this.calculateOverallConfidence(signals),
      signalBreakdown: breakdown,
    };
  }

  /**
   * Extract ConfidenceSignals from episode concept relations
   */
  private extractSignals(episode: EpisodeContent): ConfidenceSignals[] {
    const signals: ConfidenceSignals[] = [];

    if (!episode.conceptRelations) {
      return signals;
    }

    for (const [, relations] of episode.conceptRelations) {
      for (const relation of relations.slice(0, this.config.maxRelationsForCalculation)) {
        if (relation.signals && relation.confidence >= this.config.minConfidenceThreshold) {
          signals.push(relation.signals);
        }
      }
    }

    return signals;
  }

  /**
   * Aggregate multiple ConfidenceSignals into single score
   *
   * Uses weighted average across dimensions, then averages across relations.
   * Relations with higher individual confidence get more weight.
   */
  private aggregateSignals(signals: ConfidenceSignals[]): number {
    if (signals.length === 0) return 0;

    let totalScore = 0;
    let totalWeight = 0;

    for (const signal of signals) {
      // Calculate per-signal score using calibrated weights
      const signalScore =
        signal.patternMatchQuality * this.config.weights.patternMatchQuality +
        signal.semanticCoherence * this.config.weights.semanticCoherence +
        signal.contextSupport * this.config.weights.contextSupport +
        signal.conceptSalience * this.config.weights.conceptSalience;

      // Weight by overall signal completeness
      const completeness =
        (signal.patternMatchQuality +
          signal.semanticCoherence +
          signal.contextSupport +
          signal.conceptSalience) /
        4;

      totalScore += signalScore * completeness;
      totalWeight += completeness;
    }

    return totalWeight > 0 ? totalScore / totalWeight : 0;
  }

  /**
   * Calculate content richness score (complement to signals)
   *
   * Similar to v24b's heuristic but bounded and normalized.
   */
  private calculateRichnessScore(episode: EpisodeContent): number {
    const decisionScore = Math.min(1, episode.decisions.length * 0.2); // 0.2 per decision
    const insightScore = Math.min(1, episode.insights.length * 0.25); // 0.25 per insight
    const constraintScore = Math.min(1, episode.constraints.length * 0.15); // 0.15 per constraint

    return decisionScore * 0.35 + insightScore * 0.4 + constraintScore * 0.25;
  }

  /**
   * Calibrate output to expected range [minOutput, maxOutput]
   */
  private calibrateOutput(rawScore: number): number {
    const range = this.config.maxOutput - this.config.minOutput;
    return this.config.minOutput + rawScore * range;
  }

  /**
   * Calculate per-dimension breakdown
   * Shows which confidence dimensions contributed most
   */
  private calculateSignalBreakdown(
    signals: ConfidenceSignals[]
  ): CalibratedInfluence["signalBreakdown"] {
    if (signals.length === 0) {
      return {
        patternWeight: 0,
        semanticWeight: 0,
        contextWeight: 0,
        salienceWeight: 0,
      };
    }

    const avg = (fn: (s: ConfidenceSignals) => number) =>
      signals.reduce((sum, s) => sum + fn(s), 0) / signals.length;

    const patternAvg = avg((s) => s.patternMatchQuality);
    const semanticAvg = avg((s) => s.semanticCoherence);
    const contextAvg = avg((s) => s.contextSupport);
    const salienceAvg = avg((s) => s.conceptSalience);

    const total = patternAvg + semanticAvg + contextAvg + salienceAvg;

    if (total === 0) {
      return {
        patternWeight: 0.25,
        semanticWeight: 0.25,
        contextWeight: 0.25,
        salienceWeight: 0.25,
      };
    }

    return {
      patternWeight: patternAvg / total,
      semanticWeight: semanticAvg / total,
      contextWeight: contextAvg / total,
      salienceWeight: salienceAvg / total,
    };
  }

  /**
   * Calculate overall confidence in the calibration
   * Based on number of signals and their consistency
   */
  private calculateOverallConfidence(signals: ConfidenceSignals[]): number {
    if (signals.length === 0) return 0.3; // Low confidence without signals

    if (signals.length === 1) return 0.5; // Moderate with single signal

    // Higher confidence with multiple consistent signals
    const avgScore =
      signals.reduce((sum, s) => {
        return (
          sum +
          (s.patternMatchQuality +
            s.semanticCoherence +
            s.contextSupport +
            s.conceptSalience) /
            4
        );
      }, 0) / signals.length;

    // Boost for multiple signals
    const countBoost = Math.min(0.2, signals.length * 0.03);

    return Math.min(0.95, avgScore + countBoost);
  }

  /**
   * Fallback heuristic when no confidence signals available
   * Matches v24b's original heuristic for backward compatibility
   */
  private heuristicFallback(episode: EpisodeContent): CalibratedInfluence {
    const richnessScore = this.calculateRichnessScore(episode);
    const calibrated = this.calibrateOutput(richnessScore);

    return {
      expectedInfluence: calibrated,
      confidence: 0.4, // Lower confidence for heuristic
      signalBreakdown: {
        patternWeight: 0.25,
        semanticWeight: 0.25,
        contextWeight: 0.25,
        salienceWeight: 0.25,
      },
    };
  }

  /**
   * Update calibration weights based on observed outcomes
   *
   * For future learning: adjust weights based on correlation
   * between signal dimensions and actual reasoning delta.
   *
   * @param correlations - Observed correlations [pattern, semantic, context, salience]
   */
  updateCalibration(
    correlations: [number, number, number, number]
  ): void {
    const total = correlations.reduce((a, b) => a + b, 0);

    if (total === 0) return;

    // Normalize to sum to 1
    this.config.weights.patternMatchQuality = correlations[0]! / total;
    this.config.weights.semanticCoherence = correlations[1]! / total;
    this.config.weights.contextSupport = correlations[2]! / total;
    this.config.weights.conceptSalience = correlations[3]! / total;
  }
}

export default SignalAggregator;
