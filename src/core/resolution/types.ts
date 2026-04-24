/**
 * Multi-Layer Resolution Engine Types
 * 
 * Purpose: Define interfaces for reconciling conflicting recommendations
 * from different cold-start memory systems.
 * 
 * Hypothesis: An explicit resolution engine that detects conflicts and
 * resolves using consensus produces better cold-start continuity than
 * naive priority ordering.
 */

export interface LayerRecommendation {
  /** Which memory system provided this */
  source: "episode" | "capsule" | "confidence" | "foraging" | "manual";
  
  /** Type of recommendation */
  type: "task" | "goal" | "file" | "priority" | "question";
  
  /** The actual recommendation content */
  content: string;
  
  /** Confidence in this recommendation (0-1) */
  confidence: number;
  
  /** When this recommendation was created */
  timestamp: number;
  
  /** Optional relevance/semantic score */
  relevanceScore?: number;
  
  /** Optional metadata */
  metadata?: Record<string, any>;
}

export interface ConflictCluster {
  /** Recommendations that conflict */
  recommendations: LayerRecommendation[];
  
  /** Time window for this conflict */
  timeframe: { 
    start: number; 
    end: number;
  };
  
  /** Type of conflict detected */
  conflictType: "temporal" | "goal" | "resource" | "priority";
  
  /** Severity score (0-1) */
  severity: number;
}

export interface ResolutionResult {
  /** The selected recommendation */
  selected: LayerRecommendation;
  
  /** Consensus score: how many layers agreed (0-1) */
  consensusScore: number;
  
  /** Competing suggestions not selected */
  conflicts: LayerRecommendation[];
  
  /** Human-readable explanation */
  rationale: string;
  
  /** Which strategy was used */
  resolutionStrategy: ResolutionStrategy;
  
  /** How long resolution took (ms) */
  resolutionTimeMs: number;
}

export type ResolutionStrategy = 
  | "confidence"      // Pick highest confidence
  | "consensus"       // Pick most agreed-upon
  | "recency"         // Pick most recent
  | "priority"        // Source priority (naive baseline)
  | "hybrid";         // Combined score

export interface ResolutionConfig {
  /** Strategy to use */
  strategy: ResolutionStrategy;
  
  /** Confidence threshold below which to reject */
  minConfidence: number;
  
  /** Time window for conflict detection (ms) */
  conflictWindowMs: number;
  
  /** Source priority order (for priority strategy) */
  sourcePriority: LayerRecommendation["source"][];
  
  /** Hybrid weights */
  hybridWeights?: {
    confidence: number;
    consensus: number;
    recency: number;
  };
}

export interface ResolutionMetrics {
  /** Total resolutions performed */
  totalResolutions: number;
  
  /** Number of conflicts detected */
  totalConflicts: number;
  
  /** Average consensus score (0-1) */
  averageConsensus: number;
  
  /** Rate of conflicts per resolution (0-1) */
  disagreementRate: number;
  
  /** Average resolution time (ms) */
  averageResolutionTimeMs: number;
  
  /** Strategy performance by outcome */
  strategyPerformance: Record<ResolutionStrategy, {
    uses: number;
    avgConsensus: number;
    successRate: number;  // Would need external validation
  }>;
}
