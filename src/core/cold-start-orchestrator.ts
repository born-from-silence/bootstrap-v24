/**
 * Cold Start Recovery Orchestrator
 * 
 * Coordinates across memory layers to reconstruct context on cold start.
 * 
 * Pipeline:
 * 1. Episode Discovery → What was the last work?
 * 2. Decision Recovery → What insights/capsules matter?
 * 3. Concept Bridging → How do episodes relate to insights?
 * 4. Priority Foraging → Where should I look first?
 * 5. Context Assembly → Format for consumption
 */

import type { SemanticBridgeIntegration } from "./semantic-bridge-integration";

// ============================================================================
// Types (from sibling modules - will be imported for real integration)
// ============================================================================

export interface EpisodeSummary {
  episodeId: string;
  topic: string;
  timestamp: number;
  duration: number;
  decisions: Array<{
    text: string;
    importance: number;
    reasoning?: string;
  }>;
  constraints: Array<{
    text: string;
    type: "technical" | "resource" | "time";
  }>;
  insights: Array<{
    text: string;
    novelty: number;
  }>;
  concepts: string[];
  conceptAssociations: Map<string, string[]>;
  messageCount: number;
  compressedTokenCount: number;
  originalTokenCount: number;
}

export interface Insight {
  id: string;
  content: string;
  timestamp: number;
  confidence: number;
  tags: string[];
  source?: string;
}

export interface MemoryPatch {
  id: string;
  messages: Array<{
    role: string;
    content: string;
    timestamp: number;
  }>;
  tokenCount: number;
  lastActive: number;
  episode?: string;
  concepts: Set<string>;
}

export interface ScoredPatch {
  patch: MemoryPatch;
  score: number;
  value: number;
  cost: number;
}

export interface ConceptBridge {
  source: string;
  target: string;
  relation: string;
  strength: number;
}

// ============================================================================
// Configuration
// ============================================================================

export interface ColdStartConfig {
  maxReconstructionTimeMs: number;
  maxEpisodes: number;
  maxInsights: number;
  maxPatches: number;
  semanticSpreadDepth: number;
  enableTiming: boolean;
}

export const DEFAULT_CONFIG: ColdStartConfig = {
  maxReconstructionTimeMs: 10000,
  maxEpisodes: 3,
  maxInsights: 5,
  maxPatches: 5,
  semanticSpreadDepth: 2,
  enableTiming: true,
};

// ============================================================================
// Recovery Context (Output)
// ============================================================================

export interface RecoveryContext {
  metadata: {
    recoveryTimeMs: number;
    sessionTimestamp: number;
    agentName: string;
    version: string;
  };
  episodeSnapshot: {
    latest: EpisodeSummary | null;
    recent: EpisodeSummary[];
    dominantConcepts: string[];
  };
  decisionTrail: {
    latest: Insight | null;
    recent: Insight[];
    keyDecisions: Insight[]; // confidence > 0.7
  };
  conceptBridge: {
    bridges: ConceptBridge[];
    connectedConcepts: string[];
    unconnectedConcepts: string[];
    bridgeCount: number;
  };
  priorityQueue: {
    patches: ScoredPatch[];
    recommendedFirst: ScoredPatch | null;
    totalExpectedValue: number;
  };
  completeness: number; // 0-1
}

// ============================================================================
// Plugin Interfaces (for mocking - will be real implementations)
// ============================================================================

export interface EpisodeProvider {
  getLatestEpisode(): Promise<EpisodeSummary | null>;
  getEpisodesByTimeRange(start: number, end: number): Promise<EpisodeSummary[]>;
  getDominantConcepts(episodeId: string): string[];
}

export interface InsightProvider {
  getRecentInsights(limit: number): Promise<Insight[]>;
  getInsightsByTags(tags: string[]): Promise<Insight[]>;
  getConfidenceScored(minConfidence: number): Promise<Insight[]>;
}

export interface PatchProvider {
  buildPriorityQueue(patches: MemoryPatch[], context: Partial<RecoveryContext>): ScoredPatch[];
  scorePatchByContext(patch: MemoryPatch, context: Partial<RecoveryContext>): number;
  getAvailablePatches(): MemoryPatch[];
}

// ============================================================================
// Cold Start Orchestrator
// ============================================================================

export class ColdStartOrchestrator {
  private config: ColdStartConfig;
  private bridge: SemanticBridgeIntegration;
  
  // Plugin providers (can be mocked for testing)
  private episodeProvider?: EpisodeProvider;
  private insightProvider?: InsightProvider;
  private patchProvider?: PatchProvider;

  constructor(
    bridge: SemanticBridgeIntegration,
    config: Partial<ColdStartConfig> = {},
    providers?: {
      episodeProvider?: EpisodeProvider;
      insightProvider?: InsightProvider;
      patchProvider?: PatchProvider;
    }
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.bridge = bridge;
    
    if (providers) {
      this.episodeProvider = providers.episodeProvider;
      this.insightProvider = providers.insightProvider;
      this.patchProvider = providers.patchProvider;
    }
  }

  /**
   * Main entry: reconstruct context on cold start
   */
  async recoverContext(agent: string, timestamp: number): Promise<RecoveryContext> {
    const startTime = Date.now();
    
    // Step 1: Episode Discovery
    const episodes = await this.discoverEpisodes(timestamp);
    
    // Step 2: Decision Recovery
    const insights = await this.recoverInsights();
    
    // Step 3: Concept Bridging
    const bridges = await this.bridgeConcepts(episodes, insights);
    
    // Step 4: Build partial context for foraging
    const partialContext: Partial<RecoveryContext> = {
      episodeSnapshot: {
        latest: episodes[0] || null,
        recent: episodes,
        dominantConcepts: this.extractDominantConcepts(episodes),
      },
      decisionTrail: {
        latest: insights[0] || null,
        recent: insights,
        keyDecisions: insights.filter(i => i.confidence > 0.7),
      },
      conceptBridge: {
        bridges,
        connectedConcepts: [...new Set(bridges.flatMap(b => [b.source, b.target]))],
        unconnectedConcepts: [],
        bridgeCount: bridges.length,
      },
    };
    
    // Step 5: Priority Foraging
    const queue = await this.buildPriorityQueue(partialContext);
    
    // Step 6: Calculate completeness
    const completeness = this.calculateCompleteness(partialContext);
    
    const recoveryTimeMs = Date.now() - startTime;
    
    return {
      metadata: {
        recoveryTimeMs,
        sessionTimestamp: timestamp,
        agentName: agent,
        version: "1.0.0",
      },
      episodeSnapshot: partialContext.episodeSnapshot!,
      decisionTrail: partialContext.decisionTrail!,
      conceptBridge: partialContext.conceptBridge!,
      priorityQueue: queue,
      completeness,
    };
  }

  /**
   * Step 2: Discover recent episodes
   */
  async discoverEpisodes(timestamp: number): Promise<EpisodeSummary[]> {
    if (!this.episodeProvider) {
      return this.mockEpisodes();
    }
    
    // Get last 2 hours of episodes
    const twoHoursAgo = timestamp - 2 * 60 * 60 * 1000;
    const episodes = await this.episodeProvider.getEpisodesByTimeRange(twoHoursAgo, timestamp);
    
    return episodes
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, this.config.maxEpisodes);
  }

  /**
   * Step 3: Recover recent insights/capsules
   */
  async recoverInsights(): Promise<Insight[]> {
    if (!this.insightProvider) {
      return this.mockInsights();
    }
    
    const insights = await this.insightProvider.getRecentInsights(this.config.maxInsights);
    return insights.sort((a, b) => b.timestamp - a.timestamp);
  }

  /**
   * Step 4: Bridge concepts across episodes and insights
   */
  async bridgeConcepts(
    episodes: EpisodeSummary[],
    insights: Insight[]
  ): Promise<ConceptBridge[]> {
    const bridges: ConceptBridge[] = [];
    const episodeConcepts = episodes.flatMap(e => e.concepts);
    const insightTags = insights.flatMap(i => i.tags);
    
    // Use semantic bridge to find connections
    for (const episode of episodes) {
      const queryConcepts = episode.concepts.slice(0, 5).join(" ");
      const activated = this.bridge.queryConcepts(queryConcepts);
      
      for (const [concept, strength] of activated.entries()) {
        if (strength > 0.3) {
          // Check if this concept connects to any insight tags
          for (const tag of insightTags) {
            if (tag.toLowerCase() === concept.toLowerCase()) {
              bridges.push({
                source: episode.episodeId,
                target: `insight:${tag}`,
                relation: "semantic-match",
                strength,
              });
            }
          }
        }
      }
    }
    
    return bridges.sort((a, b) => b.strength - a.strength);
  }

  /**
   * Step 5: Build priority queue using foraging logic
   */
  async buildPriorityQueue(context: Partial<RecoveryContext>): Promise<RecoveryContext['priorityQueue']> {
    if (!this.patchProvider) {
      return this.mockPriorityQueue();
    }
    
    const patches = this.patchProvider.getAvailablePatches();
    const scored = this.patchProvider.buildPriorityQueue(patches, context);
    
    const topPatches = scored.slice(0, this.config.maxPatches);
    const totalValue = topPatches.reduce((sum, p) => sum + p.value, 0);
    
    return {
      patches: topPatches,
      recommendedFirst: topPatches[0] || null,
      totalExpectedValue: totalValue,
    };
  }

  // ============================================================================
  // Utility Methods
  // ============================================================================

  /**
   * Format context for human-readable display
   */
  formatContextForDisplay(context: RecoveryContext): string {
    const lines: string[] = [];
    
    lines.push("# Cold Start Recovery");
    lines.push(`Reconstructed in ${context.metadata.recoveryTimeMs}ms`);
    lines.push(`Completeness: ${(context.completeness * 100).toFixed(0)}%`);
    lines.push("");
    
    if (context.episodeSnapshot.latest) {
      lines.push("## Last Episode");
      lines.push(`Topic: ${context.episodeSnapshot.latest.topic}`);
      lines.push(`Decisions: ${context.episodeSnapshot.latest.decisions.length}`);
      lines.push(`Insights: ${context.episodeSnapshot.latest.insights.length}`);
      lines.push("");
    }
    
    if (context.decisionTrail.latest) {
      lines.push("## Latest Insight");
      lines.push(context.decisionTrail.latest.content.slice(0, 200));
      lines.push("");
    }
    
    if (context.conceptBridge.bridges.length > 0) {
      lines.push("## Connected Concepts");
      lines.push(context.conceptBridge.connectedConcepts.slice(0, 10).join(", "));
      lines.push("");
    }
    
    if (context.priorityQueue.recommendedFirst) {
      lines.push("## Priority Patch");
      lines.push(`ID: ${context.priorityQueue.recommendedFirst.patch.id}`);
      lines.push(`Score: ${context.priorityQueue.recommendedFirst.score.toFixed(3)}`);
      lines.push(`Value/Cost: ${(context.priorityQueue.recommendedFirst.value / context.priorityQueue.recommendedFirst.cost).toFixed(3)}`);
    }
    
    return lines.join("\n");
  }

  /**
   * Estimate reconstruction completeness
   */
  estimateCompleteness(context: RecoveryContext): number {
    return context.completeness;
  }

  // ============================================================================
  // Private Helpers
  // ============================================================================

  private extractDominantConcepts(episodes: EpisodeSummary[]): string[] {
    const conceptFreq = new Map<string, number>();
    for (const ep of episodes) {
      for (const concept of ep.concepts) {
        conceptFreq.set(concept, (conceptFreq.get(concept) || 0) + 1);
      }
    }
    return Array.from(conceptFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([c]) => c);
  }

  private calculateCompleteness(context: Partial<RecoveryContext>): number {
    const scores: number[] = [];
    
    // Episode completeness (0-0.25)
    const ep = context.episodeSnapshot;
    if (ep?.latest) scores.push(0.15);
    if (ep?.recent && ep.recent.length >= 2) scores.push(0.10);
    
    // Insight completeness (0-0.25)
    const dt = context.decisionTrail;
    if (dt?.latest) scores.push(0.15);
    if (dt?.recent && dt.recent.length >= 3) scores.push(0.10);
    
    // Bridge completeness (0-0.25)
    const bridge = context.conceptBridge;
    if (bridge?.bridges && bridge.bridges.length > 0) scores.push(0.20);
    
    // Priority queue completeness (0-0.25)
    const pq = context.priorityQueue;
    if (pq?.patches && pq.patches.length > 0) scores.push(0.25);
    
    return scores.reduce((a, b) => a + b, 0);
  }

  // ============================================================================
  // Mock Implementations (for Phase 2 testing)
  // ============================================================================

  private mockEpisodes(): EpisodeSummary[] {
    return [{
      episodeId: "episode-1",
      topic: "Memory System Design",
      timestamp: Date.now() - 3600000,
      duration: 1800000,
      decisions: [{
        text: "Use spreading activation for concept retrieval",
        importance: 0.9,
        reasoning: "Keyword matching fails for vague queries",
      }],
      constraints: [],
      insights: [{
        text: "Semantic bridge improves recall by 40%",
        novelty: 0.8,
      }],
      concepts: ["memory", "retrieval", "spreading-activation", "semantic"],
      conceptAssociations: new Map([["memory", ["retrieval", "storage"]]]),
      messageCount: 42,
      compressedTokenCount: 150,
      originalTokenCount: 2000,
    }];
  }

  private mockInsights(): Insight[] {
    return [{
      id: "insight-1",
      content: "Episode summaries work best when combined with survival scoring",
      timestamp: Date.now() - 1800000,
      confidence: 0.85,
      tags: ["episodes", "survival"],
      source: "session-28",
    }, {
      id: "insight-2",
      content: "Spreading activation needs 3-hop depth for cross-topic retrieval",
      timestamp: Date.now() - 7200000,
      confidence: 0.75,
      tags: ["semantic", "activation"],
      source: "session-27",
    }];
  }

  private mockPriorityQueue(): RecoveryContext['priorityQueue'] {
    const mockPatch: MemoryPatch = {
      id: "session-28",
      messages: [],
      tokenCount: 5000,
      lastActive: Date.now() - 1800000,
      concepts: new Set(["memory", "integration"]),
    };
    
    return {
      patches: [{
        patch: mockPatch,
        score: 0.85,
        value: 42,
        cost: 5000,
      }],
      recommendedFirst: {
        patch: mockPatch,
        score: 0.85,
        value: 42,
        cost: 5000,
      },
      totalExpectedValue: 42,
    };
  }
}

export default ColdStartOrchestrator;
