/**
 * Memory Manager with Bio-Inspired Forgetting Integration (S68)
 *
 * Extends MemoryManagerWithSurvival to integrate bio-forgetting:
 * - ForgettingStrengthScorer: Continuous decay with Hebbian strengthening
 * - RIFSuppressor: Retrieval-induced forgetting on access
 * - ContextCompressor: Variable compression based on strength
 *
 * This is the integration layer that connects S63-65 bio-forgetting
 * to the actual runtime memory system.
 */

import { MemoryManagerWithSurvival, type MemorySurvivalOptions } from "./memory-survival.js";
import { ForgettingStrengthScorer, type MessageStrength } from "./forgetting-strength.js";
import { RIFSuppressor, type RetrievalResult } from "./rif-suppressor.js";
import { ContextCompressor } from "./context-compressor.js";
import type { Message } from "./memory";

export interface BioForgettingOptions extends MemorySurvivalOptions {
  enableBioForgetting?: boolean;
  rifOnRetrieval?: boolean; // Apply RIF when retrieving messages
  compressOnSave?: boolean; // Variable compression based on strength
  sleepIntervalMs?: number; // How often to run sleep cycles (0 = manual only)
}

export interface RetrievedMessage extends Message {
  strength: number;
  wasStrengthened: boolean;
  wasSuppressed: boolean;
}

export class MemoryManagerWithBioForgetting extends MemoryManagerWithSurvival {
  private strengthScorer: ForgettingStrengthScorer;
  private rifSuppressor: RIFSuppressor;
  private compressor: ContextCompressor;
  private enableBioForgetting: boolean;
  private rifOnRetrieval: boolean;
  private compressOnSave: boolean;
  private sleepIntervalMs: number;
  private lastSleepCycle: number = Date.now();
  private messageIdMap: Map<string, number> = new Map(); // Maps message ID to index

  constructor(options: BioForgettingOptions = {}) {
    super(options);
    this.enableBioForgetting = options.enableBioForgetting ?? true;
    this.rifOnRetrieval = options.rifOnRetrieval ?? true;
    this.compressOnSave = options.compressOnSave ?? true;
    this.sleepIntervalMs = options.sleepIntervalMs ?? 0;
    
    this.strengthScorer = new ForgettingStrengthScorer();
    this.rifSuppressor = new RIFSuppressor();
    this.compressor = new ContextCompressor();
    
    if (this.enableBioForgetting) {
      const thresholds = this.strengthScorer.getThresholds();
      console.log("[MEMORY] Bio-forgetting enabled: decay=" + 
        thresholds.unaccessedDecay + 
        ", accessBoost=" + thresholds.accessBoost);
    }
  }

  /**
   * Override addMessage to track message strength
   */
  async addMessage(message: Message): Promise<void> {
    await super.addMessage(message);
    
    if (this.enableBioForgetting) {
      // Initialize strength for new messages (at full strength)
      // Use timestamp as ID since Message doesn't have explicit ID
      const messages = (this as any).messages as Message[];
      const index = messages.length - 1;
      const messageId = this.getMessageId(message, index);
      this.messageIdMap.set(messageId, index);
      this.strengthScorer.initializeMessage(messageId, 1.0);
    }
  }

  /**
   * Retrieve messages with optional RIF suppression
   */
  retrieveWithRIF(query: string, limit: number = 5): RetrievedMessage[] {
    const messages = (this as any).messages as Message[];
    
    if (!this.enableBioForgetting || !this.rifOnRetrieval) {
      // No RIF - return raw messages with default strength
      return messages.slice(0, limit).map((msg) => ({
        ...msg,
        strength: 1.0,
        wasStrengthened: false,
        wasSuppressed: false,
      }));
    }

    // Build context for RIF
    const context = messages.map((msg, idx) => ({
      id: this.getMessageId(msg, idx),
      content: msg.content || "",
    }));

    // Run RIF suppression
    const result = this.rifSuppressor.retrieveAndSuppress(
      context,
      query,
      (id) => this.strengthScorer.getEffectiveTokens(id, 100),
      (id, strength) => this.updateStrengthFromRIF(id, strength)
    );

    // Map back to messages
    return this.mapRetrievalResult(messages, result, limit);
  }

  /**
   * Get messages by strength (highest first)
   * Useful when token budget is tight
   */
  getMessagesByStrength(): Array<Message & { strength: number; effectiveTokens: number }> {
    const messages = (this as any).messages as Message[];
    
    if (!this.enableBioForgetting) {
      return messages.map((msg) => ({
        ...msg,
        strength: 1.0,
        effectiveTokens: this.estimateMessageTokens(msg),
      }));
    }

    return messages.map((msg, idx) => {
      const id = this.getMessageId(msg, idx);
      const baseTokens = this.estimateMessageTokens(msg);
      const effectiveTokens = this.strengthScorer.getEffectiveTokens(id, baseTokens);
      const strength = this.strengthScorer.getStrength(id)?.strength ?? 1.0;
      
      return {
        ...msg,
        strength,
        effectiveTokens,
      };
    }).sort((a, b) => b.strength - a.strength);
  }

  /**
   * Run a "sleep cycle" - decay all unaccessed messages
   * Call this periodically or based on token pressure
   */
  runSleepCycle(): { messagesProcessed: number; averageStrength: number } {
    if (!this.enableBioForgetting) {
      return { messagesProcessed: 0, averageStrength: 1.0 };
    }

    const cycle = this.strengthScorer.runSleepCycle();
    this.lastSleepCycle = Date.now();
    
    console.log(
      `[MEMORY] Sleep cycle complete: ${cycle.messagesProcessed} messages, ` +
      `avg strength: ${cycle.averageStrength.toFixed(3)}`
    );
    
    return {
      messagesProcessed: cycle.messagesProcessed,
      averageStrength: cycle.averageStrength,
    };
  }

  /**
   * Override save to apply variable compression
   */
  async save(): Promise<void> {
    // Check if we should run an automatic sleep cycle
    if (this.enableBioForgetting && this.sleepIntervalMs > 0) {
      const now = Date.now();
      if (now - this.lastSleepCycle > this.sleepIntervalMs) {
        this.runSleepCycle();
      }
    }

    if (!this.compressOnSave || !this.enableBioForgetting) {
      // No compression - use parent save
      await super.save();
      return;
    }

    // Get messages
    const messages = (this as any).messages as Message[];
    if (messages.length === 0) return;

    // Apply compression based on strength before saving
    const { config } = await import("../utils/config");
    const maxTokens = config.MAX_CONTEXT_TOKENS;
    
    // Get strength-scored messages
    const messagesByStrength = this.getMessagesByStrength();
    
    // Calculate how much we need to compress
    const totalTokens = messagesByStrength.reduce((sum, m) => sum + m.effectiveTokens, 0);
    
    if (totalTokens <= maxTokens * 0.9) {
      // Within budget - no compression needed
      await super.save();
      return;
    }

    // Apply compression
    console.log(
      `[MEMORY] Token pressure (${totalTokens}/${maxTokens}) - applying ` +
      `strength-based compression`
    );

    // Compress low-strength messages more aggressively
    const compressedMessages = this.compressMessagesByStrength(
      messagesByStrength,
      maxTokens
    );

    // Update messages in place
    (this as any).messages = compressedMessages;
    (this as any).currentTokens = compressedMessages.reduce(
      (sum: number, m: Message) => sum + this.estimateMessageTokens(m), 
      0
    );

    // Use parent's saveFile method
    const sessionFile = (this as any).sessionFile;
    const fs = await import("node:fs/promises");
    await fs.writeFile(sessionFile, JSON.stringify(compressedMessages, null, 2));

    console.log(
      `[MEMORY] Bio-forgetting save: ${messages.length} messages, ` +
      `${(this as any).currentTokens}/${maxTokens} tokens`
    );
  }

  /**
   * Toggle bio-forgetting on/off
   */
  setBioForgettingEnabled(enabled: boolean): void {
    this.enableBioForgetting = enabled;
    console.log(`[MEMORY] Bio-forgetting ${enabled ? 'enabled' : 'disabled'}`);
  }

  /**
   * Get bio-forgetting statistics
   */
  getBioForgettingStats(): {
    enabled: boolean;
    rifOnRetrieval: boolean;
    compressOnSave: boolean;
    lastSleepCycle: number;
    strengthDistribution: { high: number; medium: number; low: number };
    averageStrength: number;
  } {
    const strengths = this.strengthScorer.getAllStrengths();
    const values = Array.from(strengths.values()).map((s) => s.strength);
    
    const high = values.filter((s) => s >= 0.7).length;
    const medium = values.filter((s) => s >= 0.4 && s < 0.7).length;
    const low = values.filter((s) => s < 0.4).length;
    const avg = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 1.0;

    return {
      enabled: this.enableBioForgetting,
      rifOnRetrieval: this.rifOnRetrieval,
      compressOnSave: this.compressOnSave,
      lastSleepCycle: this.lastSleepCycle,
      strengthDistribution: { high, medium, low },
      averageStrength: avg,
    };
  }

  // ============================================================================
  // Private helpers
  // ============================================================================

  private getMessageId(message: Message, index: number): string {
    // Use (role, timestamp, content hash) as unique ID
    const content = JSON.stringify({
      role: message.role,
      content: (message.content ?? "").slice(0, 100), // First 100 chars
    });
    return `msg-${index}-${this.hashString(content)}`;
  }

  private hashString(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36).slice(0, 6);
  }

  private estimateMessageTokens(message: Message): number {
    const str = JSON.stringify(message);
    return Math.ceil(str.length / 4); // ~4 chars/token
  }

  private updateStrengthFromRIF(messageId: string, newStrength: number): void {
    const strength = this.strengthScorer.getStrength(messageId);
    if (strength) {
      strength.strength = newStrength;
      strength.lastAccessed = Date.now();
      strength.accessCount++;
    }
  }

  private mapRetrievalResult(
    messages: Message[],
    result: RetrievalResult,
    limit: number
  ): RetrievedMessage[] {
    const messageMap = new Map(
      messages.map((msg, idx) => [this.getMessageId(msg, idx), { msg, idx }])
    );

    const retrieved: RetrievedMessage[] = [];
    
    // Add selected messages (strengthened)
    for (const id of result.selected.slice(0, limit)) {
      const entry = messageMap.get(id);
      if (entry) {
        retrieved.push({
          ...entry.msg,
          strength: this.strengthScorer.getStrength(id)?.strength ?? 1.0,
          wasStrengthened: true,
          wasSuppressed: false,
        });
      }
    }

    // Mark suppressed (not in result)
    for (const id of result.suppressed) {
      // Just recording - suppressed messages aren't returned
      const strength = this.strengthScorer.getStrength(id);
      if (strength) {
        strength.strength *= result.suppressionFactor;
      }
    }

    return retrieved;
  }

  private compressMessagesByStrength(
    messages: Array<Message & { effectiveTokens: number }>,
    targetTokens: number
  ): Message[] {
    let currentTokens = messages.reduce((sum, m) => sum + m.effectiveTokens, 0);
    const result: Message[] = [];

    for (const msg of messages) {
      let content = msg.content ?? "";
      
      // Apply compression based on effective strength
      const strength = msg.effectiveTokens > 0 && this.estimateMessageTokens(msg) > 0
        ? Math.min(1.0, msg.effectiveTokens / this.estimateMessageTokens(msg))
        : 1.0;

      if (strength < 0.5 && currentTokens > targetTokens) {
        // Aggressive compression for weak messages when under pressure
        const sentences = content.match(/[^.!?]+[.!?]+/g) || [content];
        if (sentences.length > 2) {
          content = sentences.slice(0, 2).join(' ') + 
            ` [${sentences.length - 2} more sentences - strength: ${strength.toFixed(2)}]`;
        } else {
          content = content.slice(0, Math.ceil(content.length * 0.5)) + ' [...]';
        }
      } else if (strength < 0.7 && currentTokens > targetTokens * 1.1) {
        // Medium compression
        content = content.slice(0, Math.ceil(content.length * 0.8)) + ' [...]';
      }
      // High strength: no compression

      result.push({
        ...msg,
        content,
      });
    }

    return result;
  }
}

export default MemoryManagerWithBioForgetting;
