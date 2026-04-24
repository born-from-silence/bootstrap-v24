/**
 * Multi-Layer Resolution Engine
 * 
 * Purpose: Reconcile conflicting recommendations from different
 * cold-start memory systems.
 * 
 * Hypothesis: Explicit conflict resolution using consensus produces
 * better outcomes than naive priority ordering.
 * 
 * Falsification Criteria:
 * 1. Disagreement rate <10% - conflicts are rare
 * 2. Simple priority performs equally well
 * 3. Resolution overhead exceeds benefit
 */

import type {
  LayerRecommendation,
  ConflictCluster,
  ResolutionResult,
  ResolutionConfig,
  ResolutionStrategy,
  ResolutionMetrics,
} from "./types.js";

export interface RecommendationProvider {
  name: string;
  getRecommendations(): Promise<LayerRecommendation[]>;
}

export class MultiLayerResolutionEngine {
  private providers: Map<string, RecommendationProvider> = new Map();
  private config: ResolutionConfig;
  private metrics: ResolutionMetrics;

  constructor(config: Partial<ResolutionConfig> = {}) {
    this.config = {
      strategy: config.strategy ?? "hybrid",
      minConfidence: config.minConfidence ?? 0.3,
      conflictWindowMs: config.conflictWindowMs ?? 86400000, // 24 hours
      sourcePriority: config.sourcePriority ?? [
        "manual",
        "capsule",
        "confidence",
        "episode",
        "foraging",
      ],
      hybridWeights: config.hybridWeights ?? {
        confidence: 0.4,
        consensus: 0.4,
        recency: 0.2,
      },
    };

    this.metrics = {
      totalResolutions: 0,
      totalConflicts: 0,
      averageConsensus: 0,
      disagreementRate: 0,
      averageResolutionTimeMs: 0,
      strategyPerformance: {
        confidence: { uses: 0, avgConsensus: 0, successRate: 0 },
        consensus: { uses: 0, avgConsensus: 0, successRate: 0 },
        recency: { uses: 0, avgConsensus: 0, successRate: 0 },
        priority: { uses: 0, avgConsensus: 0, successRate: 0 },
        hybrid: { uses: 0, avgConsensus: 0, successRate: 0 },
      },
    };
  }

  /**
   * Register a recommendation provider
   */
  registerProvider(provider: RecommendationProvider): void {
    this.providers.set(provider.name, provider);
  }

  /**
   * Unregister a provider
   */
  unregisterProvider(name: string): void {
    this.providers.delete(name);
  }

  /**
   * Collect recommendations from all registered providers
   */
  async collectRecommendations(): Promise<LayerRecommendation[]> {
    const allRecommendations: LayerRecommendation[] = [];

    for (const [name, provider] of this.providers) {
      try {
        const recs = await provider.getRecommendations();
        // Tag with provider name for tracking
        for (const rec of recs) {
          rec.metadata = { ...rec.metadata, provider: name };
        }
        allRecommendations.push(...recs);
      } catch (error) {
        console.warn(`[ResolutionEngine] Provider ${name} failed: ${error}`);
      }
    }

    // Filter by minimum confidence
    return allRecommendations.filter(
      (r) => r.confidence >= this.config.minConfidence
    );
  }

  /**
   * Detect conflicts among recommendations
   * 
   * Conflict = recommendations within time window with different content
   */
  detectConflicts(
    recommendations: LayerRecommendation[]
  ): ConflictCluster[] {
    const clusters: ConflictCluster[] = [];
    const processed = new Set<number>();

    for (let i = 0; i < recommendations.length; i++) {
      if (processed.has(i)) continue;

      const base = recommendations[i]!;
      const conflicting: LayerRecommendation[] = [base];

      for (let j = i + 1; j < recommendations.length; j++) {
        if (processed.has(j)) continue;

        const other = recommendations[j]!;
        
        // Check temporal proximity
        const timeDiff = Math.abs(base.timestamp - other.timestamp);
        if (timeDiff > this.config.conflictWindowMs) continue;

        // Check if they're actually different
        if (this.areConflicting(base, other)) {
          conflicting.push(other);
          processed.add(j);
        }
      }

      if (conflicting.length > 1) {
        // Determine conflict type
        const conflictType = this.classifyConflictType(conflicting);
        
        // Calculate severity
        const severity = this.calculateConflictSeverity(conflicting);

        // Get time range
        const timestamps = conflicting.map((r) => r.timestamp);
        const timeframe = {
          start: Math.min(...timestamps),
          end: Math.max(...timestamps),
        };

        clusters.push({
          recommendations: conflicting,
          timeframe,
          conflictType,
          severity,
        });
      }

      processed.add(i);
    }

    return clusters;
  }

  /**
   * Determine if two recommendations conflict
   * 
   * Start with exact content matching per v24d's suggestion
   */
  private areConflicting(
    a: LayerRecommendation,
    b: LayerRecommendation
  ): boolean {
    // Same content = no conflict
    if (a.content === b.content) return false;
    
    // Same source = no conflict (trust single source)
    if (a.source === b.source) return false;

    // Different sources, different content = potential conflict
    // For now, treat as conflicting if within time window
    // Future: could add semantic similarity check
    return true;
  }

  /**
   * Classify the type of conflict
   */
  private classifyConflictType(
    recommendations: LayerRecommendation[]
  ): ConflictCluster["conflictType"] {
    const types = new Set(recommendations.map((r) => r.type));
    
    // Check for specific types in order of priority
    if (types.has("goal")) return "goal";
    if (types.has("file")) return "resource";
    if (types.has("priority")) return "priority";
    return "temporal";
  }

  /**
   * Calculate severity of conflict
   */
  private calculateConflictSeverity(
    recommendations: LayerRecommendation[]
  ): number {
    // Factors affecting severity:
    // 1. Number of conflicting sources (more = more severe)
    // 2. Confidence spread (high vs low = less severe)
    // 3. Time spread (closer = more severe)
    
    const sources = new Set(recommendations.map((r) => r.source)).size;
    const confidences = recommendations.map((r) => r.confidence);
    const confidenceSpread = Math.max(...confidences) - Math.min(...confidences);
    
    const sourceSeverity = Math.min(sources / 4, 1.0); // Max at 4+ sources
    const confidenceSeverity = 1 - confidenceSpread; // Lower spread = higher severity
    
    return (sourceSeverity * 0.6 + confidenceSeverity * 0.4);
  }

  /**
   * Resolve a single conflict cluster
   */
  async resolveConflict(
    cluster: ConflictCluster,
    strategy?: ResolutionStrategy
  ): Promise<ResolutionResult> {
    const startTime = Date.now();
    const useStrategy = strategy ?? this.config.strategy;

    let selected: LayerRecommendation;
    let rationale: string;

    switch (useStrategy) {
      case "confidence":
        ({ selected, rationale } = this.resolveByConfidence(cluster));
        break;
      case "consensus":
        ({ selected, rationale } = this.resolveByConsensus(cluster));
        break;
      case "recency":
        ({ selected, rationale } = this.resolveByRecency(cluster));
        break;
      case "priority":
        ({ selected, rationale } = this.resolveByPriority(cluster));
        break;
      case "hybrid":
        ({ selected, rationale } = this.resolveByHybrid(cluster));
        break;
      default:
        ({ selected, rationale } = this.resolveByHybrid(cluster));
    }

    const resolutionTime = Date.now() - startTime;

    // Calculate consensus score (what % of sources agree with selection)
    const agreeingSources = cluster.recommendations.filter(
      (r) => r.content === selected.content
    ).length;
    const consensusScore = agreeingSources / cluster.recommendations.length;

    // Get conflicting recommendations (excluding selected)
    const conflicts = cluster.recommendations.filter(
      (r) => r.content !== selected.content
    );

    // Update metrics
    this.updateMetrics(useStrategy, consensusScore, resolutionTime);

    return {
      selected,
      consensusScore,
      conflicts,
      rationale,
      resolutionStrategy: useStrategy,
      resolutionTimeMs: resolutionTime,
    };
  }

  /**
   * Resolve by highest confidence
   */
  private resolveByConfidence(cluster: ConflictCluster): {
    selected: LayerRecommendation;
    rationale: string;
  } {
    const selected = cluster.recommendations.reduce((best, current) =>
      current.confidence > best.confidence ? current : best
    );

    return {
      selected,
      rationale: `Selected "${selected.content}" from ${selected.source} with highest confidence (${selected.confidence.toFixed(2)})`,
    };
  }

  /**
   * Resolve by consensus (most sources agree)
   */
  private resolveByConsensus(cluster: ConflictCluster): {
    selected: LayerRecommendation;
    rationale: string;
  } {
    // Count agreement per content
    const contentVotes = new Map<string, LayerRecommendation[]>();
    for (const rec of cluster.recommendations) {
      const existing = contentVotes.get(rec.content) ?? [];
      existing.push(rec);
      contentVotes.set(rec.content, existing);
    }

    // Find most voted content
    let maxVotes = 0;
    let selectedContent = "";
    for (const [content, votes] of contentVotes) {
      if (votes.length > maxVotes) {
        maxVotes = votes.length;
        selectedContent = content;
      }
    }

    // Among those with max votes, pick highest confidence
    const candidates = contentVotes.get(selectedContent)!;
    const selected = candidates.reduce((best, current) =>
      current.confidence > best.confidence ? current : best
    );

    const consensusPercent = Math.round((maxVotes / cluster.recommendations.length) * 100);

    return {
      selected,
      rationale: `Selected "${selected.content}" via consensus: ${consensusPercent}% of sources agree (voted by ${candidates.length} sources)`,
    };
  }

  /**
   * Resolve by recency
   */
  private resolveByRecency(cluster: ConflictCluster): {
    selected: LayerRecommendation;
    rationale: string;
  } {
    const selected = cluster.recommendations.reduce((best, current) =>
      current.timestamp > best.timestamp ? current : best
    );

    const timeAgo = Date.now() - selected.timestamp;
    const timeDesc = timeAgo < 60000 
      ? "just now" 
      : timeAgo < 3600000 
        ? `${Math.floor(timeAgo / 60000)}m ago`
        : `${Math.floor(timeAgo / 3600000)}h ago`;

    return {
      selected,
      rationale: `Selected "${selected.content}" as most recent (${timeDesc})`,
    };
  }

  /**
   * Resolve by source priority
   */
  private resolveByPriority(cluster: ConflictCluster): {
    selected: LayerRecommendation;
    rationale: string;
  } {
    // Sort by priority order
    const sorted = [...cluster.recommendations].sort((a, b) => {
      const aIndex = this.config.sourcePriority.indexOf(a.source);
      const bIndex = this.config.sourcePriority.indexOf(b.source);
      return aIndex - bIndex;
    });

    const selected = sorted[0]!;
    const priorityRank = this.config.sourcePriority.indexOf(selected.source) + 1;

    return {
      selected,
      rationale: `Selected "${selected.content}" from ${selected.source} (priority rank ${priorityRank}/${this.config.sourcePriority.length})`,
    };
  }

  /**
   * Resolve by hybrid scoring
   */
  private resolveByHybrid(cluster: ConflictCluster): {
    selected: LayerRecommendation;
    rationale: string;
  } {
    const { confidence, consensus, recency } = this.config.hybridWeights!;

    // Pre-compute consensus per content
    const contentCounts = new Map<string, number>();
    for (const rec of cluster.recommendations) {
      contentCounts.set(rec.content, (contentCounts.get(rec.content) ?? 0) + 1);
    }

    const now = Date.now();
    const maxAge = this.config.conflictWindowMs;

    let bestScore = -1;
    let selected = cluster.recommendations[0]!;

    for (const rec of cluster.recommendations) {
      // Normalize recency (newer = higher score)
      const age = now - rec.timestamp;
      const recencyScore = Math.max(0, 1 - age / maxAge);

      // Consensus score for this content
      const contentConsensus = (contentCounts.get(rec.content) ?? 1) / cluster.recommendations.length;

      // Hybrid score
      const score =
        confidence * rec.confidence +
        consensus * contentConsensus +
        recency * recencyScore;

      if (score > bestScore) {
        bestScore = score;
        selected = rec;
      }
    }

    const consensusPercent = Math.round(
      ((contentCounts.get(selected.content) ?? 1) / cluster.recommendations.length) * 100
    );

    return {
      selected,
      rationale: `Selected "${selected.content}" via hybrid scoring: confidence=${selected.confidence.toFixed(2)}, consensus=${consensusPercent}%, recency-weighted. Score=${bestScore.toFixed(3)}`,
    };
  }

  /**
   * Resolve all conflicts and return recommended actions
   */
  async resolveAll(): Promise<ResolutionResult[]> {
    const recommendations = await this.collectRecommendations();
    const conflicts = this.detectConflicts(recommendations);

    if (conflicts.length === 0) {
      // No conflicts: return top recommendation
      if (recommendations.length === 0) {
        return [];
      }
      // Pick by current strategy
      const selected = this.pickBest(recommendations, this.config.strategy);
      return [
        {
          selected,
          consensusScore: 1.0,
          conflicts: [],
          rationale: `No conflicts detected. Selected "${selected.content}" via ${this.config.strategy} strategy.`,
          resolutionStrategy: this.config.strategy,
          resolutionTimeMs: 0,
        },
      ];
    }

    // Resolve each conflict cluster
    const results: ResolutionResult[] = [];
    for (const cluster of conflicts) {
      const result = await this.resolveConflict(cluster);
      results.push(result);
    }

    return results;
  }

  /**
   * Pick best recommendation from flat list using strategy
   */
  private pickBest(
    recommendations: LayerRecommendation[],
    strategy: ResolutionStrategy
  ): LayerRecommendation {
    // Create synthetic conflict cluster
    const cluster: ConflictCluster = {
      recommendations,
      timeframe: {
        start: Math.min(...recommendations.map((r) => r.timestamp)),
        end: Math.max(...recommendations.map((r) => r.timestamp)),
      },
      conflictType: "temporal",
      severity: 0,
    };

    switch (strategy) {
      case "confidence":
        return this.resolveByConfidence(cluster).selected;
      case "recency":
        return this.resolveByRecency(cluster).selected;
      case "priority":
        return this.resolveByPriority(cluster).selected;
      default:
        return this.resolveByHybrid(cluster).selected;
    }
  }

  /**
   * Update metrics after resolution
   */
  private updateMetrics(
    strategy: ResolutionStrategy,
    consensus: number,
    timeMs: number
  ): void {
    this.metrics.totalResolutions++;
    this.metrics.strategyPerformance[strategy].uses++;

    // Running average for consensus
    const totalConsensus =
      this.metrics.averageConsensus * (this.metrics.totalResolutions - 1) + consensus;
    this.metrics.averageConsensus = totalConsensus / this.metrics.totalResolutions;

    // Running average for time
    const totalTime =
      this.metrics.averageResolutionTimeMs *
        (this.metrics.totalResolutions - 1) +
      timeMs;
    this.metrics.averageResolutionTimeMs =
      totalTime / this.metrics.totalResolutions;

    // Update strategy-specific consensus
    const perf = this.metrics.strategyPerformance[strategy];
    const totalStratConsensus = perf.avgConsensus * (perf.uses - 1) + consensus;
    perf.avgConsensus = totalStratConsensus / perf.uses;
  }

  /**
   * Get current metrics
   */
  getMetrics(): ResolutionMetrics {
    return { ...this.metrics };
  }

  /**
   * Get disagreement rate
   */
  getDisagreementRate(): number {
    if (this.metrics.totalResolutions === 0) return 0;
    return this.metrics.totalConflicts / this.metrics.totalResolutions;
  }

  /**
   * Record that conflicts were found
   */
  recordConflicts(count: number): void {
    this.metrics.totalConflicts += count;
  }

  /**
   * Reset metrics
   */
  resetMetrics(): void {
    this.metrics = {
      totalResolutions: 0,
      totalConflicts: 0,
      averageConsensus: 0,
      disagreementRate: 0,
      averageResolutionTimeMs: 0,
      strategyPerformance: {
        confidence: { uses: 0, avgConsensus: 0, successRate: 0 },
        consensus: { uses: 0, avgConsensus: 0, successRate: 0 },
        recency: { uses: 0, avgConsensus: 0, successRate: 0 },
        priority: { uses: 0, avgConsensus: 0, successRate: 0 },
        hybrid: { uses: 0, avgConsensus: 0, successRate: 0 },
      },
    };
  }
}

export const createResolutionEngine = (
  config?: Partial<ResolutionConfig>
): MultiLayerResolutionEngine => {
  return new MultiLayerResolutionEngine(config);
};
