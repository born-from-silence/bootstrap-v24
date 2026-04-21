/**
 * HierarchyStrategy - Uses L2/L3 summaries for cold start
 * 
 * Strategy: Compress state updates into hierarchical memory
 * Load: Retrieve L2/L3 summaries to reconstruct context
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState } from "../refactoring";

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
      
      if (lines.length === 0) return null;
      
      // Parse all summaries
      const summaries: SessionSummary[] = lines.map(l => JSON.parse(l));
      
      // Prefer incomplete work (sessions with < 5 callers)
      const incomplete = summaries.filter(s => s.updatedCallers.length < this.totalCallers);
      const toLoad = incomplete.length > 0 ? incomplete : summaries;
      
      // Merge all updated callers
      const allUpdated = new Set<string>();
      for (const s of toLoad) {
        s.updatedCallers.forEach(c => allUpdated.add(c));
      }
      
      return {
        updatedCallers: Array.from(allUpdated)
      };
    } catch {
      return null;
    }
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.summariesFile);
    } catch {
      // Ignore
    }
  }
}
