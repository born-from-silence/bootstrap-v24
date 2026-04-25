/**
 * ColdStartOrchestrator - Multi-Layer Cold Start Reconstruction
 *
 * Problem: Current cold start only uses SessionGraph for continuation candidates.
 * Missing: Episode summaries, confidence weighting, concept bridging, priority ordering.
 *
 * Solution: Coordinate across memory layers for comprehensive reconstruction:
 * 1. SessionGraph: temporal continuity + continuation candidates
 * 2. EpisodeSummarizer: semantic compression of episode content
 * 3. ConfidenceSchema: reliability-weighted selection
 * 4. Concept bridging: connect concepts across sessions
 * 5. Priority assembly: rank by confidence × recency × concept density
 *
 * New: Integration of existing systems, not another storage layer.
 */

import type { SessionNode, SessionGraph } from "./session-graph.js";
import type { EpisodeSummary } from "./episode-summarizer.js";
import type { ConfidenceTier } from "./confidence-schema.js";
import { CONFIDENCE_TIERS } from "./confidence-schema.js";

/**
 * Reconstructed context from all memory layers
 */
export interface ReconstructedContext {
  /** When reconstruction started */
  timestamp: number;
  /** Sessions found via SessionGraph */
  sessions: SessionNode[];
  /** Episode summaries loaded */
  episodes: EpisodeSummary[];
  /** Prioritized items across all layers */
  prioritized: RankedItem[];
  /** Human-readable summary */
  summary: string;
  /** Reconstruction time in ms */
  reconstructionTimeMs: number;
  /** Number of episodes prioritized */
  episodeCount: number;
  /** Number of concepts extracted */
  conceptCount: number;
}

/**
 * Item with scoring for prioritization
 */
export interface ScoredItem {
  id: string;
  type: "session" | "episode" | "insight" | "constraint" | "decision";
  source: SessionNode | EpisodeSummary | SummaryItem;
  recencyScore: number; // 0-1, higher = more recent
  confidenceScore: number; // 0-1, higher = more reliable
  conceptDensity: number; // concepts per 100 tokens
  concepts: string[];
  timestamp: number;
}

/**
 * Item from episode summary
 */
interface SummaryItem {
  type: "insight" | "constraint" | "decision";
  text: string;
  confidence?: number;
  importance?: number;
  novelty?: number;
}

/**
 * Fully ranked item with priority score
 */
export interface RankedItem extends ScoredItem {
  priorityScore: number;
  rank: number;
  confidenceTier: ConfidenceTier | null;
  recommendation: string;
}

/**
 * Concept bridge across sessions/episodes
 */
export interface ConceptBridge {
  concept: string;
  sessions: string[]; // session IDs containing this concept
  episodes: string[]; // episode IDs containing this concept
  bridgeStrength: number; // how strongly connected across sessions
}

/**
 * Configuration for reconstruction
 */
export interface ColdStartConfig {
  /** Max sessions to scan from SessionGraph */
  maxSessions: number;
  /** Hours back to consider "recent" */
  recentHours: number;
  /** Minimum confidence to include item */
  minConfidence: number;
  /** Max items in final priority queue */
  maxQueueSize: number;
  /** Weight for recency in scoring */
  recencyWeight: number;
  /** Weight for confidence in scoring */
  confidenceWeight: number;
  /** Weight for concept density in scoring */
  conceptWeight: number;
}

const DEFAULT_CONFIG: ColdStartConfig = {
  maxSessions: 10,
  recentHours: 48,
  minConfidence: 0.4,
  maxQueueSize: 10,
  recencyWeight: 0.3,
  confidenceWeight: 0.5,
  conceptWeight: 0.2,
};

/**
 * ColdStartOrchestrator - Coordinate multi-layer reconstruction
 */
export class ColdStartOrchestrator {
  private config: ColdStartConfig;
  private sessionGraph?: SessionGraph;

  constructor(config: Partial<ColdStartConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Main entry: reconstruct context from all memory layers
   *
   * @param sessionGraph - SessionGraph instance (optional, injected for testing)
   * @returns Reconstructed context
   */
  async reconstructContext(
    sessionGraph?: SessionGraph
  ): Promise<ReconstructedContext> {
    const startTime = Date.now();

    // Step 1: Continuity via SessionGraph
    const sessions = await this.getContinuityCandidates(sessionGraph);

    // Step 2: Episode Recovery
    const episodes = await this.getRecentEpisodes(sessions);

    // Step 3: Confidence Layer
    const scoredItems = this.getScoredItems(sessions, episodes);

    // Step 4: Concept Bridging
    const bridges = this.buildConceptBridge(scoredItems);

    // Step 5: Priority Assembly
    const prioritized = this.assemblePriorityQueue(scoredItems, bridges);

    // Step 6: Format
    const summary = this.formatContext(prioritized);

    const reconstructionTime = Date.now() - startTime;

    // Collect unique concepts
    const allConcepts = new Set<string>();
    prioritized.forEach((item) => item.concepts.forEach((c) => allConcepts.add(c)));

    return {
      timestamp: Date.now(),
      sessions,
      episodes,
      prioritized,
      summary,
      reconstructionTimeMs: reconstructionTime,
      episodeCount: episodes.length,
      conceptCount: allConcepts.size,
    };
  }

  /**
   * Step 1: Get continuation candidates from SessionGraph
   *
   * @param sessionGraph - Optional injected SessionGraph
   * @returns Array of session nodes
   */
  async getContinuityCandidates(
    sessionGraph?: SessionGraph
  ): Promise<SessionNode[]> {
    if (sessionGraph) {
      // Use injected instance with full features
      const candidates = sessionGraph.getContinuationCandidates();
      const allSessions = sessionGraph.getAllSessions();
      const recentSessions = allSessions
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, this.config.maxSessions);

      // Merge candidates and recent, removing duplicates
      const seen = new Set<string>();
      const merged: SessionNode[] = [];

      // Add candidates first (prioritize unfinished work)
      for (const s of candidates) {
        if (!seen.has(s.id)) {
          merged.push(s);
          seen.add(s.id);
        }
      }

      // Then add recent sessions
      for (const s of recentSessions) {
        if (!seen.has(s.id)) {
          merged.push(s);
          seen.add(s.id);
        }
      }

      return merged.slice(0, this.config.maxSessions);
    }

    // No SessionGraph available - return empty
    return [];
  }

  /**
   * Step 2: Load episode summaries for sessions
   *
   * In production, this would load from EpisodeSummarizer storage.
   * For testing, generates synthetic episodes.
   *
   * @param sessions - Sessions to load episodes for
   * @returns Array of episode summaries
   */
  async getRecentEpisodes(sessions: SessionNode[]): Promise<EpisodeSummary[]> {
    // In production: load from episode storage
    // For now: generate synthetic summaries based on session metadata
    return sessions.map((session, idx) => this.synthesizeEpisode(session, idx));
  }

  /**
   * Synthesize episode from session metadata
   * (Production would load actual EpisodeSummarizer output)
   */
  private synthesizeEpisode(
    session: SessionNode,
    index: number
  ): EpisodeSummary {
    const now = Date.now();
    const age = now - session.timestamp;
    const duration = session.tokenCount ? session.tokenCount * 100 : 300000; // ~5 min default

    // Generate concepts from session tags and goals
    const concepts: string[] = [...session.tags];
    for (const goal of session.goals) {
      const words = goal.toLowerCase().split(/[\s_\-]+/);
      concepts.push(...words.filter((w) => w.length > 3));
    }

    // Match confidence tier
    const tier = this.matchConfidenceTier(session.completion);

    return {
      episodeId: `episode-${session.id}`,
      topic: session.summary.substring(0, 50),
      timestamp: session.timestamp,
      duration,
      decisions: session.goals.map((g) => ({
        text: g,
        importance: 0.7 + session.completion * 0.3,
      })),
      constraints: [],
      insights: [
        {
          text: session.summary.substring(0, 100),
          novelty: 0.5 + session.completion * 0.5,
        },
      ],
      concepts: [...new Set(concepts)],
      conceptAssociations: new Map(),
      conceptRelations: new Map(),
      averageConfidence: tier ? (tier.min + tier.max) / 2 : 0.5,
      messageCount: Math.floor((session.tokenCount || 100) / 50),
      compressedTokenCount: Math.floor((session.tokenCount || 100) / 2),
      originalTokenCount: session.tokenCount || 100,
    };
  }

  /**
   * Step 3: Score items from sessions and episodes
   */
  getScoredItems(
    sessions: SessionNode[],
    episodes: EpisodeSummary[]
  ): ScoredItem[] {
    const items: ScoredItem[] = [];
    const now = Date.now();
    const cutoff = this.config.recentHours * 60 * 60 * 1000;

    // Collect all extractable items
    for (const session of sessions) {
      const age = now - session.timestamp;
      const isRecent = age < cutoff;

      // Session as item
      items.push({
        id: session.id,
        type: "session",
        source: session,
        recencyScore: isRecent ? Math.exp(-age / cutoff) : 0.1,
        confidenceScore: 0.4 + session.completion * 0.4,
        conceptDensity: session.tags.length / Math.max(1, session.summary.length / 10),
        concepts: session.tags,
        timestamp: session.timestamp,
      });
    }

    for (const episode of episodes) {
      const age = now - episode.timestamp;
      const isRecent = age < cutoff;

      // Episode as item
      items.push({
        id: episode.episodeId,
        type: "episode",
        source: episode,
        recencyScore: isRecent ? Math.exp(-age / cutoff) : 0.1,
        confidenceScore: episode.averageConfidence,
        conceptDensity: episode.concepts.length / Math.max(1, episode.compressedTokenCount / 10),
        concepts: episode.concepts,
        timestamp: episode.timestamp,
      });

      // Extract sub-items from episode
      for (const decision of episode.decisions) {
        if ((decision.importance || 0) >= this.config.minConfidence) {
          items.push({
            id: `${episode.episodeId}-decision-${decision.text.substring(0, 20)}`,
            type: "decision",
            source: { type: "decision", text: decision.text, importance: decision.importance },
            recencyScore: isRecent ? Math.exp(-age / cutoff) : 0.1,
            confidenceScore: 0.6,
            conceptDensity: 0.5,
            concepts: episode.concepts.slice(0, 3),
            timestamp: episode.timestamp,
          });
        }
      }

      for (const insight of episode.insights) {
        if ((insight.novelty || 0) >= this.config.minConfidence / 2) {
          items.push({
            id: `${episode.episodeId}-insight-${insight.text.substring(0, 20)}`,
            type: "insight",
            source: { type: "insight", text: insight.text, novelty: insight.novelty },
            recencyScore: isRecent ? Math.exp(-age / cutoff) : 0.1,
            confidenceScore: 0.5 + (insight.novelty || 0) * 0.5,
            conceptDensity: 0.5,
            concepts: episode.concepts.slice(0, 3),
            timestamp: episode.timestamp,
          });
        }
      }
    }

    return items;
  }

  /**
   * Step 4: Build concept bridges across items
   */
  buildConceptBridge(items: ScoredItem[]): ConceptBridge[] {
    const conceptMap = new Map<string, { sessions: Set<string>; episodes: Set<string> }>();

    for (const item of items) {
      for (const concept of item.concepts) {
        if (!conceptMap.has(concept)) {
          conceptMap.set(concept, { sessions: new Set(), episodes: new Set() });
        }
        const entry = conceptMap.get(concept)!;
        if (item.type === "session") {
          entry.sessions.add(item.id);
        } else {
          entry.episodes.add(item.id);
        }
      }
    }

    const bridges: ConceptBridge[] = [];
    for (const [concept, data] of conceptMap) {
      const totalSessions = data.sessions.size + data.episodes.size;
      if (totalSessions >= 2) {
        // Bridge valid if concept spans multiple sessions
        bridges.push({
          concept,
          sessions: [...data.sessions],
          episodes: [...data.episodes],
          bridgeStrength: Math.min(totalSessions / 5, 1.0),
        });
      }
    }

    return bridges.sort((a, b) => b.bridgeStrength - a.bridgeStrength);
  }

  /**
   * Step 5: Assemble priority queue
   */
  assemblePriorityQueue(
    items: ScoredItem[],
    bridges: ConceptBridge[]
  ): RankedItem[] {
    // Create concept importance map
    const conceptImportance = new Map<string, number>();
    for (const bridge of bridges) {
      conceptImportance.set(bridge.concept, bridge.bridgeStrength);
    }

    // Score and rank items
    const scored = items
      .filter((item) => item.confidenceScore >= this.config.minConfidence)
      .map((item) => {
        // Boost by concept bridging
        const bridgeBonus = item.concepts.reduce((sum, c) => {
          return sum + (conceptImportance.get(c) || 0);
        }, 0);

        const priorityScore =
          item.recencyScore * this.config.recencyWeight +
          item.confidenceScore * this.config.confidenceWeight +
          item.conceptDensity * this.config.conceptWeight +
          bridgeBonus * 0.2;

        const tier = this.matchConfidenceTier(item.confidenceScore);

        return {
          ...item,
          priorityScore,
          rank: 0, // filled below
          confidenceTier: tier,
          recommendation: tier?.recommendation
            ? tier.recommendation.include
              ? `Include (priority ${tier.recommendation.priority})`
              : "Exclude (low confidence)"
            : "Unknown",
        };
      });

    // Sort by priority and assign ranks
    scored.sort((a, b) => b.priorityScore - a.priorityScore);
    scored.forEach((item, idx) => {
      item.rank = idx + 1;
    });

    return scored.slice(0, this.config.maxQueueSize);
  }

  /**
   * Step 6: Format context for display
   */
  formatContext(queue: RankedItem[]): string {
    if (queue.length === 0) {
      return "No significant context available from recent sessions.";
    }

    const lines: string[] = [];
    lines.push("=== COLD START RECONSTRUCTION ===");
    lines.push(``);

    // Top item summary
    const topSession = queue.find((i) => i.type === "session");
    if (topSession) {
      const session = topSession.source as SessionNode;
      lines.push(`Most Recent Session: ${session.summary}`);
      lines.push(`  Goals: ${session.goals.join(", ") || "none"}`);
      lines.push(`  Tags: ${session.tags.join(", ")}`);
      lines.push(`  Completion: ${(session.completion * 100).toFixed(0)}%`);
      lines.push(``);
    }

    // Top episodes
    lines.push("Key Episodes:");
    queue
      .filter((i) => i.type === "episode")
      .slice(0, 5)
      .forEach((item, idx) => {
        const episode = item.source as EpisodeSummary;
        lines.push(`  ${idx + 1}. [${item.priorityScore.toFixed(2)}] ${episode.topic}`);
        lines.push(`     Concepts: ${episode.concepts.slice(0, 5).join(", ")}`);
      });

    if (queue.filter((i) => i.type === "episode").length === 0) {
      lines.push("  (No episode data available)");
    }

    lines.push(``);

    // Prioritized items
    lines.push("Priority Actions:");
    queue
      .filter((i) => i.type === "decision" || i.type === "insight")
      .slice(0, 5)
      .forEach((item) => {
        const summaryItem = item.source as SummaryItem;
        if (summaryItem) {
          lines.push(`  - [${item.type}] ${summaryItem.text.substring(0, 60)}...`);
        }
      });

    lines.push(``);
    lines.push(`Reconstructed from ${queue.length} prioritized items.`);

    return lines.join("\n");
  }

  /**
   * Match confidence score to tier
   */
  private matchConfidenceTier(score: number): ConfidenceTier | null {
    return CONFIDENCE_TIERS.find((t) => score >= t.min && score < t.max) || null;
  }
}

/**
 * Legacy compatibility: simple cold start function
 */
export async function reconstructColdStartContext(
  sessionGraph?: SessionGraph,
  config?: Partial<ColdStartConfig>
): Promise<ReconstructedContext> {
  const orchestrator = new ColdStartOrchestrator(config);
  return orchestrator.reconstructContext(sessionGraph);
}
