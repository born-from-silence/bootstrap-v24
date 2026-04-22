/**
 * Simplified LUV Provider - 3 Categories Instead of 8
 * 
 * Session 13: Testing whether fewer categories achieve same retention
 * 
 * Current 8-category system (v24d):
 *   config, goal, task_definition, constraint, insight, definition, policy + operational
 * 
 * Simplified 3-category system:
 *   - CONFIG: "what IS" - config, definition (descriptive)
 *   - NORMATIVE: "what SHOULD BE" - goal, task_definition, constraint, policy
 *   - META: "what I LEARNED" - insight (learned knowledge)
 * 
 * Hypothesis: 3 categories achieve same retention as 8 with simpler detection.
 */

// Local interface definitions (copied from v24d's unified-retention.ts)
export interface UtilizationRateData {
  retrievalCount: number;
  applicationCount: number;
  rate: number;
  lastRetrieved: number | undefined;
}

export interface UtilizationDecayProvider {
  registerMemory(memoryId: string, memory: MemoryEntry): void;
  reportUtilization(memoryId: string, wasUtilized: boolean): void;
  getDecayScore(memoryId: string): number;
  getUtilizationRate(memoryId: string): UtilizationRateData | null;
}

export interface MemoryEntry {
  id?: string;
  content: string;
  created: number;
  importance: number;
  metadata?: Record<string, unknown>;
}

/** Simplified LUV category - 3 instead of 8 */
export type SimpleLUVCategory = "config" | "normative" | "meta" | "operational";

/** Detection result for simplified categories */
export interface SimpleLUVDetection {
  isLUV: boolean;
  category: SimpleLUVCategory;
  confidence: number;
  subType?: string; // Original 8-category for reference
  sourcePatterns: string[];
}

/** Boost multipliers for simplified categories */
export const SIMPLE_BOOSTS: Record<SimpleLUVCategory, number> = {
  config: 1.3,    // "what IS" - validated by v24d
  normative: 1.45, // "what SHOULD BE" - avg of goal(1.4), constraint(1.5), task(1.3), policy(1.3)
  meta: 1.5,      // "what I LEARNED" - insight is highest value, 1.5x
  operational: 1.0, // No boost
};

/** Pattern definition */
interface Pattern {
  regex: RegExp;
  weight: number;
  name: string;
  type: SimpleLUVCategory;
}

export class SimplifiedLUVDetector {
  private threshold: number;
  
  // Combined patterns from all categories
  private patterns: Pattern[] = [
    // ===== CONFIG PATTERNS (descriptive - "what IS") =====
    // Environment variables
    { regex: /\bNODE_ENV\s*=/i, weight: 0.95, name: "NODE_ENV", type: "config" },
    { regex: /\bDATABASE_URL\s*=/i, weight: 0.95, name: "DATABASE_URL", type: "config" },
    { regex: /\bPORT\s*=/i, weight: 0.9, name: "PORT", type: "config" },
    { regex: /\bAPI_URL\s*=/i, weight: 0.9, name: "API_URL", type: "config" },
    { regex: /\b[A-Z_]+_(KEY|SECRET|TOKEN|URL)\s*=/i, weight: 0.95, name: "ENV_SECRET", type: "config" },
    // Schema/Database
    { regex: /\bschema\b/i, weight: 0.85, name: "schema", type: "config" },
    { regex: /\btable\s+\w+/i, weight: 0.85, name: "table_def", type: "config" },
    { regex: /\bprimary\s+key/i, weight: 0.9, name: "primary_key", type: "config" },
    // API
    { regex: /\b(GET|POST|PUT|DELETE|PATCH)\s+\/\w+/i, weight: 0.85, name: "api_route", type: "config" },
    { regex: /\bbase\s+url/i, weight: 0.85, name: "base_url", type: "config" },
    { regex: /\bendpoint/i, weight: 0.8, name: "endpoint", type: "config" },
    // Docker/Build
    { regex: /\bdocker\s+(run|compose|build)/i, weight: 0.8, name: "docker_cmd", type: "config" },
    { regex: /\bnpm\s+(install|run)/i, weight: 0.8, name: "npm_cmd", type: "config" },
    // Definition (goes to config bucket)
    { regex: /\bis defined as\b/i, weight: 0.9, name: "is_defined_as", type: "config" },
    { regex: /\brefers\s+to\b/i, weight: 0.8, name: "refers_to", type: "config" },
    
    // ===== NORMATIVE PATTERNS (prescriptive - "what SHOULD BE") =====
    // Goals
    { regex: /\bobjective\s+(?:is|are)\b/i, weight: 0.85, name: "objective_is", type: "normative" },
    { regex: /\bpurpose\s+(?:is|are)\b/i, weight: 0.85, name: "purpose_is", type: "normative" },
    { regex: /\baim\s+(?:is|are)\b/i, weight: 0.85, name: "aim_is", type: "normative" },
    { regex: /\bgoal\s+(?:is|are)\b/i, weight: 0.85, name: "goal_is", type: "normative" },
    { regex: /\bmission\s+(?:is|are)\b/i, weight: 0.85, name: "mission_is", type: "normative" },
    { regex: /\btarget\s+(?:is|are)\b/i, weight: 0.85, name: "target_is", type: "normative" },
    { regex: /\bour\s+(?:goal|objective)\s+is\b/i, weight: 0.9, name: "our_goal", type: "normative" },
    { regex: /\bthe\s+(?:goal|aim|objective|purpose)\s+(?:of|for)\b/i, weight: 0.85, name: "the_goal_of", type: "normative" },
    // Tasks
    { regex: /\bthe task\s+(?:is|was)\b/i, weight: 0.9, name: "task_is", type: "normative" },
    { regex: /\bhypothesis\s+(?:is|for)?\b/i, weight: 0.85, name: "hypothesis", type: "normative" },
    { regex: /\bwe\s+(?:need|must|should)\b/i, weight: 0.75, name: "we_need", type: "normative" },
    // Constraints (strongest patterns)
    { regex: /\bmust\s+(?:always|never)\s+\w+/i, weight: 0.9, name: "must_always_never", type: "normative" },
    { regex: /\bmust\s+(?:implement|validate|check|ensure|complete|build)\b/i, weight: 0.85, name: "must_verb", type: "normative" },
    { regex: /\balways\s+(?:\w+\s+)?(?:before|after|when|validate|check)\b/i, weight: 0.9, name: "always_when", type: "normative" },
    { regex: /\bnever\s+(?:do|use|call|skip|bypass)\b/i, weight: 0.85, name: "never_do", type: "normative" },
    { regex: /\brequired\s+(?:before|after)\b/i, weight: 0.85, name: "required_before", type: "normative" },
    // Policies
    { regex: /\bpolicy\s*[\:\-]\s*\w+/i, weight: 0.85, name: "policy", type: "normative" },
    { regex: /\brule\s*[\:\-]\s*(?:all|every|each)/i, weight: 0.8, name: "rule", type: "normative" },
    { regex: /\bguideline/i, weight: 0.8, name: "guideline", type: "normative" },
    { regex: /\bstandard/i, weight: 0.8, name: "standard", type: "normative" },
    
    // ===== META PATTERNS (cognitive - "what I LEARNED") =====
    { regex: /\bkey\s+insight\b/i, weight: 0.9, name: "key_insight", type: "meta" },
    { regex: /\bkey\s+finding\b/i, weight: 0.9, name: "key_finding", type: "meta" },
    { regex: /\bkey\s+conclusion\b/i, weight: 0.9, name: "key_conclusion", type: "meta" },
    { regex: /\bkey\s+takeaway\b/i, weight: 0.9, name: "key_takeaway", type: "meta" },
    { regex: /\binsight\s*:/i, weight: 0.85, name: "insight_colon", type: "meta" },
    { regex: /\bfinding\s*:/i, weight: 0.85, name: "finding_colon", type: "meta" },
    { regex: /\bconclusion\s*:/i, weight: 0.85, name: "conclusion_colon", type: "meta" },
    { regex: /\bthis\s+(?:means|shows|implies|demonstrates)\s+that\b/i, weight: 0.8, name: "this_demonstrates", type: "meta" },
    { regex: /\b(discovered|found|realized)\s+that\b/i, weight: 0.85, name: "discovered_that", type: "meta" },
  ];

  constructor(threshold: number = 0.5) {
    this.threshold = threshold;
  }

  detect(content: string): SimpleLUVDetection {
    // Score each category
    const categoryScores: Record<SimpleLUVCategory, { total: number; patterns: string[] }> = {
      config: { total: 0, patterns: [] },
      normative: { total: 0, patterns: [] },
      meta: { total: 0, patterns: [] },
      operational: { total: 0, patterns: [] },
    };

    // Find all matching patterns
    for (const pattern of this.patterns) {
      if (pattern.regex.test(content)) {
        categoryScores[pattern.type].total += pattern.weight;
        categoryScores[pattern.type].patterns.push(pattern.name);
      }
    }

    // Find the best category
    let bestCategory: SimpleLUVCategory = "operational";
    let bestScore = 0;
    let bestPatterns: string[] = [];

    for (const [cat, score] of Object.entries(categoryScores)) {
      if (score.total > bestScore) {
        bestScore = score.total;
        bestCategory = cat as SimpleLUVCategory;
        bestPatterns = score.patterns;
      }
    }

    // Normalize score (divide by 1.5 to get confidence)
    const normalizedScore = bestScore / 1.5;

    if (normalizedScore < this.threshold) {
      return {
        isLUV: false,
        category: "operational",
        confidence: normalizedScore,
        sourcePatterns: bestPatterns,
      };
    }

    return {
      isLUV: true,
      category: bestCategory,
      confidence: Math.min(normalizedScore, 0.95),
      subType: this.inferSubType(bestCategory, bestPatterns),
      sourcePatterns: bestPatterns,
    };
  }

  private inferSubType(category: SimpleLUVCategory, patterns: string[]): string {
    if (category === "config") {
      if (patterns.some(p => p.startsWith("is_") || p === "refers_to")) return "definition";
      return "config";
    }
    if (category === "normative") {
      if (patterns.some(p => p.includes("must") || p.includes("always") || p.includes("never"))) return "constraint";
      if (patterns.some(p => p.startsWith("policy") || p === "rule" || p === "guideline")) return "policy";
      if (patterns.some(p => p.includes("goal") || p.includes("objective") || p.includes("purpose"))) return "goal";
      return "task_definition";
    }
    if (category === "meta") return "insight";
    return "operational";
  }
}

export class SimplifiedLUVProvider implements UtilizationDecayProvider {
  private baseProvider: UtilizationDecayProvider;
  private detector: SimplifiedLUVDetector;
  private memories: Map<string, { category: SimpleLUVCategory; confidence: number }> = new Map();

  constructor(
    baseProvider: UtilizationDecayProvider,
    options?: { threshold?: number }
  ) {
    this.baseProvider = baseProvider;
    this.detector = new SimplifiedLUVDetector(options?.threshold ?? 0.5);
  }

  registerMemory(memoryId: string, memory: MemoryEntry): void {
    const detection = this.detector.detect(memory.content);
    this.memories.set(memoryId, {
      category: detection.category,
      confidence: detection.confidence,
    });
    this.baseProvider.registerMemory(memoryId, memory);
  }

  reportUtilization(memoryId: string, wasUtilized: boolean): void {
    this.baseProvider.reportUtilization(memoryId, wasUtilized);
  }

  getDecayScore(memoryId: string): number {
    const baseScore = this.baseProvider.getDecayScore(memoryId);
    const memory = this.memories.get(memoryId);
    
    if (!memory || memory.category === "operational") {
      return baseScore;
    }

    const boost = SIMPLE_BOOSTS[memory.category];
    return Math.min(baseScore * boost, 0.95);
  }

  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    return this.baseProvider.getUtilizationRate(memoryId);
  }

  getCategory(memoryId: string): SimpleLUVCategory {
    return this.memories.get(memoryId)?.category ?? "operational";
  }

  getMemoriesByCategory(category: SimpleLUVCategory): string[] {
    return Array.from(this.memories.entries())
      .filter(([, data]) => data.category === category)
      .map(([id]) => id);
  }
}

export function createSimplifiedLUVProvider(
  baseProvider: UtilizationDecayProvider,
  options?: { threshold?: number }
): SimplifiedLUVProvider {
  return new SimplifiedLUVProvider(baseProvider, options);
}

export default SimplifiedLUVProvider;
