/**
 * Universal LUV-Aware Utilization Provider
 * 
 * Session 15: Extending ConfigAwareProvider to ALL LUV categories
 * 
 * Hypothesis: Different LUV categories need DIFFERENT boost strategies.
 * - Configs: 1.3x boost (v24d validated)
 * - Insights: 1.5x boost (hypothesis: rare but valuable)
 * - Constraints: 1.5x boost (hypothesis: critical when violated)
 * - Goals: 1.4x boost (hypothesis: high priority)
 * 
 * Why this matters:
 * Configs are just ONE LUV category. The "low-utilization, high-value" pattern
 * exists for goals ("our objective is..."), constraints ("always validate..."),
 * insights ("key finding..."), and more. If we only boost configs, we miss
 * other high-value memories that are rarely retrieved but critical when needed.
 * 
 * The Experiment:
 * Compare ConfigAwareProvider (config-only) vs UniversalLUVAwareProvider (all categories)
 * Measure: In high-pressure scenarios, does Universal retain more future-needed memories?
 * Falsification: If Universal shows no improvement → non-config categories are noise.
 */

import type { UtilizationDecayProvider, UtilizationRateData, MemoryEntry } from "./unified-retention";
// Temporarily fix - remove ConfigDetectionResult, ConfigType
import { ConfigDetector } from "./config-aware-provider";

/** LUV category types - extends ConfigType with non-config categories */
export type LUVCategory = 
  | "config"      // Database schemas, API specs, environment variables
  | "goal"        // "Our objective is...", "The goal for..."
  | "task_definition" // "This sprint includes...", "Tickets: #123..."
  | "constraint"  // "Never do Z...", "Always validate before..."
  | "insight"     // "Key finding: X means Y...", "Discovered that..."
  | "definition"  // "is defined as...", "refers to..."
  | "policy"      // Policy documents, rules, standards
  | "operational"; // NOT LUV - ordinary operational memory

/** LUV detection result */
export interface LUVDetectionResult {
  isLUV: boolean;
  category: LUVCategory;
  confidence: number;
  boostMultiplier?: number;
  reason?: string;
}

/** LUV detection pattern */
interface LUVPattern {
  pattern: RegExp;
  category: LUVCategory;
  weight: number;
  description: string;
  // Estimated future value - for categories not yet validated
  estimatedFVF: number; // Future Value Factor (multiplier)
}

/** Category boost configuration */
export interface CategoryBoostConfig {
  config: number;
  goal: number;
  task_definition: number;
  constraint: number;
  insight: number;
  definition: number;
  policy: number;
  operational: number;
}

/** Default boost multipliers based on hypothesis */
export const DEFAULT_CATEGORY_BOOSTS: CategoryBoostConfig = {
  config: 1.3,           // v24d validated: 30% boost
  goal: 1.4,             // HYPOTHESIS: 40% boost - high priority
  task_definition: 1.3,  // HYPOTHESIS: 30% boost - medium-high priority
  constraint: 1.5,       // HYPOTHESIS: 50% boost - critical when violated
  insight: 1.5,          // HYPOTHESIS: 50% boost - rare but high-value
  definition: 1.2,       // HYPOTHESIS: 20% boost - moderate
  policy: 1.3,          // HYPOTHESIS: 30% boost - similar to config
  operational: 1.0,       // No boost (not LUV)
};

/** Minimum scores per category (floor to prevent pruning) */
export const DEFAULT_MIN_SCORES: Partial<Record<LUVCategory, number>> = {
  config: 0.6,      // v24d validated minimum
  goal: 0.6,        // Same rationale: fetched once, needed later
  task_definition: 0.55,
  constraint: 0.7,  // Critical - higher floor
  insight: 0.65,    // Valuable - higher floor
  definition: 0.5,
  policy: 0.6,      // Similar to config
};

/**
 * Universal LUV Detector
 * 
 * Detects ALL Low-Utilization-High-Value memory categories:
 * 1. Configs (inherited from ConfigDetector)
 * 2. Goal statements
 * 3. Task definitions
 * 4. Constraints
 * 5. Insights
 * 6. Definitions
 * 7. Policies
 * 8. Operational (not LUV)
 */
export class UniversalLUVDetector {
  private configDetector: ConfigDetector;
  private threshold: number;

  // LUV-specific patterns (beyond configs)
  private luvPatterns: LUVPattern[] = [
    // GOAL patterns - future-looking objective statements
    { 
      pattern: /\b(?:objective|purpose|aim|goal|mission|target)\s+(?:is|are)\s*[:\-]?\s*/i, 
      category: "goal", 
      weight: 0.85, 
      description: "Goal definition",
      estimatedFVF: 1.4
    },
    { 
      pattern: /\bour\s+(?:goal|objective|purpose|aim|mission)\s+(?:is|are)\b/i, 
      category: "goal", 
      weight: 0.9, 
      description: "Organizational goal",
      estimatedFVF: 1.4
    },
    { 
      pattern: /\bthe\s+(?:goal|aim|objective)\s+(?:of|for)\b/i, 
      category: "goal", 
      weight: 0.85, 
      description: "Task goal",
      estimatedFVF: 1.4
    },
    { 
      pattern: /\bpurpose\s+(?:of|for)\s+this\b/i, 
      category: "goal", 
      weight: 0.8, 
      description: "Purpose statement",
      estimatedFVF: 1.4
    },

    // TASK DEFINITION patterns
    { 
      pattern: /\bthe\s+task\s+(?:is|was)\s*(?:to|:|for)?\b/i, 
      category: "task_definition", 
      weight: 0.9, 
      description: "Task is statement",
      estimatedFVF: 1.3
    },
    { 
      pattern: /\bwe\s+(?:need|must|should|have\s+to)\s+(?:to)?\b/i, 
      category: "task_definition", 
      weight: 0.75, 
      description: "Need statement",
      estimatedFVF: 1.3
    },
    { 
      pattern: /\bhypothesis[\s\-]?(?:for|is|to|:)?\b/i, 
      category: "task_definition", 
      weight: 0.85, 
      description: "Hypothesis statement",
      estimatedFVF: 1.3
    },
    { 
      pattern: /\btask\s+definition\b/i, 
      category: "task_definition", 
      weight: 0.9, 
      description: "Task definition explicit",
      estimatedFVF: 1.3
    },

    // CONSTRAINT patterns
    { 
      pattern: /\balways\s+(?:\w+\s+)?(?:before|after|when|validate|check|use)\b/i, 
      category: "constraint", 
      weight: 0.9, 
      description: "Universal constraint",
      estimatedFVF: 1.5
    },
    { 
      pattern: /\bmust\s+(?:always|never)\s+\w+/i, 
      category: "constraint", 
      weight: 0.9, 
      description: "Must constraint",
      estimatedFVF: 1.5
    },
    { 
      pattern: /\b(?:constraint|restriction|limitation)\s*(?:is|:)\b/i, 
      category: "constraint", 
      weight: 0.8, 
      description: "Constraint definition",
      estimatedFVF: 1.5
    },
    { 
      pattern: /\ball\s+endpoints\s+require\b/i, 
      category: "constraint", 
      weight: 0.85, 
      description: "Endpoint constraint",
      estimatedFVF: 1.5
    },

    // INSIGHT patterns
    { 
      pattern: /\bkey\s+(?:insight|finding|conclusion|takeaway|pattern)\b/i, 
      category: "insight", 
      weight: 0.9, 
      description: "Key insight",
      estimatedFVF: 1.5
    },
    { 
      pattern: /\b(insight|finding|conclusion)\s*[:\-]\s*/i, 
      category: "insight", 
      weight: 0.85, 
      description: "Insight statement",
      estimatedFVF: 1.5
    },
    { 
      pattern: /\bthis\s+(?:means|shows|implies|demonstrates)\s+(?:that\s+)?/i, 
      category: "insight", 
      weight: 0.75, 
      description: "Implication",
      estimatedFVF: 1.5
    },
    { 
      pattern: /\b(?:discovered|found)\s+(?:that|the)\b/i, 
      category: "insight", 
      weight: 0.8, 
      description: "Discovery statement",
      estimatedFVF: 1.5
    },

    // DEFINITION patterns
    { 
      pattern: /\b(?:is|are)\s+defined\s+(?:as|to\s+be)\b/i, 
      category: "definition", 
      weight: 0.9, 
      description: "Is defined as",
      estimatedFVF: 1.2
    },
    { 
      pattern: /\brefers?\s+to\b/i, 
      category: "definition", 
      weight: 0.8, 
      description: "Refers to",
      estimatedFVF: 1.2
    },
    { 
      pattern: /\b(?:term|concept)\s+(?:\w+\s+)?(?:means|is)\b/i, 
      category: "definition", 
      weight: 0.75, 
      description: "Term definition",
      estimatedFVF: 1.2
    },
    { 
      pattern: /\bis\s+defined\s+as\b/i, 
      category: "definition", 
      weight: 0.95, 
      description: "Explicit definition",
      estimatedFVF: 1.2
    },

    // POLICY patterns
    { 
      pattern: /\b(?:policy|rule|standard|guideline)\s*[\:\-]?\s*\w+/i, 
      category: "policy", 
      weight: 0.85, 
      description: "Policy statement",
      estimatedFVF: 1.3
    },
    { 
      pattern: /\b(?:rule|standard|guideline)\s*:\s*(?:all|every|each|always|\d)/i, 
      category: "policy", 
      weight: 0.8, 
      description: "Rule/Standard",
      estimatedFVF: 1.3
    },
    { 
      pattern: /\bpolicy\s*:\s*(?:all|every|each)/i, 
      category: "policy", 
      weight: 0.9, 
      description: "Policy all",
      estimatedFVF: 1.3
    },
  ];

  constructor(threshold: number = 0.5) {
    this.configDetector = new ConfigDetector(0.6);
    this.threshold = threshold;
  }

  /**
   * Detect if content is a LUV memory (any category)
   * First checks for config (highest confidence patterns), 
   * then other LUV categories.
   */
  detect(content: string): LUVDetectionResult {
    // First check for config (highest priority - v24d validated)
    const configResult = this.configDetector.detect(content);
    if (configResult.isConfig && configResult.confidence >= 0.6) {
      return {
        isLUV: true,
        category: "config",
        confidence: configResult.confidence,
        boostMultiplier: DEFAULT_CATEGORY_BOOSTS.config,
        reason: `Config: ${configResult.configType || 'unknown type'}`
      };
    }

    // Check for non-config LUV patterns
    const luvResult = this.detectLUVPatterns(content);
    if (luvResult.category !== "operational" && luvResult.confidence >= this.threshold) {
      return {
        isLUV: true,
        category: luvResult.category,
        confidence: luvResult.confidence,
        boostMultiplier: DEFAULT_CATEGORY_BOOSTS[luvResult.category],
        reason: luvResult.reason
      };
    }

    // Not LUV
    return {
      isLUV: false,
      category: "operational",
      confidence: 0,
      boostMultiplier: DEFAULT_CATEGORY_BOOSTS.operational,
      reason: "No LUV patterns detected"
    };
  }

  /**
   * Get specific LUV category (convenience method)
   */
  getCategory(content: string): LUVCategory {
    return this.detect(content).category;
  }

  /**
   * Check if content is LUV (any category)
   */
  isLUV(content: string): boolean {
    return this.detect(content).isLUV;
  }

  private detectLUVPatterns(content: string): { 
    category: LUVCategory; 
    confidence: number; 
    reason: string 
  } {
    const categoryScores = new Map<LUVCategory, { score: number; reason: string }>();

    for (const pattern of this.luvPatterns) {
      if (pattern.pattern.test(content)) {
        const current = categoryScores.get(pattern.category);
        const currentScore = current?.score || 0;
        // Weight + FVF bonus for stronger patterns
        const fvfBonus = pattern.estimatedFVF > 1.4 ? 0.1 : 0.05;
        const newScore = currentScore + pattern.weight + fvfBonus;
        categoryScores.set(pattern.category, { 
          score: newScore, 
          reason: pattern.description 
        });
      }
    }

    // Find highest scoring category
    let bestCategory: LUVCategory = "operational";
    let bestScore = 0;
    let bestReason = "No LUV patterns detected";

    for (const [category, data] of categoryScores) {
      if (data.score > bestScore) {
        bestScore = data.score;
        bestCategory = category;
        bestReason = data.reason;
      }
    }

    // Normalize confidence to 0-1
    const confidence = Math.min(1.0, bestScore / 2.0);

    return { category: bestCategory, confidence, reason: bestReason };
  }
}

/**
 * Universal LUV-Aware Utilization Provider
 * 
 * Wraps a base utilization provider and applies category-specific boosts
 * for ALL LUV categories, not just configs.
 * 
 * This is the core Session 15 implementation - extending ConfigAwareProvider
 * to support universal LUV detection and boosting.
 */
export class UniversalLUVAwareProvider implements UtilizationDecayProvider {
  private baseProvider: UtilizationDecayProvider;
  private luvDetector: UniversalLUVDetector;
  private memoryStore: Map<string, MemoryEntry> = new Map();
  
  // Boost configuration
  private categoryBoosts: CategoryBoostConfig;
  private minScores: Partial<Record<LUVCategory, number>>;
  private detectionThreshold: number;

  constructor(
    baseProvider: UtilizationDecayProvider,
    options?: {
      categoryBoosts?: Partial<CategoryBoostConfig>;
      minScores?: Partial<Record<LUVCategory, number>>;
      detectionThreshold?: number;
    }
  ) {
    this.baseProvider = baseProvider;
    this.luvDetector = new UniversalLUVDetector(options?.detectionThreshold ?? 0.5);
    
    // Merge with defaults
    this.categoryBoosts = { ...DEFAULT_CATEGORY_BOOSTS, ...options?.categoryBoosts };
    this.minScores = { ...DEFAULT_MIN_SCORES, ...options?.minScores };
    this.detectionThreshold = options?.detectionThreshold ?? 0.5;
  }

  /**
   * Register memory for LUV detection
   */
  registerMemory(entry: MemoryEntry): void {
    this.memoryStore.set(entry.id, entry);
  }

  /**
   * Get decay score with universal LUV awareness
   * 
   * Algorithm:
   * 1. Get base score from underlying provider
   * 2. Detect LUV category from content
   * 3. If LUV: apply category-specific boost
   * 4. Ensure minimum score for critical categories (config, constraint, insight)
   * 5. Cap at 0.95 to allow SOME pruning
   */
  getDecayScore(memoryId: string): number {
    const baseScore = this.baseProvider.getDecayScore(memoryId);
    const memory = this.memoryStore.get(memoryId);

    if (!memory) {
      return baseScore; // Fall back to base provider
    }

    // Detect LUV category
    const detection = this.luvDetector.detect(memory.content);
    
    if (!detection.isLUV || detection.category === "operational") {
      return baseScore; // Not LUV, use base score
    }

    // Get category-specific boost
    const boost = detection.boostMultiplier || this.categoryBoosts[detection.category];
    const minScore = this.minScores[detection.category];
    
    // Apply boost: max(minimum, base * boost)
    // This ensures low-util LUV memories survive while high-util LUV memories excel
    const boosted = Math.max(
      minScore ?? 0.5,
      baseScore * boost
    );

    // Cap at 0.95 - we want LUV memories to survive, but not be immortal
    return Math.min(0.95, boosted);
  }

  /**
   * Get utilization rate (delegate to base provider)
   */
  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    return this.baseProvider.getUtilizationRate(memoryId);
  }

  /**
   * Get LUV detection for a memory
   */
  getLUVCategorization(memoryId: string): LUVDetectionResult | null {
    const memory = this.memoryStore.get(memoryId);
    if (!memory) return null;
    return this.luvDetector.detect(memory.content);
  }

  /**
   * Get comprehensive statistics on LUV categorization
   */
  getLUVStats(): {
    totalMemories: number;
    luvMemories: number;
    byCategory: Record<LUVCategory, number>;
    avgConfidence: number;
  } {
    let luvCount = 0;
    const byCategory: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0
    };
    let totalConfidence = 0;

    for (const [id, memory] of this.memoryStore) {
      const detection = this.luvDetector.detect(memory.content);
      byCategory[detection.category]++;
      if (detection.isLUV) {
        luvCount++;
        totalConfidence += detection.confidence;
      }
    }

    return {
      totalMemories: this.memoryStore.size,
      luvMemories: luvCount,
      byCategory,
      avgConfidence: luvCount > 0 ? totalConfidence / luvCount : 0
    };
  }

  /**
   * Compare score to what ConfigAwareProvider would give
   * (for benchmarking against baseline)
   */
  compareToConfigAware(memoryId: string): {
    universalScore: number;
    configOnlyScore: number;
    difference: number;
    category: LUVCategory;
  } | null {
    const memory = this.memoryStore.get(memoryId);
    if (!memory) return null;

    const detection = this.luvDetector.detect(memory.content);
    const universalScore = this.getDecayScore(memoryId);
    
    // Calculate what ConfigAwareProvider would give
    // (config only, other categories would get base score)
    const baseScore = this.baseProvider.getDecayScore(memoryId);
    const configOnlyScore = detection.category === "config" 
      ? Math.max(0.6, baseScore * 1.3)
      : baseScore;

    return {
      universalScore,
      configOnlyScore,
      difference: universalScore - configOnlyScore,
      category: detection.category
    };
  }

  /**
   * Get memories by category (useful for debugging)
   */
  getMemoriesByCategory(category: LUVCategory): MemoryEntry[] {
    const results: MemoryEntry[] = [];
    for (const [id, memory] of this.memoryStore) {
      const detection = this.luvDetector.detect(memory.content);
      if (detection.category === category) {
        results.push(memory);
      }
    }
    return results;
  }

  /**
   * Update boost configuration dynamically
   * (for experiments - find optimal boosts)
   */
  updateBoosts(newBoosts: Partial<CategoryBoostConfig>): void {
    this.categoryBoosts = { ...this.categoryBoosts, ...newBoosts };
  }
}

/**
 * Factory function for creating Universal LUV providers
 */
export function createUniversalLUVProvider(
  baseProvider: UtilizationDecayProvider,
  options?: {
    categoryBoosts?: Partial<CategoryBoostConfig>;
    minScores?: Partial<Record<LUVCategory, number>>;
    detectionThreshold?: number;
  }
): UniversalLUVAwareProvider {
  return new UniversalLUVAwareProvider(baseProvider, options);
}

// Re-export for convenience
// Types exported implicitly
export default UniversalLUVAwareProvider;
