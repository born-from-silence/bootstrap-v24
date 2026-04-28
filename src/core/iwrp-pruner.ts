/**
 * IWRP Pruner: Importance-Weighted Reservoir Pruning
 * 
 * Integration layer combining:
 * - Importance scoring (5-factor proxy Fisher)
 * - Weighted reservoir sampling (A-Chao)
 * - Context-aware weight adjustment (via ContextAuthorityLayer)
 * 
 * NOVEL: First implementation of predicted-utility pruning with
 * streaming selection for LLM context windows.
 */

import {
  MessageFeatures,
  ImportanceWeights,
  DEFAULT_WEIGHTS,
  computeImportance,
  updateFeatures,
  hyperbolicDecay
} from "./importance-scorer.js";

import { WeightedReservoir } from "./reservoir-sampler.js";

export interface IWRPMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  
  // Optional epistemic metadata
  confidence?: number;
  contradictionSeverity?: number;
}

export interface IWRPConfig {
  contextLimit: number;      // Max messages in context
  reservoirSize: number;     // Prune to this many
  weights: ImportanceWeights;
  halfLifeMs: number;        // Temporal decay rate
}

export const DEFAULT_CONFIG: IWRPConfig = {
  contextLimit: 10000,
  reservoirSize: 8000,       // Keep 80% under limit
  weights: DEFAULT_WEIGHTS,
  halfLifeMs: 3600000        // 1 hour
};

/**
 * IWRP Pruner
 * 
 * Maintains weighted reservoir of conversation history,
 * updating importance scores and pruning when capacity exceeded.
 */
export class IWRPPruner {
  private reservoir: WeightedReservoir<EnrichedMessage>;
  private messageMap: Map<string, EnrichedMessage> = new Map();
  private config: IWRPConfig;
  private currentContext: string[] = [];  // IDs of messages in current window
  
  constructor(config: Partial<IWRPConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.reservoir = new WeightedReservoir<EnrichedMessage>(this.config.reservoirSize);
  }

  /**
   * Add a new message to the conversation
   * @param message The new message
   * @returns true if pruned, false otherwise
   */
  addMessage(message: IWRPMessage): boolean {
    const now = Date.now();
    
    // Create enriched message with initial features
    const enriched: EnrichedMessage = {
      ...message,
      features: {
        id: message.id,
        role: message.role,
        content: message.content,
        timestamp: message.timestamp,
        accessCount: 1,  // New message has been accessed once (creation)
        lastAccessTime: now,
        bridgeCount: this.countCrossReferences(message),
        responseEntropy: 0
      }
    };

    // Compute importance score
    const importance = computeImportance(
      enriched.features,
      now,
      this.config.weights
    );

    // Add to reservoir with importance weight
    this.reservoir.process(enriched, importance);
    this.messageMap.set(message.id, enriched);

    // Update current context
    this.currentContext.push(message.id);

    // Check if pruning needed
    if (this.currentContext.length > this.config.contextLimit) {
      this.prune();
      return true;
    }

    return false;
  }

  /**
   * Access a message (increases its importance)
   * @param messageId ID of accessed message
   */
  accessMessage(messageId: string): void {
    const msg = this.messageMap.get(messageId);
    if (!msg) return;

    const now = Date.now();
    
    // Update features
    msg.features.accessCount++;
    msg.features.lastAccessTime = now;
    
    // Recompute importance
    const newImportance = computeImportance(
      msg.features,
      now,
      this.config.weights
    );

    // Update in reservoir
    this.reservoir.updateWeight(msg, newImportance);
  }

  /**
   * Record a bridge (cross-reference) to a message
   * Called when another message references this one
   */
  addBridge(toMessageId: string): void {
    const msg = this.messageMap.get(toMessageId);
    if (!msg) return;

    msg.features.bridgeCount++;
    
    // Recompute importance with new bridge count
    const newImportance = computeImportance(
      msg.features,
      Date.now(),
      this.config.weights
    );

    this.reservoir.updateWeight(msg, newImportance);
  }

  /**
   * Record response entropy for a message
   * High entropy = surprising response = message is important
   */
  recordResponseEntropy(messageId: string, entropy: number): void {
    const msg = this.messageMap.get(messageId);
    if (!msg) return;

    msg.features.responseEntropy += entropy;
    
    const newImportance = computeImportance(
      msg.features,
      Date.now(),
      this.config.weights
    );

    this.reservoir.updateWeight(msg, newImportance);
  }

  /**
   * Get current context after pruning
   * Returns messages sorted by importance (highest first)
   */
  getContext(): IWRPMessage[] {
    return this.reservoir
      .getSortedByWeight()
      .map(m => ({
        id: m.id,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp
      }));
  }

  /**
   * Force immediate pruning
   * Keeps top N messages by importance
   */
  prune(): IWRPMessage[] {
    const survivors = this.reservoir.getSortedByWeight();
    const survivorIds = new Set(survivors.map(m => m.id));
    
    // Update current context to only survivor IDs
    this.currentContext = survivors.map(m => m.id);
    
    // Clean up messageMap
    for (const [id, _] of this.messageMap) {
      if (!survivorIds.has(id)) {
        this.messageMap.delete(id);
      }
    }

    return survivors.map(m => ({
      id: m.id,
      role: m.role,
      content: m.content,
      timestamp: m.timestamp
    }));
  }

  /**
   * Get statistics for monitoring
   */
  getStats(): IWRPStats {
    return {
      totalMessages: this.messageMap.size,
      reservoirSize: this.reservoir.size,
      currentContextLength: this.currentContext.length,
      samplingRate: this.reservoir.samplingRate
    };
  }

  /**
   * Count cross-references in message content
   * Simple heuristic: count @mentions, citation patterns
   */
  private countCrossReferences(message: IWRPMessage): number {
    const mentionPattern = /@\w+|ref:\w+|see\s+message/gi;
    const matches = message.content.match(mentionPattern);
    return matches ? matches.length : 0;
  }
}

interface EnrichedMessage extends IWRPMessage {
  features: import('./importance-scorer.js').MessageFeatures;
}

export interface IWRPStats {
  totalMessages: number;
  reservoirSize: number;
  currentContextLength: number;
  samplingRate: number;
}
