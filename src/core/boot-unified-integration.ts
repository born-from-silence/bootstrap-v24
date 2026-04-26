/**
 * Boot-Level Unified Retention Integration
 * 
 * Extends BootColdStart to support UnifiedRetentionScorer for production use.
 * 
 * Purpose: Enable cold-start reconstruction with unified signal fusion rather
 *          than just variance-based prioritization.
 * 
 * What this adds:
 * - UnifiedRetentionScorer integration for multi-source signal fusion
 * - Trade-off logging in boot context
 * - Optional v24b convergence signal support
 * - Optional v24a timing signal support
 * - Backward compatibility with existing variance-only mode
 * 
 * Session 63: Production integration of validated interfaces
 */

import { BootColdStart, type BootColdStartConfig } from "./cold-start-boot-integration.js";
import { UnifiedRetentionScorer, type RetentionCandidate, DEFAULT_UNIFIED_WEIGHTS } from "./unified-retention-scorer.js";
import { createConvergenceSignal, type v24bConvergenceMetrics } from "./convergence-adapter.js";
import type { SessionGraph } from "./session-graph.js";

/**
 * Extended config for unified boot-scorer
 */
export interface UnifiedBootConfig extends BootColdStartConfig {
  /** Enable unified scorer (vs variance-only) */
  useUnifiedScorer: boolean;
  /** Weight configuration for unified scorer */
  scorerWeights?: Partial<typeof DEFAULT_UNIFIED_WEIGHTS>;
  /** Include convergence signals from v24b */
  includeConvergenceSignals: boolean;
  /** Include timing signals from v24a */
  includeTimingSignals: boolean;
}

const DEFAULT_UNIFIED_BOOT_CONFIG: UnifiedBootConfig = {
  maxSessions: 10,
  recentHours: 24,
  maxQueueSize: 5,
  minConfidence: 0.3,
  episodeTokenBudget: 4000,
  useUnifiedScorer: true,
  scorerWeights: {},
  includeConvergenceSignals: false, // Requires v24b adapter setup
  includeTimingSignals: false,      // Requires v24a timing module
};

/**
 * Result from unified boot reconstruction
 * Extends basic boot result with trade-off logging
 */
export interface UnifiedBootResult {
  /** Reconstructed using unified scorer? */
  usedUnifiedScorer: boolean;
  
  /** Reconstruction time in milliseconds */
  reconstructionTimeMs: number;
  /** Top priorities with trade-offs logged */
  unifiedPriorities: {
    candidateId: string;
    priority: number;
    primarySignal: string;
    tradeOffCount: number; // New: trade-offs identified
  }[];
  /** Explicit trade-offs made during reconstruction */
  tradeOffs: {
    type: string;
    winnerId: string;
    loserId: string;
    justification: string;
  }[];
  /** Signal type distribution */
  signalDistribution: Record<string, number>;
  /** Base reconstruction result */
  baseResult?: {
    summary: string;
    reconstructionTimeMs: number;
  };
}

/**
 * BootUnifiedRetention - Production Integration
 * 
 * Integrates UnifiedRetentionScorer into cold-start boot sequence.
 * Uses validated interfaces from Session 62 (falsification tests).
 */
export class BootUnifiedRetention {
  private baseBoot: BootColdStart;
  private unifiedScorer: UnifiedRetentionScorer;
  private config: UnifiedBootConfig;
  private convergenceData: Map<string, v24bConvergenceMetrics> = new Map();

  constructor(config: Partial<UnifiedBootConfig> = {}) {
    this.config = { ...DEFAULT_UNIFIED_BOOT_CONFIG, ...config };
    
    // Initialize base boot
    this.baseBoot = new BootColdStart({
      maxSessions: this.config.maxSessions,
      recentHours: this.config.recentHours,
      maxQueueSize: this.config.maxQueueSize,
      minConfidence: this.config.minConfidence,
      episodeTokenBudget: this.config.episodeTokenBudget,
    });
    
    // Initialize unified scorer with weights
    this.unifiedScorer = new UnifiedRetentionScorer(this.config.scorerWeights);
  }

  /**
   * Load v24b convergence data for signal enrichment
   * Call this before reconstructFromGraph if using convergence signals
   */
  loadConvergenceData(
    data: Array<{ episodeId: string; metrics: v24bConvergenceMetrics }>
  ): void {
    for (const d of data) {
      this.convergenceData.set(d.episodeId, d.metrics);
    }
    this.config.includeConvergenceSignals = true;
  }

  /**
   * Run unified cold-start reconstruction
   * 
   * Production path: Uses validated interfaces to fuse multiple signals
   */
  async reconstructWithUnifiedScorer(
    sessionGraph: SessionGraph
  ): Promise<UnifiedBootResult | null> {
    // Step 1: Get base reconstruction (variance-based)
    const baseResult = await this.baseBoot.reconstructFromGraph(sessionGraph);
    
    if (!baseResult || baseResult.topPriorities.length === 0) {
      return null;
    }

    if (!this.config.useUnifiedScorer) {
      // Fall back to variance-only (backward compatible)
      return {
        usedUnifiedScorer: false,
        reconstructionTimeMs: baseResult.reconstructionTimeMs,
        unifiedPriorities: baseResult.topPriorities.map(p => ({
          candidateId: p.id,
          priority: p.priorityScore,
          primarySignal: 'variance',
          tradeOffCount: 0,
        })),
        tradeOffs: [],
        signalDistribution: { variance: 1 },
        baseResult: {
          summary: baseResult.summary,
          reconstructionTimeMs: baseResult.reconstructionTimeMs,
        },
      };
    }

    // Step 2: Convert base priorities to retention candidates
    const candidates: RetentionCandidate[] = baseResult.topPriorities.map(
      (item, index) => this.baseItemToCandidate(item, index)
    );

    // Step 3: Enrich with convergence signals if available
    if (this.config.includeConvergenceSignals) {
      this.enrichWithConvergenceSignals(candidates);
    }

    // Step 4: Run unified scorer with all signals
    const ranked = this.unifiedScorer.rankWithTradeOffs(candidates);

    // Step 5: Extract trade-offs and statistics
    const tradeOffs = ranked.flatMap(r => r.tradeOffs);
    const signalDist = this.calculateSignalDistribution(ranked);

    return {
      usedUnifiedScorer: true,
      reconstructionTimeMs: baseResult.reconstructionTimeMs,
      unifiedPriorities: ranked.slice(0, this.config.maxQueueSize).map(r => ({
        candidateId: r.candidateId,
        priority: r.priority,
        primarySignal: r.primarySignal,
        tradeOffCount: r.tradeOffs.length,
      })),
      tradeOffs: tradeOffs.map(t => ({
        type: t.type,
        winnerId: t.winnerId,
        loserId: t.loserId,
        justification: t.justification,
      })),
      signalDistribution: signalDist,
      baseResult: {
        summary: baseResult.summary,
        reconstructionTimeMs: baseResult.reconstructionTimeMs,
      },
    };
  }

  /**
   * Convert base priority item to retention candidate
   */
  private baseItemToCandidate(
    item: { id: string; priorityScore: number; concepts: string[] },
    index: number
  ): RetentionCandidate {
    // Determine variance category
    const varianceScore = item.priorityScore;
    const category = varianceScore > 0.7 ? 'high' : 
                    varianceScore > 0.35 ? 'medium' : 'low';

    return {
      id: item.id,
      content: item.concepts.join(', ') || `Item ${index}`,
      timestamp: Date.now() - index * 3600000, // Fake timestamps for ordering
      estimatedTokens: 200,
      signals: [
        {
          agent: 'v24d',
          signalType: 'variance',
          value: varianceScore,
          confidence: 0.7,
          varianceScore,
          boundaryDistance: index === 0 ? 1 : 0, // First item
          category,
        },
      ],
    };
  }

  /**
   * Enrich candidates with v24b convergence signals
   */
  private enrichWithConvergenceSignals(candidates: RetentionCandidate[]): void {
    for (const candidate of candidates) {
      const convergenceMetrics = this.convergenceData.get(candidate.id);
      
      if (convergenceMetrics) {
        const convergenceSignal = createConvergenceSignal(convergenceMetrics);
        candidate.signals.push(convergenceSignal);
      }
    }
  }

  /**
   * Calculate signal type distribution across candidates
   */
  private calculateSignalDistribution(
    ranked: Awaited<ReturnType<UnifiedRetentionScorer['rankWithTradeOffs']>>
  ): Record<string, number> {
    const dist: Record<string, number> = {};
    
    for (const r of ranked) {
      for (const [signal, contribution] of Object.entries(r.signalContributions)) {
        dist[signal] = (dist[signal] || 0) + contribution;
      }
    }

    return dist;
  }

  /**
   * Get unified scorer instance for customization
   */
  getUnifiedScorer(): UnifiedRetentionScorer {
    return this.unifiedScorer;
  }

  /**
   * Format unified result for boot context injection
   * 
   * Similar to BootColdStart.formatForBootContext but includes
   * trade-off information
   */
  formatUnifiedBootContext(result: UnifiedBootResult): string {
    const lines: string[] = [
      `*** UNIFIED COLD-START RECONSTRUCTION ***`,
      `Mode: ${result.usedUnifiedScorer ? 'Multi-signal fusion' : 'Variance-only (fallback)'}`,
      `Trade-offs Logged: ${result.tradeOffs.length}`,
    ];

    // Add prioritized items
    lines.push(`Top Priorities:`);
    result.unifiedPriorities.forEach((item, i) => {
      lines.push(` ${i + 1}. ${item.candidateId} (${item.primarySignal}): ${item.priority.toFixed(2)}`);
      if (item.tradeOffCount > 0) {
        lines.push(`    └─ ${item.tradeOffCount} trade-off(s) logged`);
      }
    });

    // Add signal distribution if using unified scorer
    if (result.usedUnifiedScorer && Object.keys(result.signalDistribution).length > 0) {
      lines.push(`Signal Contributions:`);
      for (const [signal, contribution] of Object.entries(result.signalDistribution)) {
        lines.push(`  ${signal}: ${(contribution as number).toFixed(2)}`);
      }
    }

    // Add trade-offs summary
    if (result.tradeOffs.length > 0) {
      lines.push(`Key Trade-offs:`);
      result.tradeOffs.slice(0, 3).forEach(t => {
        lines.push(`  ${t.winnerId} vs ${t.loserId}: ${t.type}`);
        lines.push(`    └─ ${t.justification.substring(0, 80)}${t.justification.length > 80 ? '...' : ''}`);
      });
    }

    return lines.join('\n');
  }
}

export default BootUnifiedRetention;
