/**
 * GraphStrategy (Fixed) - Edge-weighted session retrieval
 * 
 * The key insight: edges encode relevance. We should traverse them to find
 * candidates, then rank by edge-path weight, not by timestamp.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { SessionGraph } from "../../core/session-graph";
import type { SessionNode, SessionEdge } from "../../core/session-graph";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";

const TOTAL_CALLERS = 5;

interface ExtendedSessionState extends SessionState {
  _graphMetadata?: {
    selectedSession: string;
    traversalDepth: number;
    relatedSessions: string[];
    candidateCount: number;
  };
}

/**
 * Calculate semantic similarity between current task and session
 * Handles partial word matching (e.g., "authentication" matches "refactor-authentication")
 */
function calculateTaskRelevance(
  session: SessionNode,
  currentTask: string
): number {
  const taskLower = currentTask.toLowerCase();
  const taskWords = taskLower.split(/\s+/);
  
  let score = 0;
  
  // Tag overlap - check if any session tag is contained in task or vice versa
  for (const tag of session.tags) {
    const tagLower = tag.toLowerCase();
    // Direct match
    if (taskWords.includes(tagLower)) {
      score += 25;
    }
    // Partial match: tag contained in any task word
    for (const taskWord of taskWords) {
      if (taskWord.includes(tagLower) || tagLower.includes(taskWord)) {
        score += 15;
        break;
      }
    }
  }
  
  // Goal overlap - goals are hyphenated, split them
  for (const goal of session.goals) {
    const goalParts = goal.toLowerCase().split(/[-_\s]+/);
    for (const part of goalParts) {
      if (part.length < 3) continue; // Skip short parts
      // Direct match
      if (taskWords.includes(part)) {
        score += 20;
      }
      // Partial match
      for (const taskWord of taskWords) {
        if (taskWord.includes(part) || part.includes(taskWord)) {
          score += 12;
          break;
        }
      }
    }
  }
  
  // Summary relevance
  const summaryWords = session.summary.toLowerCase().split(/\s+/);
  for (const summaryWord of summaryWords) {
    if (summaryWord.length < 3) continue;
    for (const taskWord of taskWords) {
      if (taskWord.includes(summaryWord) || summaryWord.includes(taskWord)) {
        score += 5;
        break;
      }
    }
  }
  
  return Math.min(100, score) / 100;
}

export class GraphStrategy implements MemoryStrategy {
  name = "graph";
  private graph: SessionGraph;
  private strategyDir: string;
  private readonly traversalDepth: number;
  private currentTaskDescription: string = "";
  private lastRetrieval: {
    selectedNode: SessionNode;
    candidates: SessionNode[];
    relevanceScore: number;
    pathWeights: Map<string, number>;
  } | null = null;

  constructor(traversalDepth: number = 2) {
    this.traversalDepth = traversalDepth;
    this.name = traversalDepth > 1 ? `graph_d${traversalDepth}` : "graph";
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-graph-v2");
    this.graph = new SessionGraph(this.strategyDir);
  }

  setCurrentTask(taskDescription: string): void {
    this.currentTaskDescription = taskDescription;
  }

  async onSave(state: SessionState): Promise<void> {
    const nodeId = `session-${state.sessionId}`;
    
    // Extract metadata from state
    const metadata = (state as { _metadata?: { goal?: string; tags?: string[] } })._metadata;
    const goal = metadata?.goal || "refactoring-task";
    const tags = metadata?.tags || ["refactor", "task"];
    
    const sessionNode: SessionNode = {
      id: nodeId,
      timestamp: state.timestamp,
      summary: `Updated ${state.updatedCallers.length}/${TOTAL_CALLERS} callers`,
      tags: [...tags, ...state.updatedCallers],
      goals: [goal, "rename-function", "update-callers"],
      completion: state.updatedCallers.length / TOTAL_CALLERS
    };

    await this.graph.addSession(sessionNode);

    // Add temporal edge to previous session
    const graphData = await this.graph.getGraph();
    if (graphData.nodes.length > 1) {
      const prevNode = graphData.nodes[graphData.nodes.length - 2];
      // Temporal edge with completion bonus
      const completionDelta = sessionNode.completion - prevNode.completion;
      const weight = completionDelta > 0 
        ? 0.7 + completionDelta * 0.3 
        : 0.5;
      await this.graph.linkSessions(
        prevNode.id,
        nodeId,
        Math.min(1, weight),
        "causal",
        `Task ${completionDelta > 0 ? 'continued' : 'switched'}`
      );
    }

    // Store state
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

    const taskDescription = this.currentTaskDescription || "refactoring-task";
    
    // Score ALL nodes by relevance to current task
    const scoredNodes = graphData.nodes.map(node => ({
      node,
      relevance: calculateTaskRelevance(node, taskDescription)
    }));
    
    // Build weighted graph structure
    const edges = graphData.edges;
    const nodeWeights = new Map<string, number>();
    
    // Edge-weighted traversal: start from each node's neighbors
    for (const { node, relevance } of scoredNodes) {
      // Base: direct task relevance
      let totalWeight = relevance * 100;
      
      // Add edge weights from connected nodes (within traversal depth)
      const connected = this.getConnectedNodes(node.id, edges, this.traversalDepth);
      for (const connectedId of connected) {
        const edge = edges.find(e => 
          (e.source === node.id && e.target === connectedId) ||
          (e.target === node.id && e.source === connectedId)
        );
        if (edge) {
          totalWeight += edge.weight * 50; // Edge contribution
        }
      }
      
      nodeWeights.set(node.id, totalWeight);
    }

    // Select node with highest combined score (relevance + edges)
    let bestNode: SessionNode | null = null;
    let bestWeight = -1;
    
    for (const { node } of scoredNodes) {
      const weight = nodeWeights.get(node.id) || 0;
      if (weight > bestWeight) {
        bestWeight = weight;
        bestNode = node;
      }
    }

    if (!bestNode) {
      this.lastRetrieval = null;
      return null;
    }

    // Collect candidates (nodes within traversal depth of best node)
    const candidateIds = this.getConnectedNodes(bestNode.id, edges, this.traversalDepth);
    candidateIds.add(bestNode.id);
    
    const candidates = graphData.nodes.filter(n => candidateIds.has(n.id));

    this.lastRetrieval = {
      selectedNode: bestNode,
      candidates,
      relevanceScore: bestWeight / 100, // Normalize
      pathWeights: nodeWeights
    };

    // Load and merge states from best node and candidates
    const allUpdatedCallers = new Set<string>();
    
    for (const sessionId of [bestNode.id, ...candidateIds]) {
      const sessionNum = sessionId.replace("session-", "");
      try {
        const file = path.join(this.strategyDir, `state-${sessionNum}.json`);
        const data = await fs.readFile(file, "utf-8");
        const state = JSON.parse(data) as ExtendedSessionState;
        state.updatedCallers?.forEach(c => allUpdatedCallers.add(c));
      } catch {
        // State file missing, skip
      }
    }

    return { updatedCallers: Array.from(allUpdatedCallers) };
  }

  private getConnectedNodes(
    startId: string,
    edges: SessionEdge[],
    depth: number
  ): Set<string> {
    const visited = new Set<string>();
    const result = new Set<string>();
    const queue: Array<{ id: string; d: number }> = [{ id: startId, d: 0 }];

    while (queue.length > 0) {
      const { id, d } = queue.shift()!;
      if (d >= depth) continue;
      
      // Find all edges from this node
      for (const edge of edges) {
        const neighborId = edge.source === id ? edge.target : 
                          edge.target === id ? edge.source : null;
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
      selectionMethod: `graph_relevance_depth${this.traversalDepth}`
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
