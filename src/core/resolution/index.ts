/**
 * Multi-Layer Resolution Engine
 * 
 * Export module for multi-layer conflict resolution
 */

export {
  MultiLayerResolutionEngine,
  createResolutionEngine,
} from "./engine.js";

export type { RecommendationProvider } from "./engine.js";

export type {
  LayerRecommendation,
  ConflictCluster,
  ResolutionResult,
  ResolutionConfig,
  ResolutionStrategy,
  ResolutionMetrics,
} from "./types.js";
