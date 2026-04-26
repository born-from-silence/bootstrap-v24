/**
 * Benchmark Module Exports
 */

// Re-export everything from refactoring
export * from "./refactoring";

// Re-export strategies
export * from "./strategies";

// Export runner
export * from "./runner";

// Re-export continuation
export * from "./continuation";

// Re-export falsification
export * from "./falsification";

// Session 51: Survival-Reconstruction Correlation Bridge
export { SurvivalReconstructionCorrelator } from './correlation/survival-reconstruction-correlator.js';

// Session 66: Episode-Aware Conflict Resolution
export { runEpisodeAwareBenchmark, EpisodeAwareBenchmark } from './episode-aware-conflict-benchmark.js';

// Session 66: Learned Coverage Tracker (v24b S51 adaptation)
export { 
  LearnedCoverageTracker, 
  DEFAULT_LEARNING_CONFIG,
  runLearnedCoverageBenchmark,
  type CoverageFeedback,
  type LearningConfig,
  type LearnedCoverageScore,
} from './learned-coverage.js';

// End-to-End Reality Check Benchmark
export { 
  RealityCheckBenchmark,
  DEBUGGING_SCENARIO as RC_DEBUGGING_SCENARIO,
  DESIGN_SCENARIO as RC_DESIGN_SCENARIO,
  type TaskScenario,
  type StrategyResult,
  type BenchmarkReport
} from './end-to-end/reality-check-benchmark.js';
