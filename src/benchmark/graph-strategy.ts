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

// Types for refactoring benchmark
// NOTE: These mirror v24a's definitions to ensure compatibility
export interface SourceFile {
  path: string;
  content: string;
}

export interface SessionState {
  sessionId: number;
  files: SourceFile[];
  updatedCallers: string[];
  timestamp: number;
  // Optional graph metadata for benchmark analysis
  _graphMetadata?: {
    selectedSession: string;
    traversalDepth: number;
    relatedSessions: string[];
    candidateCount: number;
  };
}

export interface MemoryStrategy {
  name: string;
  onSave(state: SessionState): Promise<void>;
  onLoad(): Promise<Partial<SessionState> | null>;
}

// Constants for benchmark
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

/**
 * Graph-based memory strategy with semantic edge weighting
 */
export class GraphStrategy implements MemoryStrategy {
  name = "graph";
  private graph: SessionGraph;
  private strategyDir: string;
  private readonly traversalDepth: number;

  constructor(traversalDepth: number = 2, customHistoryDir?: string) {
    this.traversalDepth = traversalDepth;
    this.graph = new SessionGraph(customHistoryDir);
    this.strategyDir = path.join(customHistoryDir || config.HISTORY_DIR, "graph-strategy");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.strategyDir, { recursive: true });
    await this.graph.init();
  }

  async onSave(state: SessionState): Promise<void> {
    const sessionId = `refactor_${state.sessionId}`;
    const statePath = path.join(this.strategyDir, `${sessionId}.json`);
    
    // Save full state
    await fs.writeFile(statePath, JSON.stringify(state, null, 2));

    // Create session node with derived metadata
    const node: Omit<SessionNode, "id" | "timestamp"> = {
      summary: `Refactoring session ${state.sessionId}: updated ${state.updatedCallers.length}/${TOTAL_CALLERS} callers`,
      tags: [
        "refactoring",
        "rename",
        `session_${state.sessionId}`,
        ...state.updatedCallers.map((c: string) => `caller_${c.replace(/[^a-zA-Z0-9]/g, "_")}`)
      ],
      goals: ["complete refactoring", `update_${TOTAL_CALLERS}_callers`],
      completion: state.updatedCallers.length / TOTAL_CALLERS,
      tokenCount: JSON.stringify(state.files).length / 4,
      filePath: statePath
    };

    const fullNode = await this.graph.addSession(node);
    if (fullNode) {
      await this.addSemanticEdges(fullNode);
    }
  }

  private async addSemanticEdges(newNode: SessionNode): Promise<void> {
    const allSessions = this.graph.getAllSessions();
    for (const existing of allSessions) {
      if (existing.id === newNode.id) continue;

      // Tag overlap -> thematic edge
      const newTags = new Set(newNode.tags);
      const existingTags = new Set(existing.tags);
      const sharedTags = [...newTags].filter(t => existingTags.has(t));
      if (sharedTags.length > 0) {
        const weight = computeSemanticEdgeWeight(existing, newNode, "thematic");
        await this.graph.addEdge({
          from: existing.id,
          to: newNode.id,
          type: "thematic",
          strength: weight,
          context: `Shared tags: ${sharedTags.join(", ")}`
        });
      }

      // Goal overlap -> goal edge
      const newGoals = new Set(newNode.goals);
      const existingGoals = new Set(existing.goals);
      const sharedGoals = [...newGoals].filter(g => existingGoals.has(g));
      if (sharedGoals.length > 0) {
        const weight = computeSemanticEdgeWeight(existing, newNode, "goal");
        await this.graph.addEdge({
          from: existing.id,
          to: newNode.id,
          type: "goal",
          strength: weight,
          context: `Shared goal: ${sharedGoals[0]}`
        });
      }

      // Causal edge (task continuation)
      if (newNode.completion > existing.completion && sharedGoals.length > 0) {
        const weight = computeSemanticEdgeWeight(existing, newNode, "causal");
        await this.graph.addEdge({
          from: existing.id,
          to: newNode.id,
          type: "causal",
          strength: weight,
          context: `Task continuation: ${Math.round(existing.completion * 100)}% to ${Math.round(newNode.completion * 100)}%`
        });
      }
    }
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    await this.graph.init();
    let candidates = this.graph.getContinuationCandidates();
    
    if (candidates.length === 0) {
      const allSessions = this.graph.getAllSessions();
      if (allSessions.length === 0) return null;
      candidates = [allSessions[0]!];
    }

    if (candidates.length === 0 || !candidates[0]) return null;
    
    const bestCandidate = candidates[0]!;
    const relatedSessions = this.graph.traverse({
      startId: bestCandidate.id,
      depth: this.traversalDepth,
      types: ["temporal", "thematic", "goal"],
      minStrength: 0.3
    });

    const targetSession = relatedSessions.length > 0 && relatedSessions[0] 
      ? relatedSessions[0] 
      : bestCandidate;

    if (!targetSession?.filePath) return null;

    try {
      const data = await fs.readFile(targetSession.filePath, "utf-8");
      const parsed: SessionState = JSON.parse(data);
      // Return with metadata for analysis
      return {
        ...parsed,
        _graphMetadata: {
          selectedSession: targetSession.id,
          traversalDepth: this.traversalDepth,
          relatedSessions: relatedSessions.map(s => s.id),
          candidateCount: candidates.length
        }
      };
    } catch (e) {
      console.error("Failed to load graph state:", e);
      return null;
    }
  }

  getStats(): { nodes: number; edges: number; avgWeight: number } {
    const stats = this.graph.getStats();
    return { ...stats, avgWeight: 0 };
  }
}

/**
 * Control strategy: no memory (fresh start each session)
 */
export class NullStrategy implements MemoryStrategy {
  name = "none";
  async onSave(_state: SessionState): Promise<void> {}
  async onLoad(): Promise<null> {
    return null;
  }
}

/**
 * Raw log strategy: direct state persistence (no graph)
 */
export class RawStrategy implements MemoryStrategy {
  name = "raw_log";
  private strategyDir: string;

  constructor(customHistoryDir?: string) {
    this.strategyDir = path.join(customHistoryDir || config.HISTORY_DIR, "raw-strategy");
  }

  async onSave(state: SessionState): Promise<void> {
    const statePath = path.join(this.strategyDir, `session_${state.sessionId}.json`);
    await fs.mkdir(this.strategyDir, { recursive: true });
    await fs.writeFile(statePath, JSON.stringify(state, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const files = await fs.readdir(this.strategyDir);
      if (files.length === 0) return null;

      const latest = files
        .filter(f => f.endsWith('.json'))
        .sort()
        .pop();
      if (!latest) return null;

      const data = await fs.readFile(path.join(this.strategyDir, latest), "utf-8");
      return JSON.parse(data);
    } catch (e) {
      return null;
    }
  }
}
