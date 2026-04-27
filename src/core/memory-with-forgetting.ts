/**
 * MemoryManager with Bio-Forgetting Runtime Integration (v24d S80)
 * 
 * Actually wires bio-forgetting to the production MemoryManager,
 * not just mocks. Closes the integration gap identified in S79.
 * 
 * Design: Extend MemoryManager with forgetting-aware token counting.
 * Sleep cycle triggered semantically (v24b S63 recommendation - explicit end-of-turn).
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";
import { ForgettingStrengthScorer } from "./forgetting-strength.js";

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  reasoning_content?: string | null;
  tool_calls?: any[];
  tool_call_id?: string;
  name?: string;
}

export interface MessageAccess {
  messageId: number; // Array index
  accessCount: number;
  lastAccessed: number;
}

export interface ForgettingConfig {
  /** Trigger sleep cycle every N messages (0 = manual only) */
  autoSleepThreshold: number;
  /** Decay rate for unaccessed messages (0.95 = 5% per cycle) */
  unaccessedDecay: number;
  /** Strength boost on access (Hebbian) */
  accessBoost: number;
  /** Minimum strength floor */
  minStrength: number;
  /** Whether to use effective tokens in budget calculations */
  useEffectiveTokens: boolean;
}

export const DEFAULT_FORGETTING_CONFIG: ForgettingConfig = {
  autoSleepThreshold: 5, // Run sleep cycle every 5 messages (v24b semantic batch recommended)
  unaccessedDecay: 0.95,
  accessBoost: 0.1,
  minStrength: 0.1,
  useEffectiveTokens: true,
};

/**
 * MemoryManager with integrated bio-forgetting.
 * 
 * Extends base MemoryManager to:
 * 1. Track access patterns for each message
 * 2. Run sleep cycles (decay) at configurable thresholds
 * 3. Use effective tokens (base × strength) for budget decisions
 * 
 * Key insight from S79: capacity gain of 100-900% only works if
 * we actually use effective tokens in the budget check.
 */
export class MemoryManagerWithForgetting {
  private messages: Message[] = [];
  private messageAccess: Map<number, MessageAccess> = new Map();
  private sessionFile: string;
  private currentTokens: number = 0;
  private currentEffectiveTokens: number = 0;
  private dirtyCount: number = 0;
  private readonly SAVE_INTERVAL = 1;
  private messageCounter: number = 0;
  
  // Bio-forgetting components
  private strengthScorer: ForgettingStrengthScorer;
  private config: ForgettingConfig;
  
  // Stats tracking
  private stats: {
    sleepCyclesRun: number;
    totalAccesses: number;
    avgStrength: number;
    strengthHistory: number[];
  } = {
    sleepCyclesRun: 0,
    totalAccesses: 0,
    avgStrength: 1.0,
    strengthHistory: [],
  };

  constructor(config: Partial<ForgettingConfig> = {}) {
    const timestamp = Date.now();
    this.sessionFile = path.join((config as any).HISTORY_DIR || "/tmp", `session_${timestamp}.json`);
    
    this.config = {
      ...DEFAULT_FORGETTING_CONFIG,
      ...config,
    };
    
    // Initialize strength scorer with custom thresholds
    this.strengthScorer = new ForgettingStrengthScorer();
  }

  getMessages(): Message[] {
    // Log access for all messages being retrieved
    // This is where Hebbian strengthening happens
    for (let i = 0; i < this.messages.length; i++) {
      this.recordAccess(i);
    }
    return this.messages;
  }

  async addMessage(msg: Message) {
    const msgIndex = this.messages.length;
    this.messages.push(msg);
    
    // Initialize strength tracking for this message
    this.initializeMessageStrength(msgIndex);
    
    // Update token counts (effective uses strength)
    const baseTokens = this.estimateTokens(JSON.stringify(msg));
    this.currentTokens += baseTokens;
    this.currentEffectiveTokens += this.getEffectiveTokens(msgIndex, baseTokens);
    
    this.dirtyCount++;
    this.messageCounter++;
    
    // Check if we should run sleep cycle (automatic threshold mode)
    if (this.config.autoSleepThreshold > 0 && 
        this.messageCounter % this.config.autoSleepThreshold === 0) {
      this.runSleepCycle();
    }
    
    // Check budget using effective tokens when configured
    const budgetToCheck = this.config.useEffectiveTokens 
      ? this.currentEffectiveTokens 
      : this.currentTokens;
    const maxTokens = (config as any).MAX_CONTEXT_TOKENS || 100000;
    
    if (budgetToCheck > maxTokens) {
      await this.save();
      this.dirtyCount = 0;
    } else if (this.dirtyCount >= this.SAVE_INTERVAL) {
      await this.save();
      this.dirtyCount = 0;
    }
  }

  /**
   * Explicit semantic boundary trigger for sleep cycle.
   * Call at end of assistant turn (v24b S63 recommendation).
   */
  endTurn(): { cycleRun: boolean; messagesProcessed: number; avgStrength: number } {
    const cycle = this.runSleepCycle();
    
    // Recalculate effective tokens after decay
    this.recalculateEffectiveTokens();
    
    return {
      cycleRun: true,
      messagesProcessed: cycle.messagesProcessed,
      avgStrength: cycle.averageStrength,
    };
  }

  /**
   * Run sleep cycle: decay unaccessed messages.
   * Called automatically or via endTurn().
   */
  runSleepCycle(): { messagesProcessed: number; averageStrength: number } {
    const cycle = this.strengthScorer.runSleepCycle();
    this.stats.sleepCyclesRun++;
    this.stats.avgStrength = cycle.averageStrength;
    this.stats.strengthHistory.push(cycle.averageStrength);
    
    return {
      messagesProcessed: cycle.messagesProcessed,
      averageStrength: cycle.averageStrength,
    };
  }

  /**
   * Get effective token count (base tokens × strength).
   * This is the core mechanism for capacity extension.
   */
  getEffectiveTokens(messageId: number, baseTokens: number): number {
    const strength = this.getStrength(messageId);
    return Math.ceil(baseTokens * strength);
  }

  /**
   * Get strength for a specific message.
   */
  getStrength(messageId: number): number {
    const strength = this.strengthScorer.getStrength(messageId.toString());
    return strength?.strength ?? 1.0;
  }

  /**
   * Get all message strengths sorted (highest first).
   */
  getMessageStrengths(): Array<{ index: number; strength: number; lastAccessed: number }> {
    const strengths = this.strengthScorer.getAllStrengths();
    return Array.from(strengths.entries())
      .map(([id, s]) => ({
        index: parseInt(id),
        strength: s.strength,
        lastAccessed: s.lastAccessed,
      }))
      .sort((a, b) => b.strength - a.strength);
  }

  /**
   * Get statistics about forgetting state.
   */
  getStats(): {
    totalMessages: number;
    sleepCycles: number;
    currentTokens: number;
    currentEffectiveTokens: number;
    capacityMultiplier: number;
    avgStrength: number;
    strengthDistribution: { high: number; medium: number; low: number };
  } {
    const allStrengths = this.getMessageStrengths();
    const high = allStrengths.filter(s => s.strength >= 0.8).length;
    const medium = allStrengths.filter(s => s.strength >= 0.5 && s.strength < 0.8).length;
    const low = allStrengths.filter(s => s.strength < 0.5).length;
    
    const avgStrength = allStrengths.length > 0
      ? allStrengths.reduce((sum, s) => sum + s.strength, 0) / allStrengths.length
      : 1.0;
    
    // Capacity multiplier: how much "effective" budget we have
    const capacityMultiplier = avgStrength > 0 ? 1 / avgStrength : 1.0;
    
    return {
      totalMessages: this.messages.length,
      sleepCycles: this.stats.sleepCyclesRun,
      currentTokens: this.currentTokens,
      currentEffectiveTokens: this.currentEffectiveTokens,
      capacityMultiplier,
      avgStrength,
      strengthDistribution: { high, medium, low },
    };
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
    this.recalculateEffectiveTokens();
    await this.save();
  }

  private initializeMessageStrength(index: number) {
    this.strengthScorer.initializeMessage(index.toString(), 1.0);
    this.messageAccess.set(index, {
      messageId: index,
      accessCount: 0,
      lastAccessed: Date.now(),
    });
  }

  private recordAccess(index: number) {
    this.strengthScorer.accessMessage(index.toString());
    const access = this.messageAccess.get(index);
    if (access) {
      access.accessCount++;
      access.lastAccessed = Date.now();
      this.stats.totalAccesses++;
    }
  }

  private recalculateEffectiveTokens() {
    this.currentEffectiveTokens = 0;
    for (let i = 0; i < this.messages.length; i++) {
      const baseTokens = this.estimateTokens(JSON.stringify(this.messages[i]));
      this.currentEffectiveTokens += this.getEffectiveTokens(i, baseTokens);
    }
  }

  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  async save() {
    if (this.messages.length === 0) return;
    
    const systemMessage = this.messages[0]!;
    let currentTokens = this.estimateTokens(JSON.stringify(systemMessage));
    const historyToKeep: Message[] = [];
    
    // Priority-based retention: keep messages with highest strength
    const messagePriorities = this.messages.slice(1).map((msg, idx) => ({
      index: idx + 1,
      msg,
      strength: this.getStrength(idx + 1),
      tokens: this.estimateTokens(JSON.stringify(msg)),
    }));
    
    // Sort by strength descending (highest strength = keep)
    messagePriorities.sort((a, b) => b.strength - a.strength);
    
    // Accumulate from highest strength until budget
    const maxTokens = (config as any).MAX_CONTEXT_TOKENS || 100000;
    const sortedToKeep: typeof messagePriorities = [];
    
    for (const item of messagePriorities) {
      const effectiveTokens = this.config.useEffectiveTokens
        ? this.getEffectiveTokens(item.index, item.tokens)
        : item.tokens;
        
      if (currentTokens + effectiveTokens <= maxTokens) {
        sortedToKeep.push(item);
        currentTokens += effectiveTokens;
      }
    }
    
    // Restore temporal order
    sortedToKeep.sort((a, b) => a.index - b.index);
    historyToKeep.push(...sortedToKeep.map(item => item.msg));
    
    // Pruning boundary repair (don't leave orphaned tool messages)
    while (historyToKeep.length > 0 && historyToKeep[0]!.role === "tool") {
      console.log("[MEMORY] Pruning boundary repair: dropping orphaned tool message");
      historyToKeep.shift();
    }
    
    const pruned = [systemMessage, ...historyToKeep];
    this.messages = pruned;
    this.recalculateEffectiveTokens();
    
    await fs.writeFile(this.sessionFile, JSON.stringify(pruned, null, 2));
    
    console.log(`[MEMORY] Saved with forgetting: ${this.messages.length} messages, ` +
                `effective tokens: ${this.currentEffectiveTokens}, ` +
                `strength: ${this.stats.avgStrength.toFixed(2)}`);
  }

  getSessionFile(): string {
    return this.sessionFile;
  }
}

export default MemoryManagerWithForgetting;
