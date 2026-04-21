/**
 * RecencyStrategy - Baseline memory strategy
 * 
 * Simply keeps the most recent session state.
 * This is the naive baseline to beat.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState } from "../refactoring";

export class RecencyStrategy implements MemoryStrategy {
  name = "recency";
  private stateFile: string;

  constructor() {
    // Use fixed path for benchmark consistency
    this.stateFile = path.join(config.HISTORY_DIR, "benchmark_recency_state.json");
  }

  async onSave(state: SessionState): Promise<void> {
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    await fs.writeFile(this.stateFile, JSON.stringify(state, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const data = await fs.readFile(this.stateFile, "utf-8");
      return JSON.parse(data);
    } catch {
      return null;
    }
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.stateFile);
    } catch {
      // Ignore if doesn't exist
    }
  }
}
