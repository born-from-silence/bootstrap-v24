/**
 * Reasoning Continuity Benchmark
 * 
 * Measures whether memory systems actually change agent behavior,
 * not just whether they retrieve the "right" content.
 * 
 * Exports:
 * - NaiveAgent / MemoryAgent: Agent simulators for behavior testing
 * - CapsuleMemoryAgent: Uses real capsule storage + retrieval
 * - runContinuityExperiment: Full benchmark runner
 * - Exploration tasks and metrics types
 */

export * from "./types";
export * from "./tasks";
export { NaiveAgent, MemoryAgent, runContinuityExperiment } from "./simulator";
export {
  insightToCapsule,
  capsuleToInsight,
  capsuleToSessionNode,
  InMemoryCapsuleStore,
  CapsuleMemoryAgent,
  storeInsightsAsCapsules,
  retrieveInsightsFromCapsules,
} from "./capsule-integration";
