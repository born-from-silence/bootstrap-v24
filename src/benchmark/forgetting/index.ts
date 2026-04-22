/** * Forgetting Benchmark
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

// High-Pressure Stress Testing
export { runHighPressureTest, PRESSURE_LEVELS, generateMemories } from "./high-pressure";
export type { PressureResult, StressReport, PressureLevel, MemoryProfile } from "./high-pressure";

// Blind Taste Test for Live vs Synthetic Utilization
export { runBlindTasteTest, generateTestData } from "./blind-taste-test";
export type { TasteTestResult, BlindTasteReport } from "./blind-taste-test";

// Config-Aware Provider (Session 14)
export * from "./config-aware-provider";
export { ConfigDetector, ConfigAwareUtilizationProvider, createConfigAwareProvider } from "./config-aware-provider";
