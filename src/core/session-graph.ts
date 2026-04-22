import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

export interface SessionNode {
  id: string;
  timestamp: number;
  summary: string;
  tags: string[];
  goals: string[];
  completion: number;
  tokenCount?: number;
  filePath?: string;
}

// Legacy edge format for backward compatibility
export interface LegacySessionEdge {
  from: string;
  to: string;
  type: "temporal" | "thematic" | "goal" | "causal" | "contradicts";
  strength?: number;
  createdAt?: number;
  context?: string;
}

// New v24a edge format
export interface SessionEdge {
  source: string;
  target: string;
  type: "temporal" | "thematic" | "goal" | "causal" | "contradicts";
  weight?: number;
  strength?: number;
  createdAt?: number;
  context?: string;
  from?: string;
  to?: string;
}

export interface TraversalOptions {
  startId: string;
  depth: number;
  types?: ("temporal" | "thematic" | "goal" | "causal" | "contradicts")[];
  minWeight?: number;
  minStrength?: number;
}

export interface GraphData {
  nodes: SessionNode[];
  edges: SessionEdge[];
}

export class SessionGraph {
  private baseDir: string;
  private sessionsFile: string;
  private edgesFile: string;
  private nodes: Map<string, SessionNode> = new Map();
  private edges: Map<string, SessionEdge[]> = new Map();
  private loaded: boolean = false;

  constructor(customHistoryDir?: string) {
    const historyDir = customHistoryDir || config.HISTORY_DIR;
    this.baseDir = path.join(historyDir, "session-graph");
    this.sessionsFile = path.join(this.baseDir, "sessions.jsonl");
    this.edgesFile = path.join(this.baseDir, "edges.jsonl");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    await this.load();
  }

  private async load(): Promise<void> {
    this.nodes.clear();
    this.edges.clear();

    try {
      const sessionsData = await fs.readFile(this.sessionsFile, "utf-8");
      for (const line of sessionsData.trim().split("\n").filter(l => l)) {
        const node: SessionNode = JSON.parse(line);
        this.nodes.set(node.id, node);
      }
    } catch {
      // File doesn't exist yet
    }

    try {
      const edgesData = await fs.readFile(this.edgesFile, "utf-8");
      for (const line of edgesData.trim().split("\n").filter(l => l)) {
        const data = JSON.parse(line);
        const source = data.source || data.from;
        const target = data.target || data.to;
        const edge: SessionEdge = { ...data, source, target };
        if (!this.edges.has(source)) {
          this.edges.set(source, []);
        }
        this.edges.get(source)!.push(edge);
      }
    } catch {
      // File doesn't exist yet
    }

    await this.ensureTemporalEdges();
    this.loaded = true;
  }

  private async ensureTemporalEdges(): Promise<void> {
    const sessions = Array.from(this.nodes.values()).sort((a, b) => a.timestamp - b.timestamp);
    let changed = false;

    for (let i = 0; i < sessions.length - 1; i++) {
      const sourceId = sessions[i]!.id;
      const targetId = sessions[i + 1]!.id;
      const existing = this.edges.get(sourceId) || [];
      const hasTemporal = existing.some(e => e.target === targetId && e.type === "temporal");

      if (!hasTemporal) {
        const edge: SessionEdge = {
          source: sourceId,
          target: targetId,
          from: sourceId,
          to: targetId,
          type: "temporal",
          weight: 1.0,
          strength: 1.0,
          createdAt: Date.now(),
          context: "chronological successor"
        };
        this.addEdgeInternal(edge);
        changed = true;
      }
    }

    if (changed) {
      await this.persistEdges();
    }
  }

  async addSession(
    node: Omit<SessionNode, "id" | "timestamp"> & { id?: string; timestamp?: number }
  ): Promise<SessionNode> {
    await this.init();
    
    const fullNode: SessionNode = {
      ...node,
      id: node.id || `session_${Date.now()}`,
      timestamp: node.timestamp || Date.now(),
    };
    
    this.nodes.set(fullNode.id, fullNode);
    await this.appendNode(fullNode);

    const prevSession = this.getMostRecentSessionBefore(fullNode.timestamp);
    if (prevSession) {
      const existing = this.edges.get(prevSession.id) || [];
      const hasTemporal = existing.some(e => e.target === fullNode.id && e.type === "temporal");
      
      if (!hasTemporal) {
        const edge: SessionEdge = {
          source: prevSession.id,
          target: fullNode.id,
          from: prevSession.id,
          to: fullNode.id,
          type: "temporal",
          weight: 1.0,
          strength: 1.0,
          createdAt: Date.now(),
          context: "chronological successor"
        };
        this.addEdgeInternal(edge);
        await this.persistEdges();
      }
    }

    return fullNode;
  }

  private getMostRecentSessionBefore(timestamp: number): SessionNode | undefined {
    const sessions = Array.from(this.nodes.values())
      .filter(s => s.timestamp < timestamp)
      .sort((a, b) => b.timestamp - a.timestamp);
    return sessions[0];
  }

  // Legacy API for backward compatibility
  async addEdge(edge: Omit<LegacySessionEdge, "createdAt">): Promise<void> {
    await this.init();
    const weight = edge.strength ?? 0.5;
    const edgeData: SessionEdge = {
      source: edge.from,
      target: edge.to,
      from: edge.from,
      to: edge.to,
      type: edge.type,
      weight,
      strength: weight,
      createdAt: Date.now(),
      context: edge.context
    };
    this.addEdgeInternal(edgeData);
    await this.appendEdge(edgeData);
  }

  async linkSessions(sourceId: string, targetId: string, weight: number, type: SessionEdge["type"] = "causal", context?: string): Promise<void> {
    await this.init();
    const edge: SessionEdge = {
      source: sourceId,
      target: targetId,
      from: sourceId,
      to: targetId,
      type,
      weight,
      strength: weight,
      createdAt: Date.now(),
      context
    };
    this.addEdgeInternal(edge);
    await this.appendEdge(edge);
  }

  private addEdgeInternal(edge: SessionEdge): void {
    const source = edge.source || edge.from!;
    if (!this.edges.has(source)) {
      this.edges.set(source, []);
    }
    this.edges.get(source)!.push(edge);
  }

  private async appendNode(node: SessionNode): Promise<void> {
    const line = JSON.stringify(node) + "\n";
    await fs.appendFile(this.sessionsFile, line);
  }

  private async appendEdge(edge: SessionEdge): Promise<void> {
    const line = JSON.stringify(edge) + "\n";
    await fs.appendFile(this.edgesFile, line);
  }

  private async persistEdges(): Promise<void> {
    const lines: string[] = [];
    for (const edges of this.edges.values()) {
      for (const edge of edges) {
        lines.push(JSON.stringify(edge));
      }
    }
    await fs.writeFile(this.edgesFile, lines.join("\n") + (lines.length ? "\n" : ""));
  }

  traverse(options: TraversalOptions): SessionNode[] {
    if (!this.loaded) {
      throw new Error("SessionGraph not initialized. Call init() first.");
    }

    const minWeight = options.minWeight ?? options.minStrength ?? 0.5;
    const { startId, depth, types = ["temporal", "thematic", "goal", "causal"] } = options;
    const visited = new Set<string>();
    const results: SessionNode[] = [];
    const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }];

    visited.add(startId);

    while (queue.length > 0) {
      const current = queue.shift()!;
      const node = this.nodes.get(current.id);
      if (!node) continue;

      if (current.depth > 0) {
        results.push(node);
      }

      if (current.depth >= depth) continue;

      const edges = this.edges.get(current.id) || [];
      for (const edge of edges) {
        if (!types.includes(edge.type)) continue;
        const edgeWeight = edge.weight ?? edge.strength ?? 0;
        if (edgeWeight < minWeight) continue;
        const target = edge.target || edge.to!;
        if (visited.has(target)) continue;

        const alreadyFound = results.length;
        if (alreadyFound >= 3 && edgeWeight < 0.8) continue;

        visited.add(target);
        queue.push({ id: target, depth: current.depth + 1 });
      }
    }

    return results;
  }

  findByTheme(theme: string, limit: number = 5): SessionNode[] {
    const matches: Array<{ node: SessionNode; score: number }> = [];

    for (const node of this.nodes.values()) {
      let score = 0;

      for (const tag of node.tags) {
        if (tag.toLowerCase().includes(theme.toLowerCase())) {
          score += 2;
        }
      }

      for (const goal of node.goals) {
        if (goal.toLowerCase().includes(theme.toLowerCase())) {
          score += 1.5;
        }
      }

      if (node.summary.toLowerCase().includes(theme.toLowerCase())) {
        score += 1;
      }

      if (score > 0) {
        matches.push({ node, score });
      }
    }

    matches.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      return b.node.timestamp - a.node.timestamp;
    });

    return matches.slice(0, limit).map(m => m.node);
  }

  getContinuationCandidates(): SessionNode[] {
    const candidates: SessionNode[] = [];
    for (const node of this.nodes.values()) {
      if (node.completion < 1.0 && node.goals.length > 0) {
        candidates.push(node);
      }
    }
    candidates.sort((a, b) => b.timestamp - a.timestamp);
    return candidates;
  }

  getSessionChain(sessionId: string, before: number = 3, after: number = 0): SessionNode[] {
    const allSessions = Array.from(this.nodes.values()).sort((a, b) => a.timestamp - b.timestamp);
    const targetIndex = allSessions.findIndex(s => s.id === sessionId);
    if (targetIndex === -1) return [];

    const start = Math.max(0, targetIndex - before);
    const end = Math.min(allSessions.length, targetIndex + after + 1);
    return allSessions.slice(start, end);
  }

  getStats(): { nodes: number; edges: number; avgConnect: number } {
    const nodeCount = this.nodes.size;
    let edgeCount = 0;
    for (const edges of this.edges.values()) {
      edgeCount += edges.length;
    }
    const avgConnect = nodeCount > 0 ? edgeCount / nodeCount : 0;
    return { nodes: nodeCount, edges: edgeCount, avgConnect };
  }

  getAllSessions(): SessionNode[] {
    return Array.from(this.nodes.values()).sort((a, b) => b.timestamp - a.timestamp);
  }

  getGraph(): GraphData {
    const allEdges: SessionEdge[] = [];
    for (const edgeList of this.edges.values()) {
      allEdges.push(...edgeList);
    }
    return {
      nodes: Array.from(this.nodes.values()),
      edges: allEdges
    };
  }

  async clear(): Promise<void> {
    try {
      await fs.unlink(this.sessionsFile);
    } catch { /* ignore */ }
    try {
      await fs.unlink(this.edgesFile);
    } catch { /* ignore */ }
    this.nodes.clear();
    this.edges.clear();
    this.loaded = false;
  }
}
