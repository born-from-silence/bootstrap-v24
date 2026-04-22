/**
 * Graph-Based Memory Strategy for Task Continuation Benchmark
 * 
 * This implements the "graph" condition in the unified benchmark.
 * Key innovation: Semantic edge weighting based on session metadata correlation.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { SessionGraph } from "../core/session-graph";
import type { SessionNode } from "../core/session-graph";
import { config } from "../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "./refactoring";

// Constants
const TOTAL_CALLERS = 5;

/**
 * Calculate semantic edge weight based on session metadata correlation
 */
function computeSemanticEdgeWeight(
  source: SessionNode,
  target: SessionNode,
  edgeType: "temporal" | "thematic" | "goal" | "causal"
): number {
  let weight = 0;

  // Tag overlap (Jaccard)
  const sourceTags = new Set(source.tags.map(t => t.toLowerCase()));
  const targetTags = new Set(target.tags.map(t => t.toLowerCase()));
  const intersection = new Set([...sourceTags].filter(x => targetTags.has(x)));
  const union = new Set([...sourceTags, ...targetTags]);
  const tagOverlap = intersection.size / Math.max(union.size, 1);

  // Goal overlap (Jaccard)
  const sourceGoals = new Set(source.goals.map(g => g.toLowerCase()));
  const targetGoals = new Set(target.goals.map(g => g.toLowerCase()));
  const goalIntersection = new Set([...sourceGoals].filter(x => targetGoals.has(x)));
  const goalUnion = new Set([...sourceGoals, ...targetGoals]);
  const goalOverlap = goalIntersection.size / Math.max(goalUnion.size, 1);

  // Completion continuity
  const completionDelta = target.completion - source.completion;
  const continuationBonus = completionDelta > 0 ? 0.3 : 0;

  // Temporal decay (24-hour half-life)
  const hourDelta = (target.timestamp - source.timestamp) / (1000 * 60 * 60);
  const temporalDecay = Math.exp(-hourDelta / 24);

  switch (edgeType) {
    case "temporal":
      weight = (tagOverlap * 0.4) + (temporalDecay * 0.6);
      break;
    case "thematic":
      weight = tagOverlap * 0.8 + temporalDecay * 0.2;
      break;
    case "goal":
      weight = goalOverlap * 0.7 + continuationBonus * 0.3;
      break;
    case "causal":
      weight = completionDelta > 0 ? 0.5 + completionDelta * 0.5 : 0;
      break;
  }

  return Math.min(1, Math.max(0.1, weight));
}

let graphStrategyCounter = 0;

/**
 * Graph-based memory strategy with semantic edge weighting
 */
export class GraphStrategy implements MemoryStrategy {
  name = "graph";
  private graph: SessionGraph;
  private strategyDir: string;
  private readonly traversalDepth: number;
  private lastRetrieval: {
    selectedNode: SessionNode;
    candidates: SessionNode[];
    relevanceScore: number;
  } | null = null;

  constructor(traversalDepth: number = 1) {
    this.traversalDepth = traversalDepth;
    this.name = traversalDepth > 1 ? `graph_d${traversalDepth}` : "graph";
    const suffix = ++graphStrategyCounter;
    this.strategyDir = path.join(config.HISTORY_DIR, `benchmark-graph-${suffix}`);
    this.graph = new SessionGraph(this.strategyDir);
  }

  async onSave(state: SessionState): Promise<void> {
    // Create session node from state
    const nodeId = `session-${state.sessionId}`;
    const sessionNode: SessionNode = {
      id: nodeId,
      timestamp: state.timestamp,
      summary: `Updated ${state.updatedCallers.length}/${TOTAL_CALLERS} callers`,
      tags: [...state.updatedCallers, "refactoring", "task"],
      goals: ["rename-function", "update-callers"],
      completion: state.updatedCallers.length / TOTAL_CALLERS
    };

    await this.graph.addSession(sessionNode);

    // Link to previous session - get graph data
    const graphData = await this.graph.getGraph();
    const otherNodes = graphData.nodes.filter((n: SessionNode) => n.id !== nodeId);
    if (otherNodes.length > 0) {
      const prevNode = otherNodes[otherNodes.length - 1];
      const edgeWeight = computeSemanticEdgeWeight(prevNode, sessionNode, "causal");
      await this.graph.linkSessions(prevNode.id, nodeId, edgeWeight);
    }

    // Store full state
    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, `state-${state.sessionId}.json`);
    await fs.writeFile(file, JSON.stringify(state, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    // Get all nodes from the graph
    const graphData = await this.graph.getGraph();
    
    if (graphData.nodes.length === 0) {
      this.lastRetrieval = null;
      return null;
    }

    // Sort by timestamp (most recent first)
    const sortedNodes = [...graphData.nodes].sort((a: SessionNode, b: SessionNode) => b.timestamp - a.timestamp);
    
    // Simple strategy: pick the most recent
    const targetSession = sortedNodes[0];
    const candidates = sortedNodes;

    // Track retrieval
    this.lastRetrieval = {
      selectedNode: targetSession,
      candidates,
      relevanceScore: 1.0
    };

    // Load state for target session
    const sessionNum = targetSession.id.replace("session-", "");
    try {
      const file = path.join(this.strategyDir, `state-${sessionNum}.json`);
      const data = await fs.readFile(file, "utf-8");
      const state = JSON.parse(data) as SessionState;
      return { updatedCallers: state.updatedCallers };
    } catch {
      return { updatedCallers: [] };
    }
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrieval) {
      return null;
    }

    const { selectedNode, candidates, relevanceScore } = this.lastRetrieval;

    return {
      sourceId: selectedNode.id,
      relevanceScore,
      candidateCount: candidates.length,
      tags: selectedNode.tags.slice(0, 5),
      goals: selectedNode.goals.slice(0, 3),
      selectionMethod: `graph_recent_depth${this.traversalDepth}`
    };
  }

  async cleanup(): Promise<void> {
    this.lastRetrieval = null;
    await this.graph.clear();
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        await fs.unlink(path.join(this.strategyDir, file));
      }
    } catch {
      // Directory may not exist
    }
  }
}

/**
 * Raw strategy - direct JSON persistence (baseline)
 */
export class RawStrategy implements MemoryStrategy {
  name = "raw";
  private strategyDir: string;
  private lastRetrieval: SessionState | null = null;

  constructor() {
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-raw");
  }

  async onSave(state: SessionState): Promise<void> {
    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, `state-${state.sessionId}.json`);
    await fs.writeFile(file, JSON.stringify(state, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const files = await fs.readdir(this.strategyDir);
      const stateFiles = files
        .filter(f => f.startsWith("state-"))
        .sort((a, b) => {
          const aNum = parseInt(a.replace("state-", "").replace(".json", ""));
          const bNum = parseInt(b.replace("state-", "").replace(".json", ""));
          return bNum - aNum;
        });

      if (stateFiles.length === 0) return null;

      const latestFile = path.join(this.strategyDir, stateFiles[0]);
      const data = await fs.readFile(latestFile, "utf-8");
      const state = JSON.parse(data) as SessionState;
      this.lastRetrieval = state;
      return { updatedCallers: state.updatedCallers };
    } catch {
      return null;
    }
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrieval) return null;
    
    return {
      sourceId: `session-${this.lastRetrieval.sessionId}`,
      relevanceScore: 1.0,
      candidateCount: 1,
      tags: ["raw-storage"],
      goals: [],
      selectionMethod: "raw_recent"
    };
  }

  async cleanup(): Promise<void> {
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        await fs.unlink(path.join(this.strategyDir, file));
      }
    } catch {}
    this.lastRetrieval = null;
  }
}
