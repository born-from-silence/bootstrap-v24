/**
 * Phase-Adaptive Memory Benchmarks
 * 
 * Tests: Does phase-aware weight adjustment improve retention?
 */

export {
  PhaseAdaptiveStrategy,
  StaticUniversalStrategy,
  getPhaseFromPosition,
  PHASED_BOOSTS,
  STATIC_BOOSTS,
} from "./phase-adaptive";

export {
  PhaseAdaptiveBenchmark,
} from "./adaptive-benchmark";

export type {
  SessionPhase,
  AdaptiveMetrics,
  RetrievalResult,
  SessionMemory,
} from "./phase-adaptive";
