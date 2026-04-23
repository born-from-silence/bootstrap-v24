/**
 * Continuous Existence Module
 * 
 * Multi-dimensional scoring for what survives in-session pruning.
 * Built on cognitive science + pattern-based density + surprise scoring.
 * 
 * BREAKTHROUGH (Session 25): Pattern-based density + low recency (0.05)
 * achieves crossover where entropy-based fails. OLD high-value content
 * (JWT insight) beats NEW generic content (weather) by 1.83x.
 * 
 * BREAKTHROUGH (Session 31): Forward-utility prediction via dependency
 * extraction. Pattern-based relation detection (need/enables/decides)
 * boosts survival of critical-but-old content by ~40%.
 */

// Original V1 scorer (entropy-based - DISCOURAGED)
export { SurvivalScorer, createSurvivalScorer, DEFAULT_SURVIVAL_CONFIG } from "./survival-score";
export type { Message, SurvivalScore, SurvivalConfig } from "./survival-score";

// NEW V2 scorer (pattern-based + surprise - RECOMMENDED)
export { SurvivalScorerV2, DEFAULT_SURVIVAL_CONFIG_V2, CROSSOVER_SURVIVAL_CONFIG } from "./survival-score-v2";
export type { Message as MessageV2, SurvivalScoreV2, SurvivalConfigV2 } from "./survival-score-v2";

// Surprise detector for vocabulary novelty
export { SurpriseDetector } from "./surprise-detector";
export type { ConceptModel, SurpriseScore } from "./surprise-detector";

// Session 31: Dependency extraction for forward-utility prediction
export {
  DependencyExtractor,
  defaultExtractor
} from "./dependency-extractor";
export type {
  ExtractedDependency,
  PatternRule
} from "./dependency-extractor";

// Session 40: Signal Aggregator - bridges ConfidenceSignals to expectedInfluence
export { SignalAggregator, DEFAULT_AGGREGATION_CONFIG } from "./signal-aggregator";
export type { 
  ConfidenceSignals as AggregatorSignals,
  CalibratedInfluence, 
  AggregationConfig,
  CalibratedInfluence as SignalAggregatorOutput 
} from "./signal-aggregator";
