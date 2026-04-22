/**
 * Universal LUV Falsification Benchmark
 * 
 * Session 14: Tests whether Universal LUV (8 categories) beats Config-only (1 category)
 * 
 * The Hard Question: Are we over-engineering with 8 categories when 1 would suffice?
 * 
 * Hypothesis: Universal LUV improves cold-start retrieval over Config-only.
 * Falsification: Universal LUV shows no improvement → abandon non-config categories.
 */

export * from "./complex-coldstart";
