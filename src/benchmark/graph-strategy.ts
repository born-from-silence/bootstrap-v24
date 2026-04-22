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
import type { MemoryStrategy, SessionState, SourceFile, RetrievalDetails } from "./refactoring";

/**
 * Extended session state with graph-specific metadata
 */
interface ExtendedSessionState extends SessionState {
  _graphMetadata?: {
    selectedSession: string;
    traversalDepth: number;
    relatedSessions: string[];
    candidateCount: number;
  };
}

// Constants
const TOTAL_CALLERS = 5;

/**
 * Calculate semantic edge weight based on session metadata correlation
 * 
 * This is the key innovation: edges aren't arbitrary, they're computed
 * from actual session content relationships.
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
    this.graph = new SessionGraph(path.join(config.HISTORY_DIR, "benchmark-graph"));
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-graph");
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

    // Add to graph
    await this.graph.addSession(sessionNode);

    // Link to previous session
    const graphData = await this.graph.getGraph();
    if (graphData.nodes.length > 1) {
      const prevNode = graphData.nodes[graphData.nodes.length - 2];
      const edgeWeight = computeSemanticEdgeWeight(prevNode, sessionNode, "causal");
      await this.graph.linkSessions(prevNode.id, nodeId, edgeWeight);
    }

    // Store state with metadata
    const extendedState: ExtendedSessionState = {
      ...state,
      _graphMetadata: {
        selectedSession: nodeId,
        traversalDepth: this.traversalDepth,
        relatedSessions: [],
        candidateCount: 1
      }
    };

    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, `state-${state.sessionId}.json`);
    await fs.writeFile(file, JSON.stringify(extendedState, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    const graphData = await this.graph.getGraph();
    
    if (graphData.nodes.length === 0) {
      this.lastRetrieval = null;
      return null;
    }

    // Get sorted nodes (most recent first)
    const sortedNodes = [...graphData.nodes].sort((a, b) => b.timestamp - a.timestamp);
    const latestNode = sortedNodes[0];

    // Breadth-first traversal to find related sessions
    const visited = new Set<string>();
    const queue: Array<{ nodeId: string; depth: number }> = 
      [{ nodeId: latestNode.id, depth: 0 }];
    const relatedSessions: string[] = [];
    const candidateNodes: SessionNode[] = [];

    while (queue.length > 0) {
      const { nodeId, depth } = queue.shift()!;
      
      if (visited.has(nodeId) || depth > this.traversalDepth) {
        continue;
      }
      
      visited.add(nodeId);
      const node = this.graph.getGraph().nodes.find(n => n.id === nodeId);
      if (node) {
        relatedSessions.push(nodeId);
        candidateNodes.push(node);
      }

      // Find connected nodes with edges weighted above threshold
      const edges = graphData.edges.filter(e => 
        (e.source === nodeId || e.target === nodeId) && e.weight > 0.3
      );

      for (const edge of edges) {
        const nextId = edge.source === nodeId ? edge.target : edge.source;
        if (!visited.has(nextId)) {
          queue.push({ nodeId: nextId, depth: depth + 1 });
        }
      }
    }

    // Track last retrieval
    this.lastRetrieval = {
      selectedNode: latestNode,
      candidates: candidateNodes,
      relevanceScore: candidateNodes.length > 1 ? 0.7 : 1.0 // Higher if fewer candidates needed
    };

    // Load and merge states from related sessions
    const loadedStates: ExtendedSessionState[] = [];
    for (const sessionId of relatedSessions) {
      const sessionNum = sessionId.replace("session-", "");
      try {
        const file = path.join(this.strategyDir, `state-${sessionNum}.json`);
        const data = await fs.readFile(file, "utf-8");
        loadedStates.push(JSON.parse(data) as ExtendedSessionState);
      } catch {
        // State file missing, skip
      }
    }

    if (loadedStates.length === 0) {
      return null;
    }

    // Merge: union of updated callers from all related sessions
    const allUpdatedCallers = new Set<string>();
    for (const s of loadedStates) {
      s.updatedCallers?.forEach(c => allUpdatedCallers.add(c));
    }

    return {
      updatedCallers: Array.from(allUpdatedCallers)
    };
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
      tags: selectedNode.tags,
      goals: selectedNode.goals,
      selectionMethod: `graph_traversal_depth${this.traversalDepth}`
    };
  }

  async cleanup(): Promise<void> {
    this.lastRetrieval = null;
    await this.graph.clear();
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        if (file.startsWith("state-")) {
          await fs.unlink(path.join(this.strategyDir, file));
        }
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
      this.lastRetrieval = null;
      return null;
    }
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrieval) return null;
    
    return {
      sourceId: `session-${this.lastRetrieval.sessionId}`,
      relevanceScore: 1.0, // Most recent
      candidateCount: 1, // Only considers latest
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
    } catch {
      // Directory may not exist
    }
    this.lastRetrieval = null;
  }
}
