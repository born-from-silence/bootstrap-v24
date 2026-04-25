/**
 * Variance-Guided Cold Start Prioritization
 *
 * Extends Session 58 ColdStartOrchestrator with variance-based prioritization.
 *
 * Integrates findings:
 * - v24a S67: 0.35 threshold for episode boundaries
 * - v24c S20/21: Variance calculation between memories
 * - v24c S22/23: Variance pre-classification for learning
 *
 * New: Variance for prioritization (not just episode detection or learning)
 *
 * Hypothesis: High variance between sessions = important content shift = higher priority
 */

import type { SessionNode, SessionGraph } from "./session-graph.js";

/**
 * Configuration for variance-guided prioritization
 */
export interface VarianceConfig {
  /** Variance threshold for detecting content shifts (0.35 from v24a S67) */
  varianceThreshold: number;
  /** Weight for variance in priority scoring */
  varianceWeight: number;
  /** Max sessions to analyze for variance */
  varianceLookback: number;
  /** Whether to normalize variance scores */
  normalizeVariance: boolean;
}

/**
 * Session with variance information
 */
export interface SessionWithVariance extends SessionNode {
  varianceScore: number; // 0-1, higher = more shift from previous
  prevSessionId: string | null;
  varianceTier: "high" | "medium" | "low";
}

/**
 * Variance prioritization result
 */
export interface VariancePriorityResult {
  sessions: SessionWithVariance[];
  highVarianceCount: number;
  totalPairsAnalyzed: number;
  averageVariance: number;
  thresholds: {
    high: number;
    medium: number;
  };
}

const DEFAULT_CONFIG: VarianceConfig = {
  varianceThreshold: 0.35, // v24a S67 validated threshold
  varianceWeight: 0.25,    // Weight in combined scoring
  varianceLookback: 10,    // Analyze last 10 sessions
  normalizeVariance: true,
};

/**
 * VariancePrioritizer - Calculate and apply variance for prioritization
 *
 * Key finding from v24a S67:
 * - Across-episode variance: 0.323
 * - Within-episode variance: 0.107
 * - Ratio: 3.0x
 * - Best threshold: 0.35 (slightly adjusted from 0.3)
 */
export class VariancePrioritizer {
  private config: VarianceConfig;

  constructor(config: Partial<VarianceConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Calculate variance between two sessions
   *
   * Uses coverage variance (v24c S20) + concept overlap variance.
   *
   * @param sessionA - First session
   * @param sessionB - Second session
   * @returns Variance score (0-1)
   */
  calculateSessionVariance(
    sessionA: SessionNode,
    sessionB: SessionNode
  ): number {
    // Coverage variance - difference in coverage uniqueness
    // Fallback to completion-based proxy if coverage not available
    const coverageA = (sessionA as any).coverageUniqueness ??
      sessionA.completion * 0.8 + 0.2;
    const coverageB = (sessionB as any).coverageUniqueness ??
      sessionB.completion * 0.8 + 0.2;
    const coverageVariance = Math.abs(coverageA - coverageB);

    // Concept overlap variance - Jaccard distance
    const conceptsA = new Set(sessionA.tags.map(t => t.toLowerCase()));
    const conceptsB = new Set(sessionB.tags.map(t => t.toLowerCase()));

    const intersection = new Set(
      [...conceptsA].filter(c => conceptsB.has(c))
    );
    const union = new Set([...conceptsA, ...conceptsB]);
    const jaccardDistance = union.size === 0
      ? 0
      : 1 - (intersection.size / union.size);

    // Goal variance - do goals overlap?
    const sharedGoals = sessionA.goals.filter(
      g => sessionB.goals.some(g2 =>
        g.toLowerCase().includes(g2.toLowerCase()) ||
        g2.toLowerCase().includes(g.toLowerCase())
      )
    ).length;
    const goalVariance = 1 - Math.min(
      sharedGoals / Math.max(sessionA.goals.length, sessionB.goals.length, 1),
      1
    );

    // Combined variance (weighted average)
    // Coverage most important (v24c finding), then concepts, then goals
    const totalVariance =
      coverageVariance * 0.5 +
      jaccardDistance * 0.35 +
      goalVariance * 0.15;

    return Math.min(totalVariance, 1.0);
  }

  /**
   * Analyze sessions and calculate pairwise variance
   *
   * @param sessions - Sessions to analyze (sorted by timestamp, newest first)
   * @returns Sessions with variance information
   */
  analyzeSessionVariance(
    sessions: SessionNode[]
  ): SessionWithVariance[] {
    if (sessions.length < 2) {
      // Single session - no variance
      return sessions.map(s => ({
        ...s,
        varianceScore: 0,
        prevSessionId: null,
        varianceTier: "low",
      }));
    }

    // Sort by timestamp descending (newest first)
    const sorted = [...sessions].sort((a, b) => b.timestamp - a.timestamp);
    const limit = Math.min(sorted.length, this.config.varianceLookback);
    const analyze = sorted.slice(0, limit);

    const result: SessionWithVariance[] = [];
    const variances: number[] = [];

    // Calculate variance for each session (vs previous)
    for (let i = 0; i < analyze.length; i++) {
      const current = analyze[i];
      const previous = i < analyze.length - 1 ? analyze[i + 1] : null;

      let varianceScore = 0;
      if (previous) {
        varianceScore = this.calculateSessionVariance(current, previous);
      }

      variances.push(varianceScore);

      // Classify by tier
      const tier: "high" | "medium" | "low" =
        varianceScore >= this.config.varianceThreshold ? "high" :
        varianceScore >= this.config.varianceThreshold * 0.5 ? "medium" :
        "low";

      result.push({
        ...current,
        varianceScore,
        prevSessionId: previous?.id ?? null,
        varianceTier: tier,
      });
    }

    return result;
  }

  /**
   * Get prioritized sessions with variance boost
   *
   * @param sessions - Sessions to prioritize
   * @returns Sessions with variance information
   */
  prioritizeWithVariance(
    sessions: SessionNode[]
  ): VariancePriorityResult {
    const sessionsWithVariance = this.analyzeSessionVariance(sessions);

    // Calculate statistics
    const highVarianceCount = sessionsWithVariance.filter(
      s => s.varianceTier === "high"
    ).length;

    const totalPairsAnalyzed = sessionsWithVariance.filter(
      s => s.prevSessionId !== null
    ).length;

    const averageVariance = totalPairsAnalyzed > 0
      ? sessionsWithVariance
        .filter(s => s.prevSessionId !== null)
        .reduce((sum, s) => sum + s.varianceScore, 0) / totalPairsAnalyzed
      : 0;

    return {
      sessions: sessionsWithVariance,
      highVarianceCount,
      totalPairsAnalyzed,
      averageVariance,
      thresholds: {
        high: this.config.varianceThreshold,
        medium: this.config.varianceThreshold * 0.5,
      },
    };
  }

  /**
   * Calculate variance-boosted priority score
   *
   * @param basePriority - Base priority score (0-1, e.g. from Session 58)
   * @param varianceScore - Variance score (0-1)
   * @returns Boosted priority
   */
  applyVarianceBoost(
    basePriority: number,
    varianceScore: number
  ): number {
    // High variance gets bonus, low variance gets penalty
    const varianceBonus = (varianceScore - 0.3) * this.config.varianceWeight * 2;

    const boosted = basePriority + varianceBonus;
    return Math.min(Math.max(boosted, 0), 1); // Clamp to 0-1
  }

  /**
   * Integration helper: boost Session 58 scored items
   *
   * @param sessionsWithVariance - Sessions analyzed for variance
   * @param scoredItems - Items scored by Session 58
   * @returns New priority scores with variance boost
   */
  boostSession58Priorities(
    sessionsWithVariance: SessionWithVariance[],
    scoredItems: Array<{ id: string; priorityScore: number; type: string }>
  ): Map<string, number> {
    const boostedScores = new Map<string, number>();

    // Create variance lookup by session
    const varianceBySession = new Map<string, number>();
    sessionsWithVariance.forEach(s => {
      varianceBySession.set(s.id, s.varianceScore);
    });

    for (const item of scoredItems) {
      let varianceScore = 0;

      // Lookup variance by session ID (for session-type items)
      if (item.type === "session") {
        varianceScore = varianceBySession.get(item.id) ?? 0;
      } else if (item.type === "episode" && item.id.includes("session-")) {
        // Extract session ID from episode ID
        const sessionIdMatch = item.id.match(/session-([^-]+)/);
        if (sessionIdMatch) {
          varianceScore = varianceBySession.get(sessionIdMatch[1]) ?? 0;
        }
      }

      const boosted = this.applyVarianceBoost(
        item.priorityScore / 100, // Normalize if needed
        varianceScore
      );

      boostedScores.set(item.id, boosted);
    }

    return boostedScores;
  }

  /**
   * Get high-variance sessions for special attention
   *
   * @param result - Variance analysis result
   * @returns Sessions with high variance
   */
  getHighVarianceSessions(
    result: VariancePriorityResult
  ): SessionWithVariance[] {
    return result.sessions
      .filter(s => s.varianceTier === "high")
      .sort((a, b) => b.varianceScore - a.varianceScore);
  }

  /**
   * Generate variance summary for display
   *
   * @param result - Variance analysis result
   * @returns Human-readable summary
   */
  formatVarianceSummary(result: VariancePriorityResult): string {
    const lines: string[] = [];
    lines.push("=== VARIANCE ANALYSIS ===");
    lines.push("");
    lines.push(`Sessions analyzed: ${result.sessions.length}`);
    lines.push(`Pairs analyzed: ${result.totalPairsAnalyzed}`);
    lines.push(`Average variance: ${result.averageVariance.toFixed(3)}`);
    lines.push(`High variance sessions (>${result.thresholds.high.toFixed(2)}): ${result.highVarianceCount}`);
    lines.push("");

    if (result.highVarianceCount > 0) {
      lines.push("High Variance (Episode Boundaries):");
      const high = this.getHighVarianceSessions(result);
      high.slice(0, 5).forEach((s, idx) => {
        lines.push(`  ${idx + 1}. [${s.varianceScore.toFixed(3)}] ${s.summary.substring(0, 50)}...`);
      });
    }

    lines.push("");
    lines.push("Variance Tiers:");
    const tiers = result.sessions.reduce((acc, s) => {
      acc[s.varianceTier] = (acc[s.varianceTier] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    Object.entries(tiers).forEach(([tier, count]) => {
      lines.push(`  ${tier}: ${count}`);
    });

    return lines.join("\n");
  }
}

/**
 * Quick integration: calculate variance for sessions
 *
 * @param sessions - Sessions to analyze
 * @param config - Optional variance configuration
 * @returns Variance analysis result
 */
export function analyzeVariance(
  sessions: SessionNode[],
  config?: Partial<VarianceConfig>
): VariancePriorityResult {
  const prioritizer = new VariancePrioritizer(config);
  return prioritizer.prioritizeWithVariance(sessions);
}
