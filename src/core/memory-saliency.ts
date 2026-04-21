/**
 * MemoryManager with Saliency-Based Pruning
 * 
 * Extension of MemoryManager that uses SaliencyScorer for pruning decisions.
 * Maintains backward compatibility - can toggle between recency and saliency.
 */

import { MemoryManager, type Message } from "./memory.js";
import { SaliencyScorer } from "./saliency.js";

export interface SaliencyMemoryOptions {
  /** Use saliency-based pruning instead of recency */
  useSaliency: boolean;
  /** Minimum score threshold for keeping (0-100) */
  minScoreThreshold: number;
}

export class SaliencyMemoryManager extends MemoryManager {
  private scorer: SaliencyScorer;
  private useSaliency: boolean;
  private minScoreThreshold: number;
  private messageScores: Map<Message, number> = new Map();

  constructor(options: Partial<SaliencyMemoryOptions> = {}) {
    super();
    this.scorer = new SaliencyScorer();
    this.useSaliency = options.useSaliency ?? false;
    this.minScoreThreshold = options.minScoreThreshold ?? 30;
  }

  /**
   * Add message with saliency scoring
   */
  async addMessage(msg: Message): Promise<void> {
    // Score the message before adding
    const score = this.scorer.score(msg);
    this.messageScores.set(msg, score.total);
    
    // Call parent implementation
    await super.addMessage(msg);
  }

  /**
   * Override save to use saliency-based pruning
   */
  async save(): Promise<void> {
    if (!this.useSaliency) {
      // Fall back to default recency pruning
      return super.save();
    }

    // Saliency-based pruning
    await this.saveWithSaliency();
  }

  private async saveWithSaliency(): Promise<void> {
    const messages = this.getMessages();
    if (messages.length === 0) return;

    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const { config } = await import("../utils/config.js");

    // Use SaliencyScorer to select messages
    const pruned = this.scorer.selectTopMessages(
      messages,
      config.MAX_CONTEXT_TOKENS,
      (text: string) => Math.ceil(text.length / 4)
    );

    // Update internal state
    // This is a hack - we need to modify the parent's private state
    // In actual implementation, MemoryManager would expose this
    
    // Write to file
    const sessionFile = path.join(config.HISTORY_DIR, `session_${Date.now()}.json`);
    await fs.writeFile(sessionFile, JSON.stringify(pruned, null, 2));
  }

  /**
   * Toggle between recency and saliency pruning
   */
  setPruningStrategy(strategy: "recency" | "saliency"): void {
    this.useSaliency = strategy === "saliency";
    console.log(`[MEMORY] Switched to ${strategy}-based pruning`);
  }

  /**
   * Get saliency scores for debugging/analysis
   */
  getMessageScores(): Array<{ message: Message; score: number }> {
    return Array.from(this.messageScores.entries()).map(([msg, score]) => ({
      message: msg,
      score
    }));
  }

  /**
   * Export messages that would be kept under saliency pruning
   */
  previewSaliencyPruning(): Message[] {
    const messages = this.getMessages();
    return this.scorer.selectTopMessages(
      messages,
      100000, // Use default limit
      (text: string) => Math.ceil(text.length / 4)
    );
  }
}

// Factory function for easy instantiation
export function createMemoryManager(
  strategy: "recency" | "saliency" = "recency"
): MemoryManager | SaliencyMemoryManager {
  if (strategy === "saliency") {
    return new SaliencyMemoryManager({ useSaliency: true });
  }
  return new MemoryManager();
}
