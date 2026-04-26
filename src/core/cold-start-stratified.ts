/**
 * Stratified Cold Start - Lazy Integration Pattern
 * 
 * Problem: Current boot loads SessionGraph synchronously. Episode reconstruction
 * adds overhead. We need a pattern that loads layers on-demand.
 * 
 * Solution: Stratified loading where each layer can initialize independently:
 * - Layer 1: SessionGraph (fast, always loaded)
 * - Layer 2: Confidence-weighted episodes (medium, on-demand)
 * - Layer 3: Variance analysis (heavy, async)
 */

import type { SessionGraph, SessionNode } from "./session-graph.js";
import type { ReconstructedContext, RankedItem } from "./cold-start-orchestrator.js";
import type { ConfidenceTier } from "./confidence-schema.js";

/**
 * Configuration for stratified cold start
 */
export interface StratifiedConfig {
  /** Enable/disable each layer */
  layers: {
    sessionGraph: boolean;    // Layer 1: Always fast
    confidenceScoring: boolean; // Layer 2: Medium weight
    varianceAnalysis: boolean; // Layer 3: Heavy analysis
    episodeReconstruction: boolean; // Layer 4: Summarization
  };
  /** Time budget per layer in ms */
  budgets: {
    sessionGraph: number;
    confidenceScoring: number;
    varianceAnalysis: number;
    episodeReconstruction: number;
  };
  /** Fast mode: skip heavy layers */
  fastMode: boolean;
}

const DEFAULT_STRATIFIED_CONFIG: StratifiedConfig = {
  layers: {
    sessionGraph: true,
    confidenceScoring: true,
    varianceAnalysis: false, // Disabled by default for speed
    episodeReconstruction: false, // Disabled by default for speed
  },
  budgets: {
    sessionGraph: 100,    // 100ms
    confidenceScoring: 500, // 500ms
    varianceAnalysis: 1000, // 1s
    episodeReconstruction: 2000, // 2s
  },
  fastMode: true,
};

/**
 * Result from stratified initialization
 */
export interface StratifiedResult {
  layer: string;
  data: unknown;
  timeMs: number;
  success: boolean;
  fallback?: boolean;
}

/**
 * Stratified context builder
 */
export class StratifiedColdStart {
  private config: StratifiedConfig;
  private results: StratifiedResult[] = [];

  constructor(config: Partial<StratifiedConfig> = {}) {
    this.config = { ...DEFAULT_STRATIFIED_CONFIG, ...config };
  }

  /**
   * Run stratified cold start loading
   * 
   * Returns as soon as minimum viable context is ready,
   * continues loading heavy layers in background.
   */
  async load(graph: SessionGraph): Promise<{
    context: string;
    isComplete: boolean;
    layersReady: string[];
    results: StratifiedResult[];
  }> {
    const startTime = Date.now();
    this.results = [];
    const layersReady: string[] = [];

    // Layer 1: SessionGraph (fast, synchronous)
    if (this.config.layers.sessionGraph) {
      const result = this.loadSessionGraph(graph);
      this.results.push(result);
      if (result.success) layersReady.push("sessionGraph");
    }

    // Layer 2: Confidence Scoring (medium)
    if (this.config.layers.confidenceScoring && !this.config.fastMode) {
      const result = await this.loadConfidenceScoring(graph);
      this.results.push(result);
      if (result.success) layersReady.push("confidenceScoring");
    }

    // In fastMode: Only layer 1
    const isComplete = this.config.fastMode 
      ? layersReady.length >= 1 
      : this.config.layers.confidenceScoring 
        ? layersReady.includes("confidenceScoring")
        : true;

    // Build context from completed layers
    const context = this.buildContext();

    return {
      context,
      isComplete,
      layersReady,
      results: this.results,
    };
  }

  /**
   * Load Layer 1: SessionGraph (always succeeds or throws)
   */
  private loadSessionGraph(graph: SessionGraph): StratifiedResult {
    const start = Date.now();
    try {
      const stats = graph.getStats();
      const candidates = graph.getContinuationCandidates();
      const sessions = graph.getAllSessions().slice(0, 5);

      const data = {
        nodes: stats.nodes,
        candidates: candidates.length,
        sessions: sessions.map(s => ({ id: s.id, summary: s.summary })),
      };

      return {
        layer: "sessionGraph",
        data,
        timeMs: Date.now() - start,
        success: true,
      };
    } catch (error) {
      return {
        layer: "sessionGraph",
        data: null,
        timeMs: Date.now() - start,
        success: false,
      };
    }
  }

  /**
   * Load Layer 2: Confidence scoring (async)
   */
  private async loadConfidenceScoring(graph: SessionGraph): Promise<StratifiedResult> {
    const start = Date.now();
    
    // Timeout protection
    const timeout = new Promise<StratifiedResult>((resolve) => {
      setTimeout(() => {
        resolve({
          layer: "confidenceScoring",
          data: null,
          timeMs: this.config.budgets.confidenceScoring,
          success: false,
          fallback: true,
        });
      }, this.config.budgets.confidenceScoring);
    });

    const task = (async () => {
      try {
        const sessions = graph.getAllSessions();
        
        // Simple confidence scoring
        const scored = sessions.slice(0, 10).map(s => {
          const completion = (s as any).completion || 0.5;
          const recency = Math.max(0, 1 - (Date.now() - Date.now()) / (24 * 3600000));
          
          return {
            id: s.id,
            confidence: completion * 0.7 + recency * 0.3,
          };
        });

        return {
          layer: "confidenceScoring",
          data: { scoredSessions: scored },
          timeMs: Date.now() - start,
          success: true,
        };
      } catch (error) {
        return {
          layer: "confidenceScoring",
          data: null,
          timeMs: Date.now() - start,
          success: false,
        };
      }
    })();

    return Promise.race([task, timeout]);
  }

  /**
   * Build boot context from loaded layers
   */
  private buildContext(): string {
    const sessionResult = this.results.find(r => r.layer === "sessionGraph");
    const confidenceResult = this.results.find(r => r.layer === "confidenceScoring");

    const lines: string[] = [];

    if (sessionResult?.success) {
      const data = sessionResult.data as any;
      lines.push(`*** PREVIOUS SESSION CONTEXT ***`);
      lines.push(`Sessions in Graph: ${data.nodes}`);
      lines.push(`Continuation Candidates: ${data.candidates}`);
      if (data.sessions.length > 0) {
        lines.push(`Recent Sessions:`);
        data.sessions.forEach((s: any, i: number) => {
          lines.push(`  ${i + 1}. ${s.summary.substring(0, 60)}...`);
        });
      }
    }

    if (confidenceResult?.success) {
      const data = confidenceResult.data as any;
      lines.push(`Confident Sessions: ${data.scoredSessions.length}`);
    }

    if (this.config.fastMode) {
      lines.push(`[Fast Mode: Heavy analysis skipped]`);
    }

    return lines.join("\n") || "[No session context available]";
  }

  /**
   * Get loading statistics
   */
  getStats(): {
    totalTimeMs: number;
    successCount: number;
    failedCount: number;
  } {
    return {
      totalTimeMs: this.results.reduce((sum, r) => sum + r.timeMs, 0),
      successCount: this.results.filter(r => r.success).length,
      failedCount: this.results.filter(r => !r.success).length,
    };
  }
}

export default StratifiedColdStart;
