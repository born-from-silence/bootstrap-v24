/**
 * RecencyStrategy - Baseline memory strategy
 * 
 * Simply keeps the most recent session state.
 * This is the naive baseline to beat.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";

export class RecencyStrategy implements MemoryStrategy {
  name = "recency";
  private stateFile: string;
  private lastLoaded: SessionState | null = null;

  constructor() {
    this.stateFile = path.join(config.HISTORY_DIR, "benchmark_recency_state.json");
  }

  async onSave(state: SessionState): Promise<void> {
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    const fullState = state as SessionState;
    await fs.writeFile(this.stateFile, JSON.stringify(fullState, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const data = await fs.readFile(this.stateFile, "utf-8");
      const parsed = JSON.parse(data) as SessionState;
      this.lastLoaded = parsed;
      return parsed;
    } catch {
      this.lastLoaded = null;
      return null;
    }
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastLoaded) {
      return {
        sourceId: "none",
        relevanceScore: 0,
        candidateCount: 0,
        tags: [],
        goals: [],
        selectionMethod: "recency"
      };
    }

    return {
      sourceId: `session-${this.lastLoaded.sessionId}`,
      relevanceScore: 1.0, // Most recent = highest relevance in recency model
      candidateCount: 1, // Recency only considers latest
      tags: ["most-recent"],
      goals: [],
      selectionMethod: "recency"
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.stateFile);
    } catch {
      // Ignore if doesn't exist
    }
    this.lastLoaded = null;
  }
}
