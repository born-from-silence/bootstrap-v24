/**
 * Forgetting Benchmark
 *
 * Tests utilization-aware pruning strategies vs age-based pruning.
 *
 * Key finding: "Failed relevance" is a better forgetting signal than age.
 * Memories that are retrieved frequently but never applied should be
 * prioritized for pruning.
 */

export * from "./types";
export * from "./strategies";
export * from "./scenarios";
export * from "./simulation";
export * from "./runner";
export * from "./capsule-forgetting-integration";
export * from "./unified-retention";
export * from "./integration-adapter";
export * from "./live-integration";
