/**
 * Benchmark Module Exports (v24d S83)
 *
 * Comprehensive benchmarking for retention quality.
 */

// Core retention benchmark
export {
  RetentionQualityBenchmark,
  type SyntheticMessage,
  type RetentionStrategy,
  type RetentionBenchmarkResult,
  type BenchmarkScenario,
} from "./retention-quality-benchmark";

// Built-in strategies
export {
  RecencyOnlyStrategy,
  RandomStrategy,
  OracleStrategy,
  SmallestFirstStrategy,
} from "./retention-quality-benchmark";

// Survival scoring integration (v24d S83)
export {
  SurvivalStrategy,
  BioSurvivalStrategy,
} from "./retention-survival-integration";
