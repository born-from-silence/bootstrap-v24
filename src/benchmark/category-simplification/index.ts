/**
 * Category Simplification Benchmark
 * 
 * Tests whether fewer categories achieve same retention effectiveness.
 * 
 * Variants:
 * - 8-LUV: Universal LUV Provider (v24d)
 * - 4-Cognitive: Cognitive-based categories (v24d proposal)  
 * - 3-Normative: Config + Normative + Meta + Operational (v24b)
 * - 1-Config: Config-only baseline (v24a)
 */

export { SimplifiedLUVDetector, SimplifiedLUVProvider, createSimplifiedLUVProvider, SIMPLE_BOOSTS } from './simplified-luv-provider';
export type { SimpleLUVCategory, SimpleLUVDetection } from './simplified-luv-provider';
