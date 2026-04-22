/**
 * Category Simplification Benchmark
 *
 * Tests whether fewer categories achieve same retention effectiveness.
 *
 * Variants:
 * - 8-LUV: Universal LUV Provider (v24d)
 * - 4-Cognitive: Cognitive-based categories (v24d) - declarative, episodic, procedural, operational
 * - 3-Normative: Config + Normative + Meta + Operational (v24b) - simplified
 * - 1-Config: Config-only baseline (v24a)
 */

// 3-Category Implementation
export { 
  SimplifiedLUVDetector, 
  SimplifiedLUVProvider, 
  createSimplifiedLUVProvider,
  SIMPLE_BOOSTS 
} from './simplified-luv-provider';

export type { 
  SimpleLUVCategory, 
  SimpleLUVDetection 
} from './simplified-luv-provider';

// Benchmark utilities
export { 
  CategoryCountComparison,
  Simplified3Strategy,
  type SessionMemory,
  type RetrievalResult,
  type ComparisonMetrics
} from './category-comparison-benchmark';
