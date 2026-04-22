/**
 * Forgetting Benchmark
 * 
 * Tests utilization-aware pruning strategies vs age-based pruning.
 * 
 * Key finding: "Failed relevance" is a better forgetting signal than age.
 * Memories that are retrieved frequently but never applied should be
 * prioritized for pruning.
 * 
 * Contains:
 * - types.ts: Core types (MemoryTrace, PruningStrategy, etc.)
 * - strategies.ts: Four pruning strategies (FIFO, LRU, utilization, hybrid)
 * - scenarios.ts: Three test scenarios (gradual, early-insights, obsolescence)
 * - simulation.ts: Simulation engine
 * - runner.ts: Benchmark runner
 * - capsule-forgetting-integration.ts: Capsule-specific forgetting with utilization
 */

export * from "./types";
export * from "./strategies";
export * from "./scenarios";
export * from "./simulation";
export * from "./runner";
export * from "./capsule-forgetting-integration";
