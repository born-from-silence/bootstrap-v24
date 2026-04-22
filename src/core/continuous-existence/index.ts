/**
 * Continuous Existence Module
 * 
 * Multi-dimensional scoring for what survives in-session pruning.
 * Based on research: cognitive science + surprise theory + information theory + archival science
 */

export {
  SurvivalScorer,
  createSurvivalScorer,
  DEFAULT_SURVIVAL_CONFIG,
} from "./survival-score";

export type {
  Message,
  SurvivalScore,
  SurvivalConfig,
} from "./survival-score";
