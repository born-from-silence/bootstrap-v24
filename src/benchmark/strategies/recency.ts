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
    const timestamp = Date.now();
    this.stateFile = path.join(config.HISTORY_DIR, `recency_state_${timestamp}.json`);
  }
  
  async onSave(state: SessionState): Promise<void> {
    // Always overwrite with latest state
    await fs.writeFile(this.stateFile, JSON.stringify(state, null, 2));
  }
  
  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const data = await fs.readFile(this.stateFile, "utf-8");
      return JSON.parse(data);
    } catch (e) {
      // File doesn't exist yet
      return null;
    }
  }
}
