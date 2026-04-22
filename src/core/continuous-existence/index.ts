/**
 * Continuous Existence Module
 * 
 * Multi-dimensional scoring for what survives in-session pruning.
 * Built on cognitive science + pattern-based density + surprise scoring.
 * 
 * BREAKTHROUGH (Session 25): Pattern-based density + low recency (0.05) 
 * achieves crossover where entropy-based fails. OLD high-value content
 * (JWT insight) beats NEW generic content (weather) by 1.83x.
 */

// Original V1 scorer (entropy-based - DISCOURAGED)
export { SurvivalScorer, createSurvivalScorer, DEFAULT_SURVIVAL_CONFIG } from "./survival-score";
export type { Message, SurvivalScore, SurvivalConfig } from "./survival-score";

// NEW V2 scorer (pattern-based + surprise - RECOMMENDED)
export { 
  SurvivalScorerV2, 
  DEFAULT_SURVIVAL_CONFIG_V2,
  CROSSOVER_SURVIVAL_CONFIG  // CROSSOVER: recency=0.05, achieves OLD > NEW
} from "./survival-score-v2";
export type { 
  Message as MessageV2, 
  SurvivalScoreV2, 
  SurvivalConfigV2 
} from "./survival-score-v2";

// Surprise detector for vocabulary novelty
export { SurpriseDetector } from "./surprise-detector";
export type { 
  ConceptModel, 
  SurpriseScore 
} from "./surprise-detector";
