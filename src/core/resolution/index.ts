/**
 * Multi-Layer Resolution Engine
 *
 * Export module for multi-layer conflict resolution
 */

// Core engine components
export {
  MultiLayerResolutionEngine,
  createResolutionEngine,
} from "./engine.js";

export type {
  RecommendationProvider,
} from "./engine.js";

export type {
  LayerRecommendation,
  ConflictCluster,
  ResolutionResult,
  ResolutionConfig,
  ResolutionStrategy,
  ResolutionMetrics,
} from "./types.js";

// Adapter utilities for integration
export {
  createGenericProvider,
  createStaticProvider,
  createStrategySimulationProvider,
  createSimulatedSessions,
} from "./adapters.js";

export type {
  GenericProviderConfig,
  StaticProviderConfig,
  StrategySimulationConfig,
} from "./adapters.js";
