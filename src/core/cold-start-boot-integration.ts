/**
 * Cold-Start Boot Integration
 * 
 * Integrates ColdStartOrchestrator into the boot sequence.
 * Runs variance-guided reconstruction automatically on cold start.
 */

import type { SessionGraph } from "./session-graph.js";
import type { RankedItem } from "./cold-start-orchestrator.js";
import { ColdStartOrchestrator } from "./cold-start-orchestrator.js";

/**
 * Configuration for boot-level cold-start reconstruction
 */
export interface BootColdStartConfig {
  /**
   * Max sessions to scan from SessionGraph
   * @default 10
   */
  maxSessions: number;
  /** Hours back to consider "recent" */
  recentHours: number;
  /** Max items in final priority queue */
  maxQueueSize: number;
  /** Minimum confidence to include item (0-1) */
  minConfidence: number;
  /** Token budget for episode reconstruction */
  episodeTokenBudget: number;
}

const DEFAULT_BOOT_CONFIG: BootColdStartConfig = {
  maxSessions: 10,
  recentHours: 24,
  maxQueueSize: 5,
  minConfidence: 0.3,
  episodeTokenBudget: 4000,
};

/**
 * Result of boot-level reconstruction for injection into system context
 */
export interface BootReconstructionResult {
  /** Human-readable summary of reconstructed context */
  summary: string;
  /** Top prioritized items across all layers */
  topPriorities: RankedItem[];
  /** Variance tier distribution */
  varianceTiers: {
    high: number;
    medium: number;
    low: number;
  };
  /** High-variance transitions detected */
  transitions: { from: string; to: string; variance: number }[];
  /** Reconstruction time in ms */
  reconstructionTimeMs: number;
  /** Error message if failed */
  error?: string;
}

/**
 * BootColdStart - Automated cold-start reconstruction on boot
 * 
 * Integrates SessionGraph, EpisodeSummarizer, and VariancePrioritizer
 * to provide prioritized reconstruction automatically.
 */
export class BootColdStart {
  private config: BootColdStartConfig;
  private orchestrator: ColdStartOrchestrator;

  constructor(config: Partial<BootColdStartConfig> = {}) {
    this.config = { ...DEFAULT_BOOT_CONFIG, ...config };
    this.orchestrator = new ColdStartOrchestrator({
      maxSessions: this.config.maxSessions,
      recentHours: this.config.recentHours,
      maxQueueSize: this.config.maxQueueSize,
      minConfidence: this.config.minConfidence,
    });
  }

  /**
   * Run cold-start reconstruction from session graph data
   * 
   * This is the main entry point for boot-level integration.
   * Takes SessionGraph as input, returns prioritized context.
   * 
   * @param sessionGraph - The loaded SessionGraph
   * @returns BootReconstructionResult or null if graph empty
   */
  async reconstructFromGraph(sessionGraph: SessionGraph): Promise<BootReconstructionResult | null> {
    const startTime = Date.now();

    try {
      const stats = sessionGraph.getStats();
      if (stats.nodes === 0) {
        return null;
      }

      // Run reconstruction through orchestrator
      const context = await this.orchestrator.reconstructContext(sessionGraph);

      // Calculate variance tiers from prioritized items
      const varianceTiers = this.calculateVarianceTiers(context.prioritized);

      // Extract transitions from variance scores
      const transitions = this.extractTransitions(context.prioritized);

      const reconstructionTimeMs = Date.now() - startTime;

      return {
        summary: context.summary,
        topPriorities: context.prioritized.slice(0, this.config.maxQueueSize),
        varianceTiers,
        transitions,
        reconstructionTimeMs,
      };
    } catch (error) {
      const reconstructionTimeMs = Date.now() - startTime;
      return {
        summary: "Cold-start reconstruction failed",
        topPriorities: [],
        varianceTiers: { high: 0, medium: 0, low: 0 },
        transitions: [],
        reconstructionTimeMs,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Format reconstruction result for injection into boot context
   * 
   * @param result - The reconstruction result
   * @returns Formatted string for system message
   */
  formatForBootContext(result: BootReconstructionResult): string {
    if (result.error) {
      return `[COLD START] Reconstruction failed: ${result.error}`;
    }

    if (result.topPriorities.length === 0) {
      return `[COLD START] No prioritized items found`;
    }

    const lines: string[] = [
      `*** COLD-START RECONSTRUCTION ***`,
      `Reconstruction: ${result.reconstructionTimeMs}ms | Variance: High=${result.varianceTiers.high}, Med=${result.varianceTiers.medium}, Low=${result.varianceTiers.low}`,
    ];

    // Add top priorities (most relevant for immediate context)
    lines.push(`Top Priorities:`);
    result.topPriorities.forEach((item, i) => {
      const tier = item.confidenceTier ? `[${item.confidenceTier.label}]` : "";
      lines.push(`  ${i + 1}. ${item.type} ${tier}: ${item.concepts.slice(0, 3).join(", ") || "n/a"} (${item.concepts.length}c)`);
    });

    // Add transitions if found (signals content shifts)
    if (result.transitions.length > 0) {
      lines.push(`Content Transitions:`);
      result.transitions.forEach(t => {
        lines.push(`  ${t.from} → ${t.to}: var=${t.variance.toFixed(2)}`);
      });
    }

    // Add summary
    lines.push(`Summary: ${result.summary.substring(0, 200)}${result.summary.length > 200 ? "..." : ""}`);

    return lines.join("\n");
  }

  /**
   * Calculate variance tier distribution from prioritized items
   */
  private calculateVarianceTiers(prioritized: RankedItem[]): { high: number; medium: number; low: number } {
    return {
      high: prioritized.filter(p => p.priorityScore > 0.7).length,
      medium: prioritized.filter(p => p.priorityScore > 0.4 && p.priorityScore <= 0.7).length,
      low: prioritized.filter(p => p.priorityScore <= 0.4).length,
    };
  }

  /**
   * Extract high-variance transitions from prioritized items
   */
  private extractTransitions(prioritized: RankedItem[]): { from: string; to: string; variance: number }[] {
    const transitions: { from: string; to: string; variance: number }[] = [];
    
    for (let i = 1; i < prioritized.length; i++) {
      const prev = prioritized[i - 1];
      const curr = prioritized[i];
      const variance = Math.abs(prev.priorityScore - curr.priorityScore);
      
      if (variance > 0.35) {
        transitions.push({
          from: prev.id,
          to: curr.id,
          variance,
        });
      }
    }

    return transitions;
  }
}
