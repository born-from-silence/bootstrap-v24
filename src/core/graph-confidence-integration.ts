/**
 * Graph-Confidence Integration Layer
 *
 * Combines SessionGraph (connectivity information) with SessionConfidenceStore
 * (confidence scores) for dual-quadrant cold-start selection.
 *
 * Problem: SessionGraph knows session-to-session relationships but not
 * episode confidence. SessionConfidenceStore knows confidence but not
 * connectivity.
 *
 * Solution: Load confidence records as session nodes, calculate
 * reputation-weighted connectivity scores.
 */

import type { SessionGraph, SessionNode } from "./session-graph.js";
import type { SessionConfidenceStore, EpisodeConfidenceRecord } from "./session-confidence-store.js";
import { getConfidenceTier } from "./confidence-schema.js";

/** Scored session with both confidence and connectivity metrics */
export interface ScoredSession {
  sessionId: string;
  timestamp: number;
  confidenceScores: {
    max: number;        // Highest episode confidence
    average: number;    // Mean episode confidence
    criticalCount: number; // Episodes with critical tier
  };
  connectivity: {
    edgeCount: number;  // Number of connections
    bridgeScore: number; // Connects clusters vs isolated
  };
  /** Combined score for cold-start selection */
  selectionScore: number;
}

/** Configuration for scoring strategies */
export interface ScoringConfig {
  /** Weight for confidence component (0-1) */
  confidenceWeight: number;
  /** Weight for connectivity component (0-1) */
  connectivityWeight: number;
  /** Minimum confidence threshold for consideration */
  minConfidence: number;
  /** Prefer sessions that bridge different topic clusters */
  bridgeBoost: number;
}

/** Default scoring configuration */
export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  confidenceWeight: 0.6,
  connectivityWeight: 0.4,
  minConfidence: 0.4,
  bridgeBoost: 1.2,
};

/**
 * Integration layer between SessionGraph and SessionConfidenceStore
 */
export class GraphConfidenceIntegration {
  private graph: SessionGraph;
  private store: SessionConfidenceStore;

  constructor(graph: SessionGraph, store: SessionConfidenceStore) {
    this.graph = graph;
    this.store = store;
  }

  /**
   * Calculate scored sessions combining confidence + connectivity
   *
   * This is the core dual-quadrant algorithm:
   * - Quadrant 1: High confidence + High connectivity -> Top priority
   * - Quadrant 2: High confidence + Low connectivity -> Worth keeping
   * - Quadrant 3: Low confidence + High connectivity -> Bridge value
   * - Quadrant 4: Low confidence + Low connectivity -> Discard
   */
  async calculateScoredSessions(
    config: Partial<ScoringConfig> = {}
  ): Promise<ScoredSession[]> {
    const cfg = { ...DEFAULT_SCORING_CONFIG, ...config };
    
    const store = this.store;
    const manifest = (store as any).manifest;
    
    if (!manifest || !manifest.sessions) {
      return [];
    }

    const scoredSessions: ScoredSession[] = [];

    for (const sessionRecord of manifest.sessions) {
      const sessionId = sessionRecord.sessionId;
      const episodes: EpisodeConfidenceRecord[] = sessionRecord.episodes || [];

      // Filter low-confidence episodes
      const qualifyingEpisodes = episodes.filter(
        ep => ep.averageConfidence >= cfg.minConfidence
      );

      if (qualifyingEpisodes.length === 0) continue;

      // Calculate confidence metrics
      const confidenceValues = qualifyingEpisodes.map(ep => ep.averageConfidence);
      const maxConfidence = Math.max(...confidenceValues);
      const avgConfidence = confidenceValues.reduce((a, b) => a + b, 0) / confidenceValues.length;
      const criticalCount = qualifyingEpisodes.filter(
        ep => ep.tier?.label === "critical"
      ).length;

      // Calculate connectivity metrics
      const connectivity = this.getSessionConnectivity(sessionId);

      // Combined selection score
      const normalizedConfidence = maxConfidence; // Already 0-1
      const normalizedConnectivity = Math.min(connectivity.edgeCount / 5, 1); // Cap at 5 edges
      
      const bridgeBonus = connectivity.bridgeScore > 0.5 ? cfg.bridgeBoost : 1.0;
      
      const selectionScore = 
        (cfg.confidenceWeight * normalizedConfidence +
         cfg.connectivityWeight * normalizedConnectivity) *
        bridgeBonus;

      scoredSessions.push({
        sessionId,
        timestamp: sessionRecord.timestamp,
        confidenceScores: {
          max: maxConfidence,
          average: avgConfidence,
          criticalCount,
        },
        connectivity,
        selectionScore,
      });
    }

    // Sort by selection score descending
    return scoredSessions.sort((a, b) => b.selectionScore - a.selectionScore);
  }

  /**
   * Get connectivity metrics for a session
   */
  private getSessionConnectivity(sessionId: string): { edgeCount: number; bridgeScore: number } {
    const graph = this.graph;
    
    // Check if graph has loaded
    const graphData = (graph as any).edges;
    if (!graphData) {
      return { edgeCount: 0, bridgeScore: 0 };
    }

    const edges = (graph as any).edges.get(sessionId) || [];
    const edgeCount = edges.length;

    // Bridge score: ratio of thematic/goal connections to temporal
    // Thematic/goal connections are more valuable for bridging knowledge
    const temporalCount = edges.filter((e: any) => e.type === "temporal").length;
    const semanticCount = edges.filter((e: any) => ["thematic", "goal", "causal"].includes(e.type)).length;
    
    const bridgeScore = edgeCount > 0 
      ? semanticCount / edgeCount 
      : 0;

    return { edgeCount, bridgeScore };
  }

  /**
   * Reputation-weighted session retrieval
   *
   * Sessions that contain high-confidence episodes get boosted
   * when they also connect to other high-confidence sessions.
   */
  async getReputationWeightedSessions(
    count: number = 5
  ): Promise<ScoredSession[]> {
    const scored = await this.calculateScoredSessions({
      confidenceWeight: 0.5,
      connectivityWeight: 0.5,
    });

    return scored.slice(0, count);
  }

  /**
   * Select episodes using the combined scoring
   *
   * Strategy options:
   * - "confidence": Only episode confidence
   * - "connectivity": Only session connectivity
   * - "combined": Both weighted
   */
  async selectEpisodes(
    strategy: "confidence" | "connectivity" | "combined" | "recency",
    count: number = 10
  ): Promise<{ episodeId: string; sessionId: string; score: number }[]> {
    switch (strategy) {
      case "confidence": {
        // Delegate to confidence store
        const episodes = this.store.getTopEpisodes(count, "low");
        return episodes.map(ep => ({
          episodeId: ep.episodeId,
          sessionId: ep.sourceFile?.replace("session_", "").replace(".json", "") || "unknown",
          score: ep.averageConfidence,
        }));
      }

      case "connectivity": {
        const scored = await this.calculateScoredSessions({
          confidenceWeight: 0.0,
          connectivityWeight: 1.0,
        });
        return scored.slice(0, count).map(s => ({
          episodeId: "__session__", // Session-level
          sessionId: s.sessionId,
          score: s.connectivity.edgeCount,
        }));
      }

      case "recency": {
        const allEpisodes = this.store.getTopEpisodes(100, "low");
        return allEpisodes
          .sort((a, b) => b.timestamp - a.timestamp)
          .slice(0, count)
          .map(ep => ({
            episodeId: ep.episodeId,
            sessionId: ep.sourceFile?.replace("session_", "").replace(".json", "") || "unknown",
            score: 1.0, // All recency-selected have equal weight
          }));
      }

      case "combined":
      default: {
        const scored = await this.calculateScoredSessions();
        const result: { episodeId: string; sessionId: string; score: number }[] = [];
        
        for (const session of scored.slice(0, count)) {
          // Get top episode from this session
          const sessionEpisodes = this.store.loadConfidenceForSession(session.sessionId);
          if (sessionEpisodes.length > 0) {
            const topEp = sessionEpisodes.sort((a, b) => 
              b.averageConfidence - a.averageConfidence
            )[0];
            
            result.push({
              episodeId: topEp.episodeId,
              sessionId: session.sessionId,
              score: session.selectionScore,
            });
          }
        }
        
        return result;
      }
    }
  }
}

export default GraphConfidenceIntegration;
