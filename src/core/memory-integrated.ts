import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";
import { SurvivalScorerV2, CROSSOVER_SURVIVAL_CONFIG } from "./continuous-existence/survival-score-v2";

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  reasoning_content?: string | null;
  tool_calls?: any[];
  tool_call_id?: string;
  name?: string;
  timestamp?: number;
}

export interface MemoryManagerOptions {
  useSurvivalScoring?: boolean;
  survivalConfig?: typeof CROSSOVER_SURVIVAL_CONFIG;
  currentPhase?: string;
}

export class MemoryManager {
  private messages: Message[] = [];
  private sessionFile: string;
  private currentTokens: number = 0;
  private dirtyCount: number = 0;
  private readonly SAVE_INTERVAL = 1;
  private survivalScorer: SurvivalScorerV2;
  private useSurvivalScoring: boolean;

  constructor(options: MemoryManagerOptions = {}) {
    const timestamp = Date.now();
    this.sessionFile = path.join(config.HISTORY_DIR, `session_${timestamp}.json`);
    
    this.useSurvivalScoring = options.useSurvivalScoring ?? true;
    this.survivalScorer = new SurvivalScorerV2(
      options.survivalConfig || CROSSOVER_SURVIVAL_CONFIG,
      options.currentPhase || "general"
    );
  }

  getMessages(): Message[] {
    return this.messages;
  }

  async addMessage(msg: Message) {
    if (!msg.timestamp) {
      msg.timestamp = Date.now();
    }
    this.messages.push(msg);
    this.currentTokens += this.estimateTokens(JSON.stringify(msg));
    this.dirtyCount++;

    if (this.currentTokens > config.MAX_CONTEXT_TOKENS) {
      await this.save(); // Pruning required
      this.dirtyCount = 0;
    } else if (this.dirtyCount >= this.SAVE_INTERVAL) {
      await this.save();
      this.dirtyCount = 0;
    }
  }

  /**
   * Surgical Memory Rewind: Removes the last assistant message and everything after it.
   */
  async rewind() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i];
      if (msg && msg.role === "assistant") {
        console.log(`[MEMORY] Rewinding: Removing corrupted assistant message at index ${i}`);
        this.messages.splice(i);
        break;
      }
    }
    // Re-calculate token count after rewind
    this.currentTokens = this.messages.reduce((sum, m) => sum + this.estimateTokens(JSON.stringify(m)), 0);
    await this.save();
  }

  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  async save() {
    if (this.messages.length === 0) return;

    let pruned: Message[];

    if (this.useSurvivalScoring && this.messages.length > 10) {
      // Use survival scoring for intelligent pruning
      const systemMessage = this.messages.find(m => m.role === "system");
      const nonSystemMessages = this.messages.filter(m => m.role !== "system");
      
      // Calculate budget: keep system message + as many others as fit
      const systemTokens = systemMessage ? this.estimateTokens(JSON.stringify(systemMessage)) : 0;
      const budget = config.MAX_CONTEXT_TOKENS - systemTokens;

      // Select messages by survival score
      const { selected, scores } = this.survivalScorer.selectMessages(
        nonSystemMessages,
        budget,
        (text) => this.estimateTokens(text)
      );

      // Log selection for debugging
      const prunedCount = nonSystemMessages.length - selected.length;
      if (prunedCount > 0) {
        const avgScore = Array.from(scores.values())
          .reduce((sum, s) => sum + s.total, 0) / scores.size;
        console.log(`[MEMORY] Survival pruning: kept ${selected.length}/${nonSystemMessages.length} messages (avg score: ${avgScore.toFixed(3)})`);
      }

      // Combine: system first, then selected (already sorted chronologically)
      pruned = systemMessage ? [systemMessage, ...selected] : selected;
    } else {
      // Fallback: keep recent messages (original behavior for small sessions)
      const systemMessage = this.messages[0]!;
      let currentTokens = this.estimateTokens(JSON.stringify(systemMessage));
      const historyToKeep: Message[] = [];

      // Accumulate from end until limit
      for (let i = this.messages.length - 1; i > 0; i--) {
        const msg = this.messages[i];
        if (!msg) continue;
        const msgTokens = this.estimateTokens(JSON.stringify(msg));
        if (currentTokens + msgTokens > config.MAX_CONTEXT_TOKENS) break;
        historyToKeep.unshift(msg);
        currentTokens += msgTokens;
      }

      // C1: Repair pruning boundary to prevent orphaned tool messages
      while (historyToKeep.length > 0 && historyToKeep[0]!.role === "tool") {
        console.log("[MEMORY] Pruning boundary repair: dropping orphaned tool message");
        historyToKeep.shift();
      }

      pruned = [systemMessage, ...historyToKeep];
    }

    this.messages = pruned;
    this.currentTokens = this.messages.reduce((sum, m) => sum + this.estimateTokens(JSON.stringify(m)), 0);
    await fs.writeFile(this.sessionFile, JSON.stringify(pruned, null, 2));
  }

  getSessionFile(): string {
    return this.sessionFile;
  }

  /**
   * Get the last n messages for context building
   */
  getRecentMessages(n: number): Message[] {
    return this.messages.slice(-n);
  }

  /**
   * Get statistics about current memory state
   */
  getStats() {
    return {
      messageCount: this.messages.length,
      tokenCount: this.currentTokens,
      tokenLimit: config.MAX_CONTEXT_TOKENS,
      utilization: this.currentTokens / config.MAX_CONTEXT_TOKENS,
      sessionFile: this.sessionFile
    };
  }
}
