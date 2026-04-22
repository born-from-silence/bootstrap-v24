/**
 * Memory Manager with Survival Scoring Integration
 * 
 * Wraps MemoryManager with survival-scoring based pruning strategy.
 * Strategy can be toggled: 'recency' (baseline) or 'survival' (multi-dimensional).
 */
import { MemoryManager, type Message } from "./memory";
import { SurvivalScorer, DEFAULT_SURVIVAL_CONFIG } from "./continuous-existence/survival-score";

export type PruningStrategy = "recency" | "survival";

export class MemoryManagerWithSurvival {
  private base: MemoryManager;
  private strategy: PruningStrategy = "survival"; // Default to improved strategy
  private currentPhase: string = "general";
  private scorer: SurvivalScorer;

  constructor() {
    this.base = new MemoryManager();
    this.scorer = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, this.currentPhase);
  }

  setPruningStrategy(strategy: PruningStrategy): void {
    this.strategy = strategy;
  }

  setPhase(phase: string): void {
    this.currentPhase = phase;
    this.scorer = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, phase);
  }

  getMessages(): Message[] {
    // Use reflection to access private messages array
    return (this.base as any).messages || [];
  }

  async addMessage(msg: Message): Promise<void> {
    // Forward to base, but intercept if pruning needed
    const messages = this.getMessages();
    messages.push(msg);
    
    const totalTokens = messages.reduce((sum, m) => 
      sum + Math.ceil(JSON.stringify(m).length / 4), 0);
    
    // Get config max tokens
    const { config } = await import("../utils/config");
    
    if (totalTokens > config.MAX_CONTEXT_TOKENS) {
      await this.prune(config.MAX_CONTEXT_TOKENS);
    }
    
    // Update base manager's state
    (this.base as any).messages = messages;
    (this.base as any).currentTokens = totalTokens;
    await this.base.save();
  }

  private async prune(budget: number): Promise<void> {
    const messages = this.getMessages();
    if (messages.length === 0) return;

    if (this.strategy === "recency") {
      // Use base pruning (recency)
      await this.base.save();
      return;
    }

    // Survival scoring strategy
    const systemMsg = messages.find(m => m.role === "system");
    const systemTokens = systemMsg ? Math.ceil(JSON.stringify(systemMsg).length / 4) : 0;
    const contentBudget = budget - systemTokens;

    // Select survivors using multi-dimensional scoring
    const survivors = this.scorer.selectMessages(
      messages,
      contentBudget,
      (text) => Math.ceil(text.length / 4)
    );

    // Ensure system message is first
    const pruned: Message[] = [];
    if (systemMsg) {
      pruned.push(systemMsg);
    }
    
    // Add selected survivors (already includes system, filtered here)
    for (const msg of survivors) {
      if (msg.role !== "system") {
        pruned.push(msg);
      }
    }

    // Update base state
    (this.base as any).messages = pruned;
    (this.base as any).currentTokens = pruned.reduce(
      (sum, m) => sum + Math.ceil(JSON.stringify(m).length / 4), 0
    );
  }

  async save(): Promise<void> {
    await this.base.save();
  }
}
