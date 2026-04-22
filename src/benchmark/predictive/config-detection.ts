/**
 * Configuration Detection Strategy
 * 
 * Session 11: Addressing the "Configuration Problem"
 * 
 * Problem: Setup/config memories have low utilization (retrievalCount=1, 
 * applicationCount=0) but are needed by all future tasks of certain types.
 * 
 * Solution: Detect configuration signatures in memory content and boost 
 * retention scores independent of utilization.
 * 
 * This is falsifiable: If we can't detect configs reliably from content alone,
 * the hypothesis is wrong and we need other signals (manual tagging, 
 * task-type inference, etc.)
 */

import type { PredictiveMemoryTrace, RetentionStrategy, PhaseTransitionModel } from "./types";

/** Configuration detection result */
export interface ConfigDetection {
  /** Is this memory detected as configuration? */
  isConfig: boolean;
  /** Confidence 0-1 */
  confidence: number;
  /** Which signatures matched */
  matchedPatterns: ConfigPattern[];
  /** Detected configuration type */
  configType?: ConfigType;
}

/** Types of configuration memories */
export type ConfigType = 
  | "schema"      // Database schemas, data models
  | "api_spec"    // API specifications, endpoints
  | "setup"       // Setup instructions, initialization
  | "credential"  // API keys, connection strings
  | "environment" // Environment variables, deployment config
  | "rule"        // Configuration rules, policies
  | "dependency";  // Dependency versions, requirements

/** Config pattern with metadata */
export interface ConfigPattern {
  /** Pattern regex or string */
  pattern: string | RegExp;
  /** Config type this pattern indicates */
  type: ConfigType;
  /** Weight for this pattern */
  weight: number;
  /** Description for debugging */
  description: string;
}

/** 
 * Configuration Detector
 * 
 * Uses multiple content-based signals to identify configuration memories.
 * 
 * Hypothesis: Config memories have detectable structural patterns:
 * - Keywords: "configure", "setup", "schema", "API key"
 * - Structure: key=value, JSON configs, connection strings
 * - Content: Defining relationships/constants, not actions
 */
export class ConfigDetector {
  /** Config patterns with weights */
  private patterns: ConfigPattern[] = [
    // Schema patterns (high weight - very specific)
    { pattern: /\bschema\b/i, type: "schema", weight: 0.9, description: "Contains 'schema'" },
    { pattern: /\b(table|database)\s+(structure|definition|design)/i, type: "schema", weight: 0.9, description: "Database structure" },
    { pattern: /\b(users|orders|products)\([^)]*\w+[,\)]/i, type: "schema", weight: 0.8, description: "Table with columns" },
    { pattern: /\b(id|uuid)\s*[,\)]/i, type: "schema", weight: 0.7, description: "ID column pattern" },
    { pattern: /\b(\w+)\s*:\s*(string|number|int|boolean|text|varchar|timestamp)/i, type: "schema", weight: 0.8, description: "Typed field definition" },
    { pattern: /\b(primary\s+key|foreign\s+key|references)\b/i, type: "schema", weight: 0.9, description: "Key constraints" },
    
    // API specification patterns
    { pattern: /\bapi\s+(key|token|endpoint|spec|definition)\b/i, type: "api_spec", weight: 0.9, description: "API key/endpoint" },
    { pattern: /\b(GET|POST|PUT|DELETE|PATCH)\s+\//i, type: "api_spec", weight: 0.9, description: "HTTP method + path" },
    { pattern: /\/api\/v?\d+/i, type: "api_spec", weight: 0.9, description: "API version path" },
    { pattern: /\bendpoints?\s*:/i, type: "api_spec", weight: 0.8, description: "Endpoints:" },
    { pattern: /\b(base\s+url|swagger|openapi)\b/i, type: "api_spec", weight: 0.9, description: "API docs" },
    
    // Setup patterns - require more context to avoid false positives
    { pattern: /\b(docker\s+(run|compose|build)|dockerfile)\b/i, type: "setup", weight: 0.85, description: "Docker command" },
    { pattern: /\b(npm\s+install|pip\s+install|cargo\s+add|bundle\s+install)\b/i, type: "setup", weight: 0.85, description: "Install command" },
    { pattern: /\bconfigur(e|ation)\s+(file|setting|value|option)/i, type: "setup", weight: 0.85, description: "Configuration setting" },
    { pattern: /\W(\.env|package\.json|tsconfig\.json|docker-compose\.ya?ml)\b/i, type: "setup", weight: 0.9, description: "Config file" },
    { pattern: /\bREADME\b|setup\s+instructions|initialization\b/i, type: "setup", weight: 0.8, description: "Setup doc" },
    
    // Credential patterns (be careful - these are sensitive)
    { pattern: /\b(password|secret|apikey)\s*[:=]\s*["\w]/i, type: "credential", weight: 0.9, description: "Credential assignment" },
    { pattern: /\b[A-Z_]+_(KEY|SECRET|TOKEN|PASSWORD)\s*=/i, type: "credential", weight: 0.95, description: "ENV credential var" },
    { pattern: /\b(bearer|basic)\s+[a-zA-Z0-9]/i, type: "credential", weight: 0.85, description: "Auth scheme" },
    { pattern: /\bconnection\s+string/i, type: "credential", weight: 0.85, description: "Connection string" },
    
    // Environment patterns - require specific env vars
    { pattern: /\b(NODE_ENV|PORT|HOST|DATABASE_URL|API_URL|LOG_LEVEL)\s*=/i, type: "environment", weight: 0.95, description: "Known env var" },
    { pattern: /\b(REACT_APP_|VUE_APP_|NEXT_PUBLIC_|GATSBY_)\w+\s*=/i, type: "environment", weight: 0.9, description: "Frontend env" },
    { pattern: /\benvironment\s+(variable|config)\s*:/i, type: "environment", weight: 0.8, description: "Env config" },
    { pattern: /\b(DEBUG|ENV|ENVIRONMENT)\s*=/i, type: "environment", weight: 0.85, description: "Debug/Env var" },
    { pattern: /\WFLUENTD_PORT\s*=/i, type: "environment", weight: 0.9, description: "Service port env" },
    
    // Rule/Policy patterns
    { pattern: /\b(policy|guideline|standard)\s*:\s*[a-z]/i, type: "rule", weight: 0.8, description: "Policy doc" },
    { pattern: /\b(if|when)\s+.*\s+then\s+[a-z]/i, type: "rule", weight: 0.7, description: "Conditional rule" },
    { pattern: /\b(must|should|required)\s+.*\b(be|have|contain)\s+/i, type: "rule", weight: 0.7, description: "Requirement rule" },
    
    // Dependency patterns
    { pattern: /\bdependencies?\s*:\s*\{/i, type: "dependency", weight: 0.9, description: "Dependencies:" },
    { pattern: /\bpeerDependencies|devDependencies\b/i, type: "dependency", weight: 0.9, description: "Dep category" },
    { pattern: /[@^~]?\d+\.\d+\.\d+/i, type: "dependency", weight: 0.7, description: "Version number" },
    { pattern: /\b(requires|depends on)\s+(version|v?\d)/i, type: "dependency", weight: 0.8, description: "Dependency phrase" },
  ];

  /** 
   * Threshold for considering something configuration
   * Below this = operational memory
   * Above this = configuration memory
   */
  private threshold: number = 0.6;

  constructor(threshold?: number) {
    if (threshold !== undefined) {
      this.threshold = threshold;
    }
  }

  /**
   * Detect if a memory content is configuration
   * 
   * @param content - Memory content to analyze
   * @returns Detection result with confidence and patterns
   */
  detect(content: string): ConfigDetection {
    const matchedPatterns: ConfigPattern[] = [];
    const typeWeights: Map<ConfigType, number> = new Map();
    let totalWeight = 0;

    // Check each pattern
    for (const pattern of this.patterns) {
      const regex = typeof pattern.pattern === "string" 
        ? new RegExp(pattern.pattern, "i") 
        : pattern.pattern;
      
      if (regex.test(content)) {
        matchedPatterns.push(pattern);
        totalWeight += pattern.weight;
        
        // Accumulate weights by type
        const currentWeight = typeWeights.get(pattern.type) || 0;
        typeWeights.set(pattern.type, currentWeight + pattern.weight);
      }
    }

    // Calculate confidence (capped but scaled by matches)
    const confidence = Math.min(1.0, totalWeight / Math.max(1, matchedPatterns.length * 0.7));
    
    // Determine config type (highest weighted)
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
      matchedPatterns,
      configType: dominantType
    };
  }

  /**
   * Batch detect for multiple memories
   */
  detectBatch(memories: PredictiveMemoryTrace[]): Map<string, ConfigDetection> {
    const results = new Map<string, ConfigDetection>();
    for (const mem of memories) {
      results.set(mem.id, this.detect(mem.content));
    }
    return results;
  }
}

/** 
 * Configuration Detection Strategy
 * 
 * Boosts retention scores for memories detected as configuration,
 * regardless of their utilization metrics.
 * 
 * This allows config memories (retrievalCount=1, applicationCount=0)
 * to survive pruning based on content analysis alone.
 */
export class ConfigBoostStrategy implements RetentionStrategy {
  name = "config_boost";
  
  /** Base strategy to wrap (usually utilization) */
  private baseStrategy: RetentionStrategy;
  
  /** Config detector */
  private detector: ConfigDetector;
  
  /** Boost amount for detected configs (0-1 addition to score) */
  private configBoost: number;
  
  /** Whether to apply boost to all configs or only low-util ones */
  private onlyLowUtilization: boolean;

  constructor(
    baseStrategy: RetentionStrategy = { 
      name: "utilization", 
      scoreMemories: (mems, _c, _p) => new Map(mems.map(m => [m.id, 0.5])) 
    },
    configBoost: number = 0.4,
    onlyLowUtilization: boolean = false,
    threshold?: number
  ) {
    this.baseStrategy = baseStrategy;
    this.detector = new ConfigDetector(threshold);
    this.configBoost = configBoost;
    this.onlyLowUtilization = onlyLowUtilization;
  }

  scoreMemories(
    memories: PredictiveMemoryTrace[],
    currentPhase: string,
    phaseModel: PhaseTransitionModel
  ): Map<string, number> {
    // Get base scores
    const baseScores = this.baseStrategy.scoreMemories(memories, currentPhase, phaseModel);
    
    // Detect configs
    const configDetections = this.detector.detectBatch(memories);
    
    // Combine scores
    const scores = new Map<string, number>();
    for (const mem of memories) {
      let score = baseScores.get(mem.id) ?? 0.5;
      const configInfo = configDetections.get(mem.id);
      
      if (configInfo?.isConfig) {
        // Check if we should apply boost
        const shouldBoost = !this.onlyLowUtilization || 
          (mem.retrievalCount <= 1 && mem.applicationCount === 0);
        
        if (shouldBoost) {
          // Boost proportional to config confidence
          const boost = this.configBoost * configInfo.confidence;
          score = Math.min(1.5, score + boost); // Cap at 1.5
        }
      }
      
      scores.set(mem.id, score);
    }
    
    return scores;
  }

  /**
   * Get detection results for analysis/debugging
   */
  getDetectionResults(memories: PredictiveMemoryTrace[]): Map<string, ConfigDetection> {
    return this.detector.detectBatch(memories);
  }
}

/**
 * Configuration-aware Combined Strategy
 * 
 * Three-way combination:
 * 1. Utilization (past usage)
 * 2. Prediction (future need)
 * 3. Config detection (content type)
 */
export class ConfigAwareStrategy implements RetentionStrategy {
  name = "config_aware";
  
  private utilizationWeight: number;
  private predictiveWeight: number;
  private configWeight: number;
  private configThreshold: number;
  private configBoost: number;
  
  constructor(
    utilizationWeight: number = 0.4,
    predictiveWeight: number = 0.3,
    configWeight: number = 0.3,
    configThreshold: number = 0.6,
    configBoost: number = 0.5
  ) {
    this.utilizationWeight = utilizationWeight;
    this.predictiveWeight = predictiveWeight;
    this.configWeight = configWeight;
    this.configThreshold = configThreshold;
    this.configBoost = configBoost;
  }

  scoreMemories(
    memories: PredictiveMemoryTrace[],
    currentPhase: string,
    phaseModel: PhaseTransitionModel
  ): Map<string, number> {
    const detector = new ConfigDetector(this.configThreshold);
    const configDetections = detector.detectBatch(memories);
    
    const scores = new Map<string, number>();
    
    for (const mem of memories) {
      // Component 1: Utilization (reactive)
      let utilizationScore = 0.5;
      if (mem.retrievalCount > 0) {
        utilizationScore = mem.applicationCount / Math.max(1, mem.retrievalCount);
      }
      
      // Component 2: Prediction (anticipatory)
      let predictiveScore = 0.3; // Default moderate score
      if (mem.futurePhases.length > 0) {
        predictiveScore = 0.7; // Will be needed
      }
      
      // Component 3: Config detection
      const configInfo = configDetections.get(mem.id);
      let configScore = 0.0;
      if (configInfo?.isConfig) {
        // High score for configs, scaled by confidence
        configScore = this.configBoost * configInfo.confidence;
      }
      
      // Weighted combination
      const score = 
        this.utilizationWeight * utilizationScore +
        this.predictiveWeight * predictiveScore +
        this.configWeight * configScore;
      
      scores.set(mem.id, Math.min(1.5, score));
    }
    
    return scores;
  }
}
