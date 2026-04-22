/**
 * Slot-Reserved Selection Strategy
 * 
 * Session 15: Tests if guaranteed token budgets per category
 * solve the competition/overflow problem
 * 
 * Problem identified: Even with equal scores, large items 
 * consume budget and crowd out others.
 * 
 * Solution: Reserve 15 tokens per category slot, then 
 * fill remaining budget by score.
 */

import type { SessionMemory, RetrievalResult, ComparisonMetrics } from "./category-comparison-benchmark";
import { SimplifiedLUVDetector, type SimpleLUVCategory, SIMPLE_BOOSTS } from "./simplified-luv-provider";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";

export interface SlotConfig {
  category: SimpleLUVCategory;
  reservedTokens: number;
  priority: number;  // Higher = selected first within slot
}

export class SlotReservedStrategy {
  name = "slot_reserved";
  private detector: SimplifiedLUVDetector;
  private storageFile: string;
  
  // Default: 15 tokens per slot, 4 slots = 60 total
  private slots: SlotConfig[] = [
    { category: "meta", reservedTokens: 15, priority: 1 },
    { category: "config", reservedTokens: 15, priority: 2 },
    { category: "normative", reservedTokens: 15, priority: 3 },
    { category: "operational", reservedTokens: 15, priority: 4 },
  ];

  private tokenBudget: number = 60;

  constructor(options?: { 
    tokenBudget?: number;
    slots?: SlotConfig[];
  }) {
    this.detector = new SimplifiedLUVDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "slot_reserved.jsonl");
    
    if (options?.tokenBudget) {
      this.tokenBudget = options.tokenBudget;
    }
    if (options?.slots) {
      this.slots = options.slots;
    }
  }

  scoreContent(content: string): { 
    category: SimpleLUVCategory; 
    confidence: number; 
    finalScore: number;
    tokenEstimate: number;
  } {
    const detection = this.detector.detect(content);
    const boost = SIMPLE_BOOSTS[detection.category];
    const finalScore = detection.confidence * boost;
    
    // Estimate tokens: content.length / 4
    const tokenEstimate = Math.ceil(content.length / 4);
    
    return {
      category: detection.category,
      confidence: detection.confidence,
      finalScore,
      tokenEstimate: Math.max(tokenEstimate, 8), // Minimum 8 tokens
    };
  }

  async saveSession(memory: SessionMemory): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
    await fs.appendFile(this.storageFile, JSON.stringify(memory) + "\n");
  }

  /**
   * Slot-reserved retrieval:
   * 1. Reserve budget per category
   * 2. Fill each slot with highest-scoring items from that category
   * 3. Use remaining budget for top-scoring items across all categories
   */
  async retrieveWithBudget(tokenBudget: number = this.tokenBudget): Promise<RetrievalResult> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    const sessions: SessionMemory[] = lines.map(l => JSON.parse(l));

    // Score all sessions
    const scored = sessions.map(s => ({
      ...s,
      ...this.scoreContent(s.content),
    }));

    // Sort by final score descending
    scored.sort((a, b) => b.finalScore - a.finalScore);

    const retrieved: SessionMemory[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<SimpleLUVCategory, number> = {
      config: 0,
      normative: 0,
      meta: 0,
      operational: 0,
    };

    // Phase 1: Fill reserved slots
    for (const slot of this.slots) {
      const slotItems = scored.filter(s => s.category === slot.category);
      let slotTokensUsed = 0;
      
      for (const item of slotItems) {
        // Check if this item already retrieved
        if (retrieved.some(r => r.content === item.content)) continue;
        
        // Check slot budget
        if (slotTokensUsed + item.tokenEstimate > slot.reservedTokens) break;
        
        // Check global budget
        if (tokensUsed + item.tokenEstimate > tokenBudget) break;
        
        retrieved.push(item);
        tokensUsed += item.tokenEstimate;
        slotTokensUsed += item.tokenEstimate;
        categoriesRetrieved[item.category]++;
      }
    }

    // Phase 2: Fill remaining budget with top-scoring items
    const remainingBudget = tokenBudget - tokensUsed;
    if (remainingBudget > 0) {
      for (const item of scored) {
        if (retrieved.some(r => r.content === item.content)) continue;
        
        if (tokensUsed + item.tokenEstimate > tokenBudget) break;
        
        retrieved.push(item);
        tokensUsed += item.tokenEstimate;
        categoriesRetrieved[item.category]++;
      }
    }

    // Calculate critical recovery
    const criticalRecovered = {
      config: false,
      normative: false,
      meta: false,
      operational: false,
    };

    for (const item of retrieved) {
      if (item.sessionId === 1) {
        criticalRecovered[item.simpleCategory] = true;
      }
    }

    return {
      retrievedSessions: retrieved,
      totalTokensUsed: tokensUsed,
      tokenBudget,
      categoriesRetrieved,
      criticalContentRecovered: criticalRecovered,
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch { /* ignore */ }
  }
}
