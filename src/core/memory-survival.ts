/**
 * MemoryManager with Survival Scoring and Learning
 * 
 * Extends MemoryManager to support multi-dimensional survival scoring
 * with learned weight adaptation.
import path from "node:path";
 * 
 * Key innovation: Can toggle between recency and survival strategies
 * for empirical comparison.
 */

import { MemoryManager, type Message } from "./memory";
import { SurvivalScorer, type SessionPhase } from "./survival-scoring";
import { SurvivalLearner } from "./survival-learning";

export type PruningStrategy = "recency" | "survival";

export interface MemorySurvivalOptions {
  strategy?: PruningStrategy;
  enableLearning?: boolean;
  initialPhase?: SessionPhase;
}

export class MemoryManagerWithSurvival extends MemoryManager {
  private strategy: PruningStrategy = "survival";
  private survivalScorer: SurvivalScorer;
  private survivalLearner: SurvivalLearner;
  private enableLearning: boolean = true;
  private lastScores: Map<number, number> = new Map(); // Track scores for learning
  
  constructor(options: MemorySurvivalOptions = {}) {
    super();
    this.strategy = options.strategy ?? "survival";
    this.enableLearning = options.enableLearning ?? true;
    this.survivalScorer = new SurvivalScorer();
    this.survivalLearner = new SurvivalLearner();
    
    if (options.initialPhase) {
      this.survivalScorer.setPhase(options.initialPhase);
    }
  }
  
  /**
   * Toggle pruning strategy
   */
  setPruningStrategy(strategy: PruningStrategy): void {
    console.log(`[MEMORY] Switched to ${strategy}-based pruning`);
    this.strategy = strategy;
  }
  
  getPruningStrategy(): PruningStrategy {
    return this.strategy;
  }
  
  /**
   * Set current session phase for phase-relevance scoring
   */
  setSessionPhase(phase: SessionPhase): void {
    this.survivalScorer.setPhase(phase);
  }
  
  /**
   * Record that a message was accessed (for learning)
   */
  recordMessageAccess(messageIndex: number): void {
    if (!this.enableLearning) return;
    
    // Get the last recorded scores for this index
    const score = this.lastScores.get(messageIndex);
    // Note: In a real implementation, we'd track dimension scores per message
    // For now, we just record that it was accessed
    this.survivalScorer.recordAccess(messageIndex);
  }
  
  /**
   * Trigger learning from accumulated access patterns
   */
  learnFromAccessPatterns(): { adjustments: any[]; newWeights: any } {
    if (!this.enableLearning) {
      return { adjustments: [], newWeights: this.survivalLearner.getWeights() };
    }
    
    const adjustments = this.survivalLearner.learn();
    
    // Apply learned weights to survival scorer
    const newWeights = this.survivalLearner.getWeights();
    this.survivalScorer.setWeights(newWeights);
    
    if (adjustments.length > 0) {
      console.log(
        `[MEMORY] Learned ${adjustments.length} weight adjustments:`,
        adjustments.map(a => `${a.dimension}: ${a.delta > 0 ? '+' : ''}${a.delta.toFixed(3)}`).join(', ')
      );
    }
    
    return { adjustments, newWeights };
  }
  
  /**
   * Override save() to use survival scoring strategy
   */
  async save(): Promise<void> {
    if (this.strategy === "recency") {
      // Use default recency-based pruning from parent
      await super.save();
      return;
    }
    
    // Get messages using parent's protected method (need to access via any)
    const messages = (this as any).messages as Message[];
    if (messages.length === 0) return;
    
    // Calculate token budget
    const { config } = await import("../utils/config");
    const maxTokens = config.MAX_CONTEXT_TOKENS;
    
    // Use survival scoring to select messages
    const { survivors } = this.survivalScorer.selectSurvivors(
      messages,
      maxTokens
    );
    
    // Update parent's messages (need to set via any for protected access)
    (this as any).messages = survivors;
    
    // Update token count
    const estimateTokens = (this as any).estimateTokens.bind(this);
    const currentTokens = survivors.reduce(
      (sum: number, m: Message) => sum + estimateTokens(JSON.stringify(m)),
      0
    );
    (this as any).currentTokens = currentTokens;
    
    // Write to file (call parent's private method via any)
    const sessionFile = (this as any).sessionFile;
    const fs = await import("node:fs/promises");
    try { await fs.mkdir(path.dirname((this as any).sessionFile), { recursive: true }); } catch (e) {}
    await fs.writeFile(sessionFile, JSON.stringify(survivors, null, 2));
    
    if (messages.length !== survivors.length) {
      console.log(
        `[MEMORY] Survival pruning: ${messages.length} → ${survivors.length} messages, ` +
        `tokens: ${(this as any).currentTokens}/${maxTokens}`
      );
    }
  }
  
  /**
   * Get learning statistics
   */
  getLearningStats(): {
    strategy: PruningStrategy;
    learningEnabled: boolean;
    totalOutcomes: number;
    accessRate: number;
    currentWeights: any;
  } {
    const stats = this.survivalLearner.getStats();
    return {
      strategy: this.strategy,
      learningEnabled: this.enableLearning,
      totalOutcomes: stats.totalOutcomes,
      accessRate: stats.accessRate,
      currentWeights: stats.currentWeights
    };
  }
  
  /**
   * Reset learning state
   */
  resetLearning(): void {
    this.survivalLearner.reset();
    this.lastScores.clear();
    console.log("[MEMORY] Learning state reset");
  }
}

export default MemoryManagerWithSurvival;
