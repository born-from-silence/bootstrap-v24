/**
 * Config-Aware Utilization Provider
 * 
 * Session 14: Integrating v24a's ConfigDetector with v24b's LiveUtilizationProvider
 * 
 * Purpose: Boost retention scores for detected configuration memories
 * while maintaining utilization tracking for operational memories.
 * 
 * Hypothesis: Content-based config detection + utilization scoring = superior retention
 * of critical infrastructure knowledge.
 * 
 * Why this matters:
 * - Setup/config memories: retrievalCount=1, applicationCount=0 → 0% utilization → PRUNED
 * - But needed by ALL future tasks of certain types (schemas, API specs, credentials)
 * - Config patterns ("schema:", "Dockerfile", "API_KEY=") are detectable
 */

import type { UtilizationDecayProvider, UtilizationRateData, MemoryEntry } from "./unified-retention";

/** Config detector interface (minimal, matches v24a's ConfigDetector) */
export interface ConfigDetectionResult {
  isConfig: boolean;
  confidence: number;
  configType?: ConfigType;
}

export type ConfigType = 
  | "schema" 
  | "api_spec" 
  | "setup" 
  | "credential" 
  | "environment" 
  | "rule" 
  | "dependency";

/** Config pattern with detection weight */
interface ConfigPattern {
  pattern: RegExp;
  type: ConfigType;
  weight: number;
  description: string;
}

/**
 * Configuration Detector
 * 
 * Inline implementation based on v24a's patterns from
 * /shared/v24a/bootstrap/src/benchmark/predictive/config-detection.ts
 */
export class ConfigDetector {
  private threshold: number;
  
  // Detection patterns (mirrored from v24a)
  private patterns: ConfigPattern[] = [
    // Schema patterns
    { pattern: /\bschema\b/i, type: "schema", weight: 0.9, description: "schema keyword" },
    { pattern: /\btable\s*\w+/i, type: "schema", weight: 0.8, description: "table with name" },
    { pattern: /\bprimary\s+key\b/i, type: "schema", weight: 0.9, description: "primary key keyword" },
    { pattern: /\b\w+\s*:\s*(string|number|int|boolean)/i, type: "schema", weight: 0.7, description: "type definition" },
    
    // API spec patterns
    { pattern: /\bapi\s+(key|endpoint|spec)\b/i, type: "api_spec", weight: 0.9, description: "API keyword" },
    { pattern: /\b(GET|POST|PUT|DELETE)\s+\//i, type: "api_spec", weight: 0.9, description: "HTTP method" },
    { pattern: /\/api\/v?\d+/i, type: "api_spec", weight: 0.9, description: "API path" },
    { pattern: /\bbase\s+url\b/i, type: "api_spec", weight: 0.8, description: "base URL keyword" },
    
    // Setup patterns
    { pattern: /\bdocker[-\s]?(run|compose|build|[-\s])\b/i, type: "setup", weight: 0.85, description: "Docker command" },
    { pattern: /\b(npm|pip)\s+install\b/i, type: "setup", weight: 0.85, description: "install command" },
    { pattern: /\bREADME\b|setup\s+instructions/i, type: "setup", weight: 0.8, description: "setup doc" },
    { pattern: /\bpackage\.json|tsconfig|\.env\b/i, type: "setup", weight: 0.9, description: "config file" },
    
    // Environment patterns
    { pattern: /\b(NODE_ENV|PORT|DATABASE_URL|API_URL)\s*=/i, type: "environment", weight: 0.95, description: "known env var" },
    { pattern: /\b(AWS_|REACT_APP_)\w+\s*=/i, type: "environment", weight: 0.9, description: "prefixed env var" },
    
    // Credential patterns  
    { pattern: /\b(password|secret|token|key)\s*[:=]\s*["\w]/i, type: "credential", weight: 0.9, description: "credential assign" },
    { pattern: /\b[A-Z_]+_(KEY|SECRET|TOKEN)\s*=/i, type: "credential", weight: 0.95, description: "env credential" },
    
    // Dependency patterns
    { pattern: /\bdependencies?\s*:\s*\{/i, type: "dependency", weight: 0.9, description: "dependencies section" },
    { pattern: /\bversion['"]?\s*:\s*['"]?\d+\.\d+/i, type: "dependency", weight: 0.7, description: "version spec" },
    
    // Rule/Policy patterns
    { pattern: /\bpolicy\s*:\s*\w+/i, type: "rule", weight: 0.75, description: "policy doc" },
    { pattern: /\bmust\s+.*\s+be\s+/i, type: "rule", weight: 0.7, description: "requirement rule" },
  ];

  constructor(threshold: number = 0.6) {
    this.threshold = threshold;
  }

  /**
   * Detect if content is configuration
   * @param content Memory content to analyze
   * @returns Detection result
   */
  detect(content: string): ConfigDetectionResult {
    let totalWeight = 0;
    const typeWeights = new Map<ConfigType, number>();

    for (const pattern of this.patterns) {
      if (pattern.pattern.test(content)) {
        totalWeight += pattern.weight;
        const current = typeWeights.get(pattern.type) || 0;
        typeWeights.set(pattern.type, current + pattern.weight);
      }
    }

    // Confidence scales with matches found
    const confidence = totalWeight > 0 
      ? Math.min(1.0, totalWeight / 2.5) 
      : 0;

    // Find dominant type
    let dominantType: ConfigType | undefined;
    let maxWeight = 0;
    for (const [type, weight] of typeWeights) {
      if (weight > maxWeight) {
        maxWeight = weight;
        dominantType = type;
      }
    }

    return {
      isConfig: confidence >= this.threshold,
      confidence,
      configType: dominantType
    };
  }
}

/**
 * Config-Aware Utilization Provider
 * 
 * Wraps a base utilization provider and adds config detection.
 * 
 * Scoring strategy:
 * - Base score = underlying utilization provider
 * - If detected as config AND confidence > threshold: boost
 * - Config boost formula: max(minConfigScore, base * multiplier)
 *   where minConfigScore ensures low-util configs survive
 *   and multiplier rewards high-util configs
 */
export class ConfigAwareUtilizationProvider implements UtilizationDecayProvider {
  private baseProvider: UtilizationDecayProvider;
  private configDetector: ConfigDetector;
  private memoryStore: Map<string, MemoryEntry> = new Map();
  
  // Config scoring parameters
  private configBoostMultiplier: number;
  private minConfigBaseScore: number;
  private threshold: number;

  constructor(
    baseProvider: UtilizationDecayProvider,
    options?: {
      configBoostMultiplier?: number;
      minConfigBaseScore?: number;
      detectionThreshold?: number;
    }
  ) {
    this.baseProvider = baseProvider;
    this.configDetector = new ConfigDetector(options?.detectionThreshold ?? 0.6);
    this.configBoostMultiplier = options?.configBoostMultiplier ?? 1.3;
    this.minConfigBaseScore = options?.minConfigBaseScore ?? 0.6;
    this.threshold = options?.detectionThreshold ?? 0.6;
  }

  /**
   * Store memory content for config detection
   * Call this when memories are added to be tracked
   */
  registerMemory(entry: MemoryEntry): void {
    this.memoryStore.set(entry.id, entry);
  }

  /**
   * Get decay score with config awareness
   * @param memoryId Memory identifier
   * @returns Score 0-1 (higher = keep)
   */
  getDecayScore(memoryId: string): number {
    const baseScore = this.baseProvider.getDecayScore(memoryId);
    const memory = this.memoryStore.get(memoryId);

    if (!memory) {
      return baseScore; // Fallback to base if not registered
    }

    // Check if config
    const detection = this.configDetector.detect(memory.content);
    
    if (detection.isConfig && detection.confidence >= this.threshold) {
      // Config boost applies
      // For low-util configs (baseScore < 0.5): boost to minimum
      // For high-util configs: multiply but don't exceed 0.95
      const boosted = Math.max(
        this.minConfigBaseScore,
        baseScore * this.configBoostMultiplier
      );
      return Math.min(0.95, boosted);
    }

    return baseScore;
  }

  /**
   * Get utilization rate (delegate to base provider)
   */
  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    return this.baseProvider.getUtilizationRate(memoryId);
  }

  /**
   * Check if a memory is detected as config
   * Useful for debugging/metrics
   */
  isDetectedConfig(memoryId: string): ConfigDetectionResult | null {
    const memory = this.memoryStore.get(memoryId);
    if (!memory) return null;
    return this.configDetector.detect(memory.content);
  }

  /**
   * Get statistics on config detection
   */
  getConfigStats(): {
    totalMemories: number;
    detectedConfigs: number;
    byType: Record<string, number>;
    avgConfidence: number;
  } {
    let detectedCount = 0;
    const byType: Record<string, number> = {};
    let totalConfidence = 0;

    for (const [id, memory] of this.memoryStore) {
      const detection = this.configDetector.detect(memory.content);
      if (detection.isConfig) {
        detectedCount++;
        totalConfidence += detection.confidence;
        if (detection.configType) {
          byType[detection.configType] = (byType[detection.configType] || 0) + 1;
        }
      }
    }

    return {
      totalMemories: this.memoryStore.size,
      detectedConfigs: detectedCount,
      byType,
      avgConfidence: detectedCount > 0 ? totalConfidence / detectedCount : 0
    };
  }

  /**
   * Get all registered memories
   */
  getMemoryStore(): Map<string, MemoryEntry> {
    return new Map(this.memoryStore);
  }
}

/**
 * Factory for creating config-aware providers
 */
export function createConfigAwareProvider(
  baseProvider: UtilizationDecayProvider,
  options?: {
    configBoostMultiplier?: number;
    minConfigBaseScore?: number;
    detectionThreshold?: number;
  }
): ConfigAwareUtilizationProvider {
  return new ConfigAwareUtilizationProvider(baseProvider, options);
}
