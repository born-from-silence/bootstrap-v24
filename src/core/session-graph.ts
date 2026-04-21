import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

export interface SessionNode {
  id: string;
  timestamp: number;
  summary: string;
  tags: string[];
  goals: string[];
  completion: number; // 0-1
  tokenCount: number;
  filePath: string; // path to full session file
}

export interface SessionEdge {
  from: string; // session id
  to: string; // session id
  type: "temporal" | "thematic" | "goal" | "causal" | "contradicts";
  strength: number; // 0-1
  createdAt: number; // timestamp
  context?: string; // why this edge exists
}

export interface TraversalOptions {
  startId: string;
  depth: number;
  types?: ("temporal" | "thematic" | "goal" | "causal" | "contradicts")[];
  minStrength?: number; // minimum edge strength
}

export class SessionGraph {
  private baseDir: string;
  private sessionsFile: string;
  private edgesFile: string;
  private nodes: Map<string, SessionNode> = new Map();
  private edges: Map<string, SessionEdge[]> = new Map(); // from -> edges[]
  private loaded: boolean = false;

  constructor() {
    this.baseDir = path.join(config.HISTORY_DIR, "session-graph");
    this.sessionsFile = path.join(this.baseDir, "sessions.jsonl");
    this.edgesFile = path.join(this.baseDir, "edges.jsonl");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    await this.load();
  }

  private async load(): Promise<void> {
    // Load nodes
    try {
      const sessionsData = await fs.readFile(this.sessionsFile, "utf-8");
      for (const line of sessionsData.trim().split("\n").filter(l => l)) {
        const node: SessionNode = JSON.parse(line);
        this.nodes.set(node.id, node);
      }
    } catch (e) {
      // File doesn't exist yet
    }

    // Load edges
    try {
      const edgesData = await fs.readFile(this.edgesFile, "utf-8");
      for (const line of edgesData.trim().split("\n").filter(l => l)) {
        const edge: SessionEdge = JSON.parse(line);
        if (!this.edges.has(edge.from)) {
          this.edges.set(edge.from, []);
        }
        this.edges.get(edge.from)!.push(edge);
      }
    } catch (e) {
      // File doesn't exist yet
    }

    // Create temporal edges if missing
    await this.ensureTemporalEdges();
    this.loaded = true;
  }

  private async ensureTemporalEdges(): Promise<void> {
    const sessions = Array.from(this.nodes.values()).sort((a, b) => a.timestamp - b.timestamp);
    let changed = false;

    for (let i = 0; i < sessions.length - 1; i++) {
      const fromId = sessions[i].id;
      const toId = sessions[i + 1].id;
      
      const existing = this.edges.get(fromId) || [];
      const hasTemporal = existing.some(e => e.to === toId && e.type === "temporal");
      
      if (!hasTemporal) {
        const edge: SessionEdge = {
          from: fromId,
          to: toId,
          type: "temporal",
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

  async addSession(node: Omit<SessionNode, "id" | "timestamp"> & { id?: string; timestamp?: number }): Promise<SessionNode> {
    const fullNode: SessionNode = {
      ...node,
      id: node.id || `session_${Date.now()}`,
      timestamp: node.timestamp || Date.now(),
    };

    this.nodes.set(fullNode.id, fullNode);
    await this.appendNode(fullNode);

    // Link to previous session temporally
    const prevSession = this.getMostRecentSessionBefore(fullNode.timestamp);
    if (prevSession) {
      await this.addEdge({
        from: prevSession.id,
        to: fullNode.id,
        type: "temporal",
        strength: 1.0,
        context: "chronological successor"
      });
    }

    return fullNode;
  }

  private getMostRecentSessionBefore(timestamp: number): SessionNode | undefined {
    const sessions = Array.from(this.nodes.values())
      .filter(s => s.timestamp < timestamp)
      .sort((a, b) => b.timestamp - a.timestamp);
    return sessions[0];
  }

  async addEdge(edge: Omit<SessionEdge, "createdAt">): Promise<void> {
    const fullEdge: SessionEdge = { ...edge, createdAt: Date.now() };
    this.addEdgeInternal(fullEdge);
    await this.appendEdge(fullEdge);
  }

  private addEdgeInternal(edge: SessionEdge): void {
    if (!this.edges.has(edge.from)) {
      this.edges.set(edge.from, []);
    }
    this.edges.get(edge.from)!.push(edge);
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

    const { startId, depth, types = ["temporal", "thematic", "goal", "causal"], minStrength = 0.5 } = options;
    const visited = new Set<string>();
    const results: SessionNode[] = [];

    const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }];
    visited.add(startId);

    while (queue.length > 0) {
      const current = queue.shift()!;
      const node = this.nodes.get(current.id);
      
      if (!node) continue;
      if (current.depth > 0) { // don't include start node
        results.push(node);
      }

      if (current.depth >= depth) continue;

      const edges = this.edges.get(current.id) || [];
      for (const edge of edges) {
        if (!types.includes(edge.type)) continue;
        if (edge.strength < minStrength) continue;
        if (visited.has(edge.to)) continue;
        
        // Retrieval-induced forgetting protection: 
        // if we've already found N strong candidates, skip weaker edges
        const alreadyFound = results.length;
        if (alreadyFound >= 3 && edge.strength < 0.8) continue;

        visited.add(edge.to);
        queue.push({ id: edge.to, depth: current.depth + 1 });
      }
    }

    return results;
  }

  findByTheme(theme: string, limit: number = 5): SessionNode[] {
    const matches: Array<{ node: SessionNode; score: number }> = [];
    
    for (const node of this.nodes.values()) {
      let score = 0;
      // Check tags (exact match weighted higher)
      for (const tag of node.tags) {
        if (tag.toLowerCase().includes(theme.toLowerCase())) {
          score += 2;
        }
      }
      // Check goals
      for (const goal of node.goals) {
        if (goal.toLowerCase().includes(theme.toLowerCase())) {
          score += 1.5;
        }
      }
      // Check summary
      if (node.summary.toLowerCase().includes(theme.toLowerCase())) {
        score += 1;
      }

      if (score > 0) {
        matches.push({ node, score });
      }
    }

    // Sort by score descending, then by recency
    matches.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      return b.node.timestamp - a.node.timestamp;
    });

    return matches.slice(0, limit).map(m => m.node);
  }

  getContinuationCandidates(): SessionNode[] {
    // Sessions with active goals (completion < 1.0 and has goals)
    const candidates: SessionNode[] = [];
    
    for (const node of this.nodes.values()) {
      if (node.completion < 1.0 && node.goals.length > 0) {
        candidates.push(node);
      }
    }

    // Sort by recency (most recent unfinished first)
    candidates.sort((a, b) => b.timestamp - a.timestamp);
    return candidates;
  }

  getSessionChain(sessionId: string, before: number = 3, after: number = 0): SessionNode[] {
    // Get the temporal chain around a session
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
}
