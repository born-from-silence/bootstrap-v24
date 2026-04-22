/**
 * Low-Utilization, High-Value (LUV) Pattern Detection
 * 
 * Session 12 Extension: Beyond configs to general LUV patterns
 * 
 * Hypothesis: Memories with "low initial utilization, high future value" 
 * share structural patterns that can be detected from content alone.
 */

import { ConfigDetector } from "./config-detection";
import type { ConfigDetection, ConfigPattern, ConfigType } from "./config-detection";

/** LUV detection result extends config detection */
export interface LUVDetection extends ConfigDetection {
  /** Specific LUV category */
  luvCategory: LUVCategory;
  /** Strength of LUV signal 0-1 */
  luvScore: number;
  /** Why this is LUV (for debugging) */
  luvReason: string;
}

/** LUV categories - config is one subtype */
export type LUVCategory = 
  | "config" 
  | "goal" 
  | "task_definition"
  | "constraint"
  | "insight"
  | "definition"
  | "policy"
  | "operational";

/** LUV pattern extends config pattern */
interface LUVPattern extends ConfigPattern {
  category: LUVCategory;
  /** Signal strength for LUV scoring */
  luvSignal: "high" | "medium" | "low";
}

/**
 * LUV Pattern Detector
 * 
 * Detects memories likely to have high future value despite low initial utilization.
 */
export class LUVDetector {
  private configDetector: ConfigDetector;
  private threshold: number;

  // LUV-specific patterns (beyond configs)
  private luvPatterns: LUVPattern[] = [
    // GOAL patterns - future-looking objective statements
    {
      pattern: /\b(objective|purpose|aim|goal|mission|target)\s+(?:is|are)\s*[:-]?\s*/i,
      type: "rule",
      weight: 0.85,
      category: "goal",
      luvSignal: "high",
      description: "Goal definition"
    },
    {
      pattern: /\bour\s+(?:goal|objective|purpose|aim|mission)\s+(?:is|are)\b/i,
      type: "rule",
      weight: 0.9,
      category: "goal",
      luvSignal: "high",
      description: "Organizational goal"
    },
    {
      pattern: /\bthe\s+(?:goal|aim|objective)\s+(?:of|for)?\s*[a-z]/i,
      type: "rule",
      weight: 0.85,
      category: "goal",
      luvSignal: "high",
      description: "Task goal"
    },
    
    // TASK DEFINITION patterns
    {
      pattern: /\bthe\s+task\s+(?:is|was)\s*(?:to|:|for)?\b/i,
      type: "rule",
      weight: 0.9,
      category: "task_definition",
      luvSignal: "high",
      description: "Task is statement"
    },
    {
      pattern: /\bwe\s+(?:need|must|should|have\s+to)\s+(?:to\s+)?[a-z]/i,
      type: "rule",
      weight: 0.75,
      category: "task_definition",
      luvSignal: "medium",
      description: "Need statement"
    },
    {
      pattern: /\bhypothesis[\s\-]?(?:for|is|to|:)?\b/i,
      type: "rule",
      weight: 0.85,
      category: "task_definition",
      luvSignal: "high",
      description: "Hypothesis statement"
    },
    
    // CONSTRAINT patterns
    {
      pattern: /\balways\s+(?:\w+\s+)?(?:before|after|when|validate|check|use)\b/i,
      type: "rule",
      weight: 0.9,
      category: "constraint",
      luvSignal: "high",
      description: "Universal constraint"
    },
    {
      pattern: /\bmust\s+(?:always|never)\s+\w+/i,
      type: "rule",
      weight: 0.9,
      category: "constraint",
      luvSignal: "high",
      description: "Must constraint"
    },
    {
      pattern: /\b(constraint|restriction|limitation)\s*(?:is|:)\b/i,
      type: "rule",
      weight: 0.8,
      category: "constraint",
      luvSignal: "medium",
      description: "Constraint definition"
    },
    
    // INSIGHT patterns
    {
      pattern: /\bkey\s+(?:insight|finding|conclusion|takeaway|pattern)\b/i,
      type: "rule",
      weight: 0.9,
      category: "insight",
      luvSignal: "high",
      description: "Key insight"
    },
    {
      pattern: /\b(insight|finding|conclusion)\s*[:\-]\s*/i,
      type: "rule",
      weight: 0.85,
      category: "insight",
      luvSignal: "high",
      description: "Insight statement"
    },
    {
      pattern: /\bthis\s+(?:means|shows|implies|demonstrates)\s+(?:that\s+)?/i,
      type: "rule",
      weight: 0.75,
      category: "insight",
      luvSignal: "medium",
      description: "Implication"
    },
    
    // DEFINITION patterns
    {
      pattern: /\b(?:is|are)\s+defined\s+(?:as|to\s+be)\b/i,
      type: "rule",
      weight: 0.9,
      category: "definition",
      luvSignal: "high",
      description: "Is defined as"
    },
    {
      pattern: /\brefers?\s+(?:to\s+)?[a-z]/i,
      type: "rule",
      weight: 0.8,
      category: "definition",
      luvSignal: "medium",
      description: "Means/Refers"
    },
    
    // POLICY patterns - made more flexible
    {
      pattern: /\b(?:policy|rule|standard|guideline)\s*[:\-]?\s*[A-Z\s]/i,
      type: "rule",
      weight: 0.85,
      category: "policy",
      luvSignal: "high",
      description: "Policy/Rule statement"
    },
    {
      pattern: /\b(?:rule|standard|guideline)\s*:\s*(?:all|every|each|always|\d)/i,
      type: "rule",
      weight: 0.8,
      category: "policy",
      luvSignal: "medium",
      description: "Rule/Standard"
    },
    
    // FUTURE-LOOKING patterns (cross-category)
    {
      pattern: /\b(for|in)\s+(?:the\s+)?(?:future|later|subsequent|following)\b/i,
      type: "rule",
      weight: 0.7,
      category: "goal",
      luvSignal: "low",
      description: "Future reference"
    },
    {
      pattern: /\b(whenever|each\s+time|every)\s+.+\w/is,
      type: "rule",
      weight: 0.75,
      category: "constraint",
      luvSignal: "medium",
      description: "Universal temporal"
    }
  ];

  constructor(threshold: number = 0.5) {
    this.configDetector = new ConfigDetector(0.6);
    this.threshold = threshold;
  }

  /**
   * Detect LUV patterns in content
   * 
   * First checks if it's a config (highest priority),
   * then checks for other LUV patterns.
   */
  detect(content: string): LUVDetection {
    // First check for config
    const configResult = this.configDetector.detect(content);
    
    if (configResult.isConfig && configResult.confidence >= 0.6) {
      return {
        ...configResult,
        luvCategory: "config",
        luvScore: configResult.confidence,
        luvReason: `Config: ${configResult.configType || 'unknown type'}`
      };
    }

    // Check for non-config LUV patterns
    const luvResult = this.detectLUVPatterns(content);
    
    if (luvResult.category !== "operational" && luvResult.score >= this.threshold) {
      return {
        isConfig: false,
        confidence: luvResult.score,
        matchedPatterns: [],
        luvCategory: luvResult.category,
        luvScore: luvResult.score,
        luvReason: luvResult.reason
      };
    }

    // Not LUV
    return {
      isConfig: false,
      confidence: 0,
      matchedPatterns: [],
      luvCategory: "operational",
      luvScore: 0,
      luvReason: "No LUV patterns detected"
    };
  }

  private detectLUVPatterns(content: string): { 
    category: LUVCategory; 
    score: number; 
    reason: string 
  } {
    const categoryScores = new Map<LUVCategory, { score: number; reason: string }>();

    for (const pattern of this.luvPatterns) {
      let regex: RegExp;
      if (pattern.pattern instanceof RegExp) {
        regex = pattern.pattern;
      } else {
        regex = new RegExp(pattern.pattern as string, 'i');
      }
      
      if (regex.test(content)) {
        const weight = pattern.weight;
        const signalBoost = pattern.luvSignal === "high" ? 0.2 : 
                          pattern.luvSignal === "medium" ? 0.1 : 0;
        
        const current = categoryScores.get(pattern.category);
        const currentScore = current?.score || 0;
        const newScore = currentScore + weight + signalBoost;
        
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

    // Normalize score to 0-1
    const normalizedScore = Math.min(1.0, bestScore / 2.0);

    return {
      category: bestCategory,
      score: normalizedScore,
      reason: bestReason
    };
  }

  /**
   * Check if content is any kind of LUV (including config)
   */
  isLUV(content: string): boolean {
    const detection = this.detect(content);
    return detection.luvCategory !== "operational";
  }

  /**
   * Get LUV category for content
   */
  getCategory(content: string): LUVCategory {
    return this.detect(content).luvCategory;
  }
}

/**
 * LUV-aware retention strategy
 * 
 * Boosts retention scores for ALL LUV memories, not just configs.
 */
export class LUVAwareStrategy {
  private detector: LUVDetector;
  private minLUVScore: number;
  private boostMultiplier: number;

  constructor(options?: {
    threshold?: number;
    minLUVScore?: number;
    boostMultiplier?: number;
  }) {
    this.detector = new LUVDetector(options?.threshold ?? 0.5);
    this.minLUVScore = options?.minLUVScore ?? 0.55;
    this.boostMultiplier = options?.boostMultiplier ?? 1.25;
  }

  /**
   * Calculate retention priority score
   * 
   * @param content Memory content
   * @param baseUtilization Base utilization score 0-1
   * @returns Final retention priority 0-1
   */
  calculatePriority(content: string, baseUtilization: number): {
    priority: number;
    isLUV: boolean;
    category: LUVCategory;
    reason: string;
  } {
    const detection = this.detector.detect(content);

    if (detection.luvCategory === "operational") {
      return {
        priority: baseUtilization,
        isLUV: false,
        category: "operational",
        reason: "Non-LUV: using base utilization"
      };
    }

    // LUV memory - apply boost
    const luvBoost = detection.luvScore * this.boostMultiplier;
    const boostedPriority = Math.max(
      this.minLUVScore,
      baseUtilization * luvBoost
    );

    return {
      priority: Math.min(0.95, boostedPriority),
      isLUV: true,
      category: detection.luvCategory,
      reason: `LUV (${detection.luvCategory}): ${detection.luvReason}`
    };
  }
}
