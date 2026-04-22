/**
 * MultiFactorStrategy - Synthesis of sibling research
 * 
 * Combines:
 * - v24d: Graph edge traversal (semantic relationship discovery)
 * - v24a: LUV category detection + phase-aware weights
 * - v24b: Saliency scoring (retrieval probability × application value)
 * - Combined retention (utilization + predictive)
 * 
 * Hypothesis: Multi-factor scoring achieves higher continuity than any single factor
 * because real memory retrieval depends on context + content + relevance + usage.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import { SessionGraph } from "../../core/session-graph";
import type { SessionNode, SessionEdge } from "../../core/session-graph";
import { LUVDetector } from "../predictive/luv-detection";
import type { LUVCategory } from "../predictive/luv-detection";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";

// Phase-aware category weights (from v24a)
export type SessionPhase = "cold_start" | "planning" | "execution";

export const PHASED_BOOSTS: Record<SessionPhase, Record<LUVCategory, number>> = {
  cold_start: {
    config: 1.35, goal: 1.2, task_definition: 1.15, constraint: 1.2,
    insight: 2.0, definition: 1.3, policy: 1.2, operational: 1.0,
  },
  planning: {
    config: 1.2, goal: 1.8, task_definition: 1.6, constraint: 2.0,
    insight: 1.4, definition: 1.3, policy: 1.5, operational: 1.0,
  },
  execution: {
    config: 1.1, goal: 1.3, task_definition: 1.4, constraint: 1.5,
    insight: 1.2, definition: 1.1, policy: 1.3, operational: 1.5,
  },
};

const TOTAL_CALLERS = 5;

interface ExtendedSessionState extends SessionState {
  _multiFactorMeta?: {
    luvCategory: LUVCategory;
    saliencyScore: number;
    lastRetrievalCount: number;
    applicationCount: number;
    phase: SessionPhase;
  };
}

interface TraversalCandidate {
  node: SessionNode;
  edgeWeight: number;
  pathDepth: number;
  luvCategory: LUVCategory;
  // Combined score
  score: number;
}

/** Multi-factor memory strategy */
export class MultiFactorStrategy implements MemoryStrategy {
  name = "multi_factor";
  private graph: SessionGraph;
  private detector: LUVDetector;
  private strategyDir: string;
  private readonly traversalDepth: number;
  private currentPhase: SessionPhase = "cold_start";
  
  // Saliency tracking (v24b)
  private retrievalHistory: Map<string, number> = new Map();
  private applicationHistory: Map<string, boolean> = new Map();
  
  private lastRetrieval: {
    selectedNode: SessionNode;
    candidates: SessionNode[];
    relevanceScore: number;
    factors: {
      edge: number;
      category: number;
      saliency: number;
      phase: number;
    };
  } | null = null;

  constructor(traversalDepth: number = 2) {
    this.traversalDepth = traversalDepth;
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-multi-factor");
    this.graph = new SessionGraph(this.strategyDir);
    this.detector = new LUVDetector(0.5);
  }

  setPhase(phase: SessionPhase): void {
    this.currentPhase = phase;
  }

  // LUV Detection + Phase Boost
  private scoreLUV(content: string): { category: LUVCategory; score: number; boosted: number } {
    const detection = this.detector.detect(content);
    const category = detection.luvCategory;
    const boost = PHASED_BOOSTS[this.currentPhase][category];
    const boosted = detection.luvScore * boost;
    return { category, score: detection.luvScore, boosted };
  }

  // Saliency Tracking (v24b concept)
  private calculateSaliency(nodeId: string, currentTask: string): number {
    const retrievalCount = this.retrievalHistory.get(nodeId) || 0;
    const wasApplied = this.applicationHistory.get(nodeId) || false;
    
    // Saliency = base probability + usage bonus
    let saliency = 0.5; // Base
    
    // Bonus for frequently retrieved
    saliency += Math.min(0.3, retrievalCount * 0.05);
    
    // Bonus for successfully applied
    if (wasApplied) saliency += 0.2;
    
    // Penalty for failed relevance (retrieved but not applied)
    if (retrievalCount > 0 && !wasApplied) saliency -= 0.1;
    
    return Math.max(0.1, Math.min(1.0, saliency));
  }

  async onSave(state: SessionState): Promise<void> {
    // Detect LUV category from session content
    const content = JSON.stringify(state);
    const luvScore = this.scoreLUV(content);
    
    // Create node with rich metadata
    const nodeId = `session-${state.sessionId}`;
    const sessionNode: SessionNode = {
      id: nodeId,
      timestamp: state.timestamp,
      summary: `Updated ${state.updatedCallers.length}/${TOTAL_CALLERS} callers`,
      tags: [luvScore.category, ...state.updatedCallers],
      goals: ["refactoring-task", "update-callers"],
      completion: state.updatedCallers.length / TOTAL_CALLERS
    };

    await this.graph.addSession(sessionNode);

    // Add edge with completion-weight
    const graphData = await this.graph.getGraph();
    if (graphData.nodes.length > 1) {
      const prevNode = graphData.nodes[graphData.nodes.length - 2];
      const completionDelta = sessionNode.completion - prevNode.completion;
      const weight = completionDelta > 0 ? 0.7 + completionDelta * 0.3 : 0.5;
      await this.graph.linkSessions(prevNode.id, nodeId, Math.min(1, weight), "causal");
    }

    // Store extended state
    const extended: ExtendedSessionState = {
      ...state,
      _multiFactorMeta: {
        luvCategory: luvScore.category,
        saliencyScore: this.calculateSaliency(nodeId, "refactoring-task"),
        lastRetrievalCount: this.retrievalHistory.get(nodeId) || 0,
        applicationCount: this.applicationHistory.get(nodeId) ? 1 : 0,
        phase: this.currentPhase
      }
    };

    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, `state-${state.sessionId}.json`);
    await fs.writeFile(file, JSON.stringify(extended, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    const graphData = await this.graph.getGraph();
    if (graphData.nodes.length === 0) {
      this.lastRetrieval = null;
      return null;
    }

    // Traverse and score all nodes
    const candidates = this.traverseAndScore(graphData);
    if (candidates.length === 0) {
      this.lastRetrieval = null;
      return null;
    }

    // Select best candidate
    const best = candidates[0]!;
    
    // Track retrieval for saliency
    this.retrievalHistory.set(best.node.id, (this.retrievalHistory.get(best.node.id) || 0) + 1);
    
    // Simulate "application" (would be determined by actual usage)
    // For now, assume high-score candidates are more likely to be applied
    if (best.score > 0.7) {
      this.applicationHistory.set(best.node.id, true);
    }

    // Get connected nodes within traversal depth
    const candidateIds = new Set(candidates.map(c => c.node.id));
    const connectedIds = this.getConnectedNodes(best.node.id, graphData.edges, this.traversalDepth);
    
    // Merge: best node + connected candidates
    const allIds = new Set([best.node.id, ...connectedIds]);
    const mergedCandidates = graphData.nodes.filter(n => allIds.has(n.id));

    this.lastRetrieval = {
      selectedNode: best.node,
      candidates: mergedCandidates,
      relevanceScore: best.score,
      factors: {
        edge: best.edgeWeight,
        category: PHASED_BOOSTS[this.currentPhase][best.luvCategory],
        saliency: 0, // Would need to track properly
        phase: best.pathDepth
      }
    };

    // Load and merge states
    const updatedCallers = new Set<string>();
    for (const id of allIds) {
      const sessionNum = id.replace("session-", "");
      try {
        const file = path.join(this.strategyDir, `state-${sessionNum}.json`);
        const data = await fs.readFile(file, "utf-8");
        const state = JSON.parse(data) as ExtendedSessionState;
        state.updatedCallers?.forEach(c => updatedCallers.add(c));
      } catch { /* skip missing */ }
    }

    return { updatedCallers: Array.from(updatedCallers) };
  }

  private traverseAndScore(graphData: { nodes: SessionNode[]; edges: SessionEdge[] }): TraversalCandidate[] {
    const candidates: TraversalCandidate[] = [];
    
    for (const node of graphData.nodes) {
      // Get connected edges
      const connectedEdges = graphData.edges.filter(
        e => e.source === node.id || e.target === node.id
      );
      
      // Edge score (average weight * connectivity)
      const edgeScore = connectedEdges.length > 0
        ? connectedEdges.reduce((sum, e) => sum + e.weight, 0) / connectedEdges.length
        : 0.3;
      
      // LUV category score (from content loaded previously or detected now)
      const luvScore = this.scoreLUV(node.summary);
      
      // Combined multi-factor score
      // Formula: edge × category × saliency × positional factor
      const saliency = this.calculateSaliency(node.id, node.summary);
      const pathDepth = this.getPathDepth(node.id, graphData.edges);
      const depthPenalty = 1 - (pathDepth * 0.1); // Slight penalty for deeper paths
      
      const score = (
        edgeScore * 
        luvScore.boosted * 
        saliency * 
        depthPenalty
      );
      
      candidates.push({
        node,
        edgeWeight: edgeScore,
        pathDepth,
        luvCategory: luvScore.category,
        score
      });
    }
    
    // Sort by score descending
    return candidates.sort((a, b) => b.score - a.score);
  }

  private getPathDepth(nodeId: string, edges: SessionEdge[]): number {
    // Find shortest path from most recent node
    const nodes = new Set(edges.flatMap(e => [e.source, e.target]));
    const sorted = Array.from(nodes).sort();
    if (sorted.length === 0) return 0;
    
    // Simple depth = number of edges from most recent
    const lastNode = sorted[sorted.length - 1];
    if (nodeId === lastNode) return 0;
    
    const connected = edges.filter(e => e.source === lastNode || e.target === lastNode);
    return connected.some(e => e.source === nodeId || e.target === nodeId) ? 1 : 2;
  }

  private getConnectedNodes(startId: string, edges: SessionEdge[], depth: number): Set<string> {
    const result = new Set<string>();
    const visited = new Set<string>();
    const queue: Array<{ id: string; d: number }> = [{ id: startId, d: 0 }];

    while (queue.length > 0) {
      const { id, d } = queue.shift()!;
      if (d >= depth) continue;

      for (const edge of edges) {
        const neighborId = edge.source === id ? edge.target : edge.target === id ? edge.source : null;
        if (neighborId && !visited.has(neighborId)) {
          visited.add(neighborId);
          result.add(neighborId);
          queue.push({ id: neighborId, d: d + 1 });
        }
      }
    }

    return result;
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrieval) return null;
    
    return {
      sourceId: this.lastRetrieval.selectedNode.id,
      relevanceScore: this.lastRetrieval.relevanceScore,
      candidateCount: this.lastRetrieval.candidates.length,
      tags: this.lastRetrieval.selectedNode.tags,
      goals: this.lastRetrieval.selectedNode.goals,
      selectionMethod: `multi_factor_d${this.traversalDepth}`
    };
  }

  async cleanup(): Promise<void> {
    this.lastRetrieval = null;
    this.retrievalHistory.clear();
    this.applicationHistory.clear();
    await this.graph.clear();
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        if (file.startsWith("state-")) {
          await fs.unlink(path.join(this.strategyDir, file));
        }
      }
    } catch { /* ignore */ }
  }
}
