/**
 * LUVGraphStrategy - Token-Aware Phase-Guided Graph Traversal
 * Session 18: Addresses three-level problem: detection, competition, budget
 */

import fs from "node:fs/promises";
import path from "node:path";
import { SessionGraph } from "../../core/session-graph";
import type { SessionNode } from "../../core/session-graph";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState } from "../refactoring";
import { LUVDetector } from "../predictive/luv-detection";
import type { LUVCategory } from "../predictive/luv-detection";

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

interface TraversalCandidate {
  node: SessionNode;
  edgeWeight: number;
  pathDepth: number;
  luvCategory: LUVCategory;
  score: number;
  tokens: number;
  density: number;
}

export class LUVGraphStrategy implements MemoryStrategy {
  name = "luv_graph";
  private graph: SessionGraph;
  private detector: LUVDetector;
  private strategyDir: string;
  private readonly traversalDepth: number;
  private readonly tokenBudget: number;
  private currentPhase: SessionPhase = "cold_start";
  private retrievalHistory: Map<string, number> = new Map();

  constructor(traversalDepth: number = 2, tokenBudget: number = 60) {
    this.traversalDepth = traversalDepth;
    this.tokenBudget = tokenBudget;
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-luv-graph");
    this.graph = new SessionGraph(this.strategyDir);
    this.detector = new LUVDetector(0.5);
  }

  setPhase(phase: SessionPhase): void {
    this.currentPhase = phase;
  }

  private detectPhase(updatedCallers: string[]): SessionPhase {
    const progress = updatedCallers.length / TOTAL_CALLERS;
    if (progress === 0) return "cold_start";
    if (progress < 0.5) return "planning";
    return "execution";
  }

  private scoreLUV(content: string): { category: LUVCategory; score: number } {
    const detection = this.detector.detect(content);
    const category = detection.confidence < 0.3 ? "operational" : detection.luvCategory;
    const boost = PHASED_BOOSTS[this.currentPhase][category];
    return { category, score: detection.confidence * boost };
  }

  private estimateTokens(content: string): number {
    return Math.ceil(content.length / 4);
  }

  private async traverseWithPhase(
    startNode: SessionNode,
    phase: SessionPhase,
    depth: number
  ): Promise<TraversalCandidate[]> {
    const candidates: Map<string, TraversalCandidate> = new Map();
    const visited = new Set<string>();
    
    const traverse = async (
      node: SessionNode,
      currentDepth: number,
      accumulatedWeight: number
    ): Promise<void> => {
      if (currentDepth > depth || visited.has(node.id)) return;
      visited.add(node.id);
      
      const graphData = await this.graph.getGraph();
      const edges = graphData.edges.filter(e => e.source === node.id);
      
      for (const edge of edges) {
        const targetId = edge.target;
        const targetNode = graphData.nodes.find(n => n.id === targetId);
        if (!targetNode) continue;
        
        const content = JSON.stringify(targetNode);
        const luvScore = this.scoreLUV(content);
        
        const retrievalCount = this.retrievalHistory.get(targetId) || 0;
        const saliency = 0.5 + Math.min(0.3, retrievalCount * 0.05);
        
        const edgeWeight = edge.weight || 0.5;
        const traversalScore = accumulatedWeight * edgeWeight * luvScore.score * saliency;
        const tokens = this.estimateTokens(content);
        const density = traversalScore / Math.max(tokens, 1);
        
        if (!candidates.has(targetId) || candidates.get(targetId)!.score < traversalScore) {
          candidates.set(targetId, {
            node: targetNode,
            edgeWeight,
            pathDepth: currentDepth,
            luvCategory: luvScore.category,
            score: traversalScore,
            tokens,
            density,
          });
        }
        
        await traverse(targetNode, currentDepth + 1, accumulatedWeight * edgeWeight);
      }
    };
    
    await traverse(startNode, 0, 1.0);
    return Array.from(candidates.values());
  }

  private selectWithBudget(
    candidates: TraversalCandidate[],
    budget: number,
    phase: SessionPhase
  ): TraversalCandidate[] {
    const phasePriorities: Record<SessionPhase, LUVCategory[]> = {
      cold_start: ["insight", "config", "definition", "goal"],
      planning: ["constraint", "goal", "config", "insight"],
      execution: ["operational", "constraint", "policy", "config"],
    };
    
    const byCategory = new Map<LUVCategory, TraversalCandidate[]>();
    for (const c of candidates) {
      const list = byCategory.get(c.luvCategory) || [];
      list.push(c);
      byCategory.set(c.luvCategory, list);
    }
    
    const reserves: TraversalCandidate[] = [];
    let reservedTokens = 0;
    
    for (const category of phasePriorities[phase]) {
      const categoryCandidates = byCategory.get(category) || [];
      if (categoryCandidates.length === 0) continue;
      
      categoryCandidates.sort((a, b) => b.density - a.density);
      reserves.push(categoryCandidates[0]!);
      reservedTokens += categoryCandidates[0]!.tokens;
      
      if (reservedTokens > budget * 0.5) break;
    }
    
    const reserveIds = new Set(reserves.map(r => r.node.id));
    const remaining = candidates
      .filter(c => !reserveIds.has(c.node.id))
      .sort((a, b) => b.score - a.score);
    
    const selected: TraversalCandidate[] = [...reserves];
    let used = reservedTokens;
    
    for (const candidate of remaining) {
      if (used + candidate.tokens > budget) break;
      selected.push(candidate);
      used += candidate.tokens;
    }
    
    return selected;
  }

  async onSave(state: SessionState): Promise<void> {
    await fs.mkdir(this.strategyDir, { recursive: true });
    this.currentPhase = this.detectPhase(state.updatedCallers);
    
    const content = JSON.stringify(state);
    const luvScore = this.scoreLUV(content);
    
    const nodeId = `session-${state.sessionId}`;
    const sessionNode: SessionNode = {
      id: nodeId,
      timestamp: state.timestamp,
      summary: `Session ${state.sessionId}`,
      tags: [luvScore.category],
      goals: ["task"],
      completion: state.updatedCallers.length / TOTAL_CALLERS,
    };
    
    await this.graph.addSession(sessionNode);
    
    const graphData = await this.graph.getGraph();
    if (graphData.nodes.length > 1) {
      const prevNode = graphData.nodes[graphData.nodes.length - 2]!;
      const delta = sessionNode.completion - prevNode.completion;
      const weight = delta > 0 ? 0.7 + delta * 0.3 : 0.5;
      await this.graph.linkSessions(prevNode.id, nodeId, Math.min(1, weight), "causal");
    }
    
    const statePath = path.join(this.strategyDir, `${nodeId}.json`);
    await fs.writeFile(statePath, JSON.stringify(state));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    const graphData = await this.graph.getGraph();
    if (graphData.nodes.length === 0) return null;
    
    const startNode = [...graphData.nodes].sort((a, b) => b.timestamp - a.timestamp)[0]!;
    const taskProgress = startNode.completion;
    this.currentPhase = taskProgress === 0 ? "cold_start" : taskProgress < 0.5 ? "planning" : "execution";
    
    const candidates = await this.traverseWithPhase(startNode, this.currentPhase, this.traversalDepth);
    const selected = this.selectWithBudget(candidates, this.tokenBudget, this.currentPhase);
    
    if (selected.length === 0) return null;
    
    const best = selected.sort((a, b) => b.score - a.score)[0]!;
    
    const statePath = path.join(this.strategyDir, `${best.node.id}.json`);
    try {
      const data = await fs.readFile(statePath, "utf-8");
      const state = JSON.parse(data) as SessionState;
      this.retrievalHistory.set(best.node.id, (this.retrievalHistory.get(best.node.id) || 0) + 1);
      return { sessionId: state.sessionId, updatedCallers: state.updatedCallers, timestamp: state.timestamp };
    } catch {
      return null;
    }
  }

  async cleanup(): Promise<void> {
    try {
      await fs.rm(this.strategyDir, { recursive: true, force: true });
    } catch {}
  }
}
