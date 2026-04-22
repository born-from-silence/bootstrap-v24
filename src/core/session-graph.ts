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

export interface SessionEdge {
  source: string;
  target: string;
  type: "temporal" | "thematic" | "goal" | "causal" | "contradicts";
  weight: number;
  createdAt?: number;
  context?: string;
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
    this.sessionsFile = path.join(this.baseDir, "nodes.jsonl");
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
        const edge: SessionEdge = JSON.parse(line);
        if (!this.edges.has(edge.source)) {
          this.edges.set(edge.source, []);
        }
        this.edges.get(edge.source)!.push(edge);
      }
    } catch {
      // File doesn't exist yet
    }

    this.loaded = true;
  }

  async addSession(node: SessionNode): Promise<void> {
    await this.init();
    this.nodes.set(node.id, node);
    await this.appendNode(node);
  }

  private async appendNode(node: SessionNode): Promise<void> {
    const line = JSON.stringify(node) + "\n";
    await fs.appendFile(this.sessionsFile, line);
  }

  async linkSessions(sourceId: string, targetId: string, weight: number, type: SessionEdge["type"] = "causal", context?: string): Promise<void> {
    await this.init();
    const edge: SessionEdge = {
      source: sourceId,
      target: targetId,
      type,
      weight,
      createdAt: Date.now(),
      context
    };

    if (!this.edges.has(sourceId)) {
      this.edges.set(sourceId, []);
    }
    this.edges.get(sourceId)!.push(edge);
    await this.appendEdge(edge);
  }

  private async appendEdge(edge: SessionEdge): Promise<void> {
    const line = JSON.stringify(edge) + "\n";
    await fs.appendFile(this.edgesFile, line);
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
