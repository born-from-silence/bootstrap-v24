/**
 * HierarchyStrategy - Uses L2/L3 summaries for cold start
 * 
 * Strategy: Compress state updates into hierarchical memory
 * Load: Retrieve L2/L3 summaries to reconstruct context
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";

interface SessionSummary {
  sessionId: number;
  updatedCallers: string[];
  summaryKind: "L2" | "L3";
  timestamp: number;
}

export class HierarchyStrategy implements MemoryStrategy {
  name = "hierarchy";
  private summariesFile: string;
  private totalCallers = 5;
  private lastRetrieval: {
    summary: SessionSummary;
    summaries: SessionSummary[];
  } | null = null;

  constructor() {
    this.summariesFile = path.join(config.HISTORY_DIR, "benchmark_hierarchy_summaries.jsonl");
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(path.dirname(this.summariesFile), { recursive: true });
  }

  async onSave(state: SessionState): Promise<void> {
    await this.ensureDir();
    
    const summary: SessionSummary = {
      sessionId: state.sessionId,
      updatedCallers: [...state.updatedCallers],
      summaryKind: "L2",
      timestamp: state.timestamp
    };
    
    await fs.appendFile(this.summariesFile, JSON.stringify(summary) + "\n");
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const data = await fs.readFile(this.summariesFile, "utf-8");
      const lines = data.trim().split("\n").filter(l => l);
      
      if (lines.length === 0) {
        this.lastRetrieval = null;
        return null;
      }
      
      // Parse all summaries
      const summaries: SessionSummary[] = lines.map(l => JSON.parse(l));
      this.lastRetrieval = { summary: summaries[0]!, summaries };
      
      // Prefer incomplete work (sessions with < 5 callers)
      const incomplete = summaries.filter(s => s.updatedCallers.length < this.totalCallers);
      const toLoad = incomplete.length > 0 ? incomplete : summaries;
      
      // Merge all updated callers
      const allUpdated = new Set<string>();
      for (const s of toLoad) {
        s.updatedCallers.forEach(c => allUpdated.add(c));
      }
      
      // Update lastRetrieval with the actually loaded summary
      this.lastRetrieval = {
        summary: toLoad[0] ?? summaries[0]!,
        summaries
      };
      
      return {
        updatedCallers: Array.from(allUpdated)
      };
    } catch {
      this.lastRetrieval = null;
      return null;
    }
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrieval) {
      return {
        sourceId: "none",
        relevanceScore: 0,
        candidateCount: 0,
        tags: ["L2-summaries"],
        goals: [],
        selectionMethod: "hierarchy"
      };
    }

    const { summary, summaries } = this.lastRetrieval;

    return {
      sourceId: `session-${summary.sessionId}`,
      relevanceScore: summary.summaryKind === "L3" ? 0.9 : 0.7, // L3 > L2
      candidateCount: summaries.length,
      tags: [summary.summaryKind, "hierarchical"],
      goals: [],
      selectionMethod: "hierarchy"
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.summariesFile);
    } catch {
      // Ignore
    }
    this.lastRetrieval = null;
  }
}
