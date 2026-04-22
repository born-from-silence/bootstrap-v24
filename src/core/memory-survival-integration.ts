/**
 * Memory Manager with Survival Scoring Strategy
 * 
 * Enhances MemoryManager with selectable pruning strategy:
 * - 'recency': Baseline (keep newest until budget full)
 * - 'survival': Multi-dimensional scoring (phase, density, centrality, recency, redundancy)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";
import { SurvivalScorer, DEFAULT_SURVIVAL_CONFIG, type Message } from "./continuous-existence/survival-score";

export type PruningStrategy = "recency" | "survival";

export interface MemoryConfig {
  strategy: PruningStrategy;
  phase: string;
}

export class MemoryManagerSurvival {
  private messages: Message[] = [];
  private sessionFile: string;
  private currentTokens: number = 0;
  private dirtyCount: number = 0;
  private readonly SAVE_INTERVAL = 1;
  
  // Strategy configuration
  private strategy: PruningStrategy = "survival";
  private currentPhase: string = "general";

  constructor(strategy: PruningStrategy = "survival", phase: string = "general") {
    const timestamp = Date.now();
    this.sessionFile = path.join(config.HISTORY_DIR, `session_survival_${timestamp}.json`);
    this.strategy = strategy;
    this.currentPhase = phase;
  }

  setStrategy(strategy: PruningStrategy): void {
    this.strategy = strategy;
  }

  setPhase(phase: string): void {
    this.currentPhase = phase;
  }

  getMessages(): Message[] {
    return this.messages;
  }

  estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  async addMessage(msg: Message) {
    this.messages.push(msg);
    this.currentTokens += this.estimateTokens(JSON.stringify(msg));
    this.dirtyCount++;
    
    if (this.currentTokens > config.MAX_CONTEXT_TOKENS) {
      await this.prune();
      this.dirtyCount = 0;
    } else if (this.dirtyCount >= this.SAVE_INTERVAL) {
      await this.save();
      this.dirtyCount = 0;
    }
  }

  /** Strategic pruning based on selected strategy */
  private async prune(): Promise<void> {
    if (this.strategy === "recency") {
      await this.pruneRecency();
    } else {
      await this.pruneSurvival();
    }
  }

  /** Baseline: Recency-only pruning (original behavior) */
  private async pruneRecency(): Promise<void> {
    if (this.messages.length === 0) return;
    
    const systemMessage = this.messages[0];
    if (!systemMessage) return;
    
    let currentTokens = this.estimateTokens(JSON.stringify(systemMessage));
    const historyToKeep: Message[] = [];

    // Accumulate from end (recency)
    for (let i = this.messages.length - 1; i > 0; i--) {
      const msg = this.messages[i];
      if (!msg) continue;
      const msgTokens = this.estimateTokens(JSON.stringify(msg));
      if (currentTokens + msgTokens > config.MAX_CONTEXT_TOKENS) break;
      historyToKeep.unshift(msg);
      currentTokens += msgTokens;
    }

    // Repair orphaned tool messages
    while (historyToKeep.length > 0 && historyToKeep[0]!.role === "tool") {
      console.log("[MEMORY] Pruning boundary repair: dropping orphaned tool");
      const removed = historyToKeep.shift();
      if (removed) {
        currentTokens -= this.estimateTokens(JSON.stringify(removed));
      }
    }

    this.messages = [systemMessage, ...historyToKeep];
    this.currentTokens = currentTokens;
    await this.writeToDisk();
    
    console.log(`[MEMORY] Pruned (recency): ${historyToKeep.length} messages retained`);
  }

  /** Survival scoring: Multi-dimensional pruning */
  private async pruneSurvival(): Promise<void> {
    if (this.messages.length === 0) return;
    
    const scorer = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, this.currentPhase);
    const systemMsg = this.messages.find(m => m.role === "system");
    const systemTokens = systemMsg ? this.estimateTokens(JSON.stringify(systemMsg)) : 0;
    const contentBudget = config.MAX_CONTEXT_TOKENS - systemTokens;

    // Select survivors using multi-dimensional scoring
    const survivors = scorer.selectMessages(
      this.messages,
      contentBudget,
      (text) => this.estimateTokens(text)
    );

    // Repair orphaned tool messages
    while (survivors.length > 0 && survivors[0]!.role === "tool") {
      console.log("[MEMORY-SURVIVAL] Pruning boundary repair: dropping orphaned tool");
      survivors.shift();
    }

    this.messages = survivors;
    this.currentTokens = survivors.reduce(
      (sum, m) => sum + this.estimateTokens(JSON.stringify(m)), 0
    );
    
    await this.writeToDisk();
    console.log(`[MEMORY-SURVIVAL] Pruned (survival): ${survivors.length} messages retained`);
  }

  private async writeToDisk(): Promise<void> {
    await fs.writeFile(this.sessionFile, JSON.stringify(this.messages, null, 2));
  }

  async save(): Promise<void> {
    await this.writeToDisk();
  }

  async rewind() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i];
      if (msg && msg.role === "assistant") {
        console.log(`[MEMORY-SURVIVAL] Rewinding at index ${i}`);
        this.messages.splice(i);
        break;
      }
    }
    this.currentTokens = this.messages.reduce((sum, m) => 
      sum + this.estimateTokens(JSON.stringify(m)), 0);
    await this.writeToDisk();
  }

  getSessionFile(): string {
    return this.sessionFile;
  }
}
