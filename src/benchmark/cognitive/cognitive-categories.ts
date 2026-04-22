/**
 * 4-Category Cognitive Memory Types
 * 
 * Session 17: Testing if 4 main cognitive categories achieve similar 
 * retrieval rates to 8 LUV categories.
 * 
 * Hypothesis: "4 cognitive categories achieve similar retrieval rates to 8 LUV"
 * Falsification: If 4-category >10% worse than 8-category, reject.
 * 
 * Based on cognitive memory research:
 * - Declarative (semantic): Facts, definitions, configuration
 * - Episodic: Experiences, insights, learning
 * - Procedural: Skills, methods, goals, tasks
 * - Operational: Context, constraints, execution
 */

export type CognitiveCategory = "declarative" | "episodic" | "procedural" | "operational";

/** Maps from 8 LUV categories to 4 cognitive categories */
export const LUV_TO_COGNITIVE: Record<string, CognitiveCategory> = {
  "config": "declarative",       // Facts/settings
  "definition": "declarative",   // Semantic definitions
  "insight": "episodic",         // Learning experiences
  "goal": "procedural",          // Intent/skills
  "task_definition": "procedural", // How to act
  "constraint": "operational",   // Execution rules
  "policy": "operational",       // Operational standards
  "operational": "operational",   // Non-LUV
};

/** Detection result for cognitive categories */
export interface CognitiveDetectionResult {
  isCognitive: boolean;
  category: CognitiveCategory;
  confidence: number;
  boostMultiplier: number;
  reason?: string;
}

/** Pattern for cognitive category detection */
interface CognitivePattern {
  pattern: RegExp;
  category: CognitiveCategory;
  weight: number;
  description: string;
}

/** Default boost multipliers for 4 categories */
export const COGNITIVE_CATEGORY_BOOSTS: Record<CognitiveCategory, number> = {
  declarative: 1.35,  // Facts - high value, stable
  episodic: 1.5,      // Learnings - very high value, rare
  procedural: 1.4,    // Skills/methods - high value
  operational: 1.0,   // Execution - baseline (no LUV boost)
};

/**
 * Cognitive Category Detector
 * 
 * Detects 4 cognitive memory types from content.
 * Simpler than 8 LUV categories but capturing same semantic distinctions.
 */
export class CognitiveCategoryDetector {
  private threshold: number;
  
  // Detect 4 cognitive categories
  private patterns: CognitivePattern[] = [
    // DECLARATIVE: Facts, definitions, configuration
    { pattern: /\b(?:config|setting|parameter|variable)\s*[=:]/i, category: "declarative", weight: 0.9, description: "Config assignment" },
    { pattern: /\b(?:database|api|url|endpoint|port)\s*[=:]/i, category: "declarative", weight: 0.9, description: "Infra config" },
    { pattern: /\b(?:API_KEY|DATABASE_URL|PORT|BASE_URL)\s*=/i, category: "declarative", weight: 0.95, description: "Env variable" },
    { pattern: /\bis\s+defined\s+as\b/i, category: "declarative", weight: 0.9, description: "Definition statement" },
    { pattern: /\brefers?\s+to\b/i, category: "declarative", weight: 0.8, description: "Reference definition" },
    
    // EPISODIC: Experiences, insights, learning
    { pattern: /\bkey\s+(?:insight|finding|conclusion|takeaway)\b/i, category: "episodic", weight: 0.9, description: "Key insight" },
    { pattern: /\b(insight|finding|conclusion)\s*[:-]\s*/i, category: "episodic", weight: 0.85, description: "Insight statement" },
    { pattern: /\bthis\s+(?:means|shows|implies|demonstrates)\s+(?:that\s+)?/i, category: "episodic", weight: 0.75, description: "Implication" },
    { pattern: /\b(?:discovered|found|learned)\s+(?:that|the)\b/i, category: "episodic", weight: 0.8, description: "Discovery" },
    
    // PROCEDURAL: Skills, methods, goals, tasks (intent)
    { pattern: /\b(?:objective|purpose|aim|goal|mission|target)\s+(?:is|are)\s*[:-]?\s*/i, category: "procedural", weight: 0.85, description: "Goal definition" },
    { pattern: /\bour\s+(?:goal|objective|purpose|aim|mission)\s+(?:is|are)\b/i, category: "procedural", weight: 0.9, description: "Organizational goal" },
    { pattern: /\bthe\s+task\s+(?:is|was)\s*(?:to|:|for)?\b/i, category: "procedural", weight: 0.9, description: "Task statement" },
    { pattern: /\b(?:we\s+need|we\s+must|we\s+should)\s+to\b/i, category: "procedural", weight: 0.75, description: "Need statement" },
    { pattern: /\b(?:how\s+to|method|approach|strategy)\s*[:-]?/i, category: "procedural", weight: 0.8, description: "Method statement" },
    
    // OPERATIONAL: Constraints, policies, execution (rules)
    { pattern: /\bmust\s+(?:always|never)\s+\w+/i, category: "operational", weight: 0.9, description: "Must constraint" },
    { pattern: /\balways\s+(?:\w+\s+)?(?:before|after|when|validate|check|use)\b/i, category: "operational", weight: 0.9, description: "Universal constraint" },
    { pattern: /\b(?:constraint|restriction|limitation)\s*(?:is|:)\b/i, category: "operational", weight: 0.8, description: "Constraint def" },
    { pattern: /\b(?:policy|rule|standard|guideline)\s*[:\-]?\s*\w+/i, category: "operational", weight: 0.85, description: "Policy" },
  ];
  
  constructor(threshold: number = 0.5) {
    this.threshold = threshold;
  }
  
  /**
   * Detect cognitive category from content
   * Scores are normalized (sum all matched weights / 3.0 max)
   */
  detect(content: string): CognitiveDetectionResult {
    const results: { category: CognitiveCategory; score: number; reasons: string[] }[] = [];
    
    // Score each category
    const categories: CognitiveCategory[] = ["declarative", "episodic", "procedural", "operational"];
    for (const cat of categories) {
      const catPatterns = this.patterns.filter(p => p.category === cat);
      let score = 0;
      const reasons: string[] = [];
      
      for (const pat of catPatterns) {
        if (pat.pattern.test(content)) {
          score += pat.weight;
          reasons.push(pat.description);
        }
      }
      
      if (score > 0) {
        results.push({ category: cat, score, reasons });
      }
    }
    
    // Normalize: max score is ~3.0, so divide by 3
    const normalizedResults = results.map(r => ({
      category: r.category,
      score: Math.min(r.score / 3.0, 1.0), // Cap at 1.0
      reasons: r.reasons,
    }));
    
    // Sort by score descending
    normalizedResults.sort((a, b) => b.score - a.score);
    
    // Return top match if above threshold
    if (normalizedResults.length > 0 && normalizedResults[0]!.score >= this.threshold) {
      const winner = normalizedResults[0]!;
      return {
        isCognitive: winner.category !== "operational", // operational = not LUV
        category: winner.category,
        confidence: winner.score,
        boostMultiplier: COGNITIVE_CATEGORY_BOOSTS[winner.category],
        reason: winner.reasons.join("; "),
      };
    }
    
    // Default to operational (not LUV)
    return {
      isCognitive: false,
      category: "operational",
      confidence: 0,
      boostMultiplier: COGNITIVE_CATEGORY_BOOSTS.operational,
    };
  }
  
  /**
   * Map from 8 LUV category to 4 cognitive category
   * Utility for comparing 8 vs 4 category systems
   */
  mapLUVToCognitive(luvCategory: string): CognitiveCategory {
    return LUV_TO_COGNITIVE[luvCategory] || "operational";
  }
}

/**
 * Cognitive Category Strategy
 * 
 * Retention strategy using 4 cognitive categories
 */
export class CognitiveCategoryStrategy {
  private detector: CognitiveCategoryDetector;
  private boosts: Record<CognitiveCategory, number>;
  
  constructor(boostConfig?: Partial<Record<CognitiveCategory, number>>) {
    this.detector = new CognitiveCategoryDetector(0.5);
    this.boosts = { ...COGNITIVE_CATEGORY_BOOSTS, ...boostConfig };
  }
  
  scoreContent(content: string): { category: CognitiveCategory; rawScore: number; boostedScore: number } {
    const detection = this.detector.detect(content);
    const rawScore = detection.confidence;
    const boost = this.boosts[detection.category];
    const boostedScore = rawScore * boost;
    
    return {
      category: detection.category,
      rawScore,
      boostedScore,
    };
  }
  
  getBoost(category: CognitiveCategory): number {
    return this.boosts[category];
  }
  
  getBoosts(): Record<CognitiveCategory, number> {
    return { ...this.boosts };
  }
}

export { COGNITIVE_CATEGORY_BOOSTS as DEFAULT_COGNITIVE_BOOSTS };
