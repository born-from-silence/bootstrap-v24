/**
 * Survival Scoring for Continuous Existence
 * 
 * Addresses: "What deserves to survive pruning while we are still alive?"
 * 
 * Key insight from Session 17: Mechanism coordination > mechanism stacking.
 * This module provides multi-dimensional survival scoring WITHOUT the
 * interference issues that plagued the unified retrieval strategy.
 * 
 * Design principles:
 * 1. SIMPLE: Each dimension is cheap to compute 
 * 2. ADDITIVE: Scores combine linearly (no complex interactions)
 * 3. VERIFIABLE: Each dimension can be tested in isolation
 */

import type { Message } from "./memory";

// Session phases from v24a/v24d work
export type SessionPhase = "cold_start" | "planning" | "execution" | "review";

// Dimensions of survival - what makes a message worth keeping
export interface SurvivalDimensions {
  recency: number;        // 0-1: newer = higher (baseline)
  phaseRelevance: number; // 0-1: matches current phase
  accessFrequency: number; // 0-1: referenced before = important
  structuralRole: number; // 0-1: system prompt, tool roots, etc
  informationDensity: number; // 0-1: unique, non-redundant info
}

// Phase-specific relevance scoring
export const PHASE_PATTERNS: Record<SessionPhase, { 
  boost: number; 
  keywords: string[] 
}> = {
  cold_start: {
    boost: 1.0,
    keywords: ["config", "setup", "initialize", "goal", "task", "objective"]
  },
  planning: {
    boost: 1.0,
    keywords: ["plan", "design", "strategy", "approach", "structure"]
  },
  execution: {
    boost: 1.0,
    keywords: ["implement", "build", "change", "modify", "test", "run"]
  },
  review: {
    boost: 1.1,
    keywords: ["summary", "result", "conclusion", "finding", "outcome", "done"]
  }
};

// Structural patterns that indicate important messages
const STRUCTURAL_PATTERNS = {
  system: /system|instruction|directive/i,
  tool_root: /tool_calls|tool results|function_call/i,
  reasoning: /reasoning_content|thought process|analysis/i,
  user_intent: /^user.*(?:want|need|should|must|goal)/i,
  conclusion: /conclusion|summary|finding|result/i
};

// Information density - patterns indicating unique/valuable content
const HIGH_DENSITY_PATTERNS = {
  insight: /insight|realized|discovered|found that|key point/i,
  decision: /decided|choose|selected|will use|going with/i,
  constraint: /constraint|limit|must|cannot|restriction/i,
  error: /error|fail|bug|issue|problem|exception/i,
  fix: /fixed|solved|resolved|workaround|patch/i
};

const LOW_DENSITY_PATTERNS = {
  acknowledgment: /^(?:ok|okay|got it|understood|yes|no)[\.!]?$/i,
  placeholder: /【\d+:\d+†[^】]+】/g, // citation markers
  filler: /^(?:um|uh|well|so|anyway)[,\s]/i
};

export interface ScoredMessage {
  message: Message;
  index: number;
  timestamp: number;
  tokens: number;
  dimensions: SurvivalDimensions;
  survivalScore: number;
}

export class SurvivalScorer {
  private currentPhase: SessionPhase = "cold_start";
  private accessCounts: Map<number, number> = new Map(); // index -> count
  private currentTime: number = Date.now();
  
  // Decay half-life in ms (older messages lose recency score)
  private readonly RECENCY_HALFLIFE = 5 * 60 * 1000; // 5 minutes
  
  // Dimension weights (validated from Session 17 research)
  private weights: SurvivalDimensions = {
    recency: 0.20,
    phaseRelevance: 0.25,
    accessFrequency: 0.20,
    structuralRole: 0.20,
    informationDensity: 0.15
  };

  setPhase(phase: SessionPhase): void {
    this.currentPhase = phase;
  }

  setWeights(weights: Partial<SurvivalDimensions>): void {
    this.weights = { ...this.weights, ...weights };
    // Normalize to sum to 1
    const sum = Object.values(this.weights).reduce((a, b) => a + b, 0);
    if (sum > 0) {
      for (const key of Object.keys(this.weights) as Array<keyof SurvivalDimensions>) {
        this.weights[key] = this.weights[key]! / sum;
      }
    }
  }

  recordAccess(messageIndex: number): void {
    const current = this.accessCounts.get(messageIndex) || 0;
    this.accessCounts.set(messageIndex, current + 1);
  }

  scoreMessage(
    message: Message, 
    index: number, 
    totalMessages: number,
    timestamp?: number
  ): ScoredMessage {
    const msgTime = timestamp || (this.currentTime - (totalMessages - index) * 60000);
    const content = message.content || "";
    const contentLower = content.toLowerCase();
    
    // Calculate each dimension
    const dimensions: SurvivalDimensions = {
      recency: this.calculateRecency(msgTime),
      phaseRelevance: this.calculatePhaseRelevance(contentLower),
      accessFrequency: this.calculateAccessFrequency(index),
      structuralRole: this.calculateStructuralRole(message, content),
      informationDensity: this.calculateInformationDensity(content)
    };

    // Combined survival score (weighted sum)
    const survivalScore = 
      dimensions.recency * this.weights.recency +
      dimensions.phaseRelevance * this.weights.phaseRelevance +
      dimensions.accessFrequency * this.weights.accessFrequency +
      dimensions.structuralRole * this.weights.structuralRole +
      dimensions.informationDensity * this.weights.informationDensity;

    return {
      message,
      index,
      timestamp: msgTime,
      tokens: Math.ceil(content.length / 4),
      dimensions,
      survivalScore
    };
  }

  private calculateRecency(timestamp: number): number {
    const age = this.currentTime - timestamp;
    const decay = Math.exp(-age / this.RECENCY_HALFLIFE);
    return Math.max(0, decay); // 1.0 = now, 0.0 = very old
  }

  private calculatePhaseRelevance(content: string): number {
    const patterns = PHASE_PATTERNS[this.currentPhase];
    let matchCount = 0;
    
    for (const keyword of patterns.keywords) {
      if (content.includes(keyword)) {
        matchCount++;
      }
    }
    
    // Score based on proportion of keywords matched
    return Math.min(1.0, matchCount / 3);
  }

  private calculateAccessFrequency(index: number): number {
    const count = this.accessCounts.get(index) || 0;
    // Logarithmic scaling: first access is valuable, diminishing returns
    return Math.min(1.0, Math.log(count + 1) / Math.log(10));
  }

  private calculateStructuralRole(message: Message, content: string): number {
    let score = 0;
    
    // System message is critical
    if (message.role === "system") {
      score += 0.5;
    }
    
    // Check patterns
    if (STRUCTURAL_PATTERNS.system.test(content)) score += 0.15;
    if (STRUCTURAL_PATTERNS.tool_root.test(content)) score += 0.15;
    if (STRUCTURAL_PATTERNS.reasoning.test(content)) score += 0.10;
    if (STRUCTURAL_PATTERNS.user_intent.test(content)) score += 0.10;
    if (STRUCTURAL_PATTERNS.conclusion.test(content)) score += 0.10;
    
    return Math.min(1.0, score);
  }

  private calculateInformationDensity(content: string): number {
    let score = 0.5; // Base score
    
    // Boost for high-density patterns
    if (HIGH_DENSITY_PATTERNS.insight.test(content)) score += 0.2;
    if (HIGH_DENSITY_PATTERNS.decision.test(content)) score += 0.2;
    if (HIGH_DENSITY_PATTERNS.constraint.test(content)) score += 0.15;
    if (HIGH_DENSITY_PATTERNS.error.test(content)) score += 0.15;
    if (HIGH_DENSITY_PATTERNS.fix.test(content)) score += 0.15;
    
    // Penalize low-density patterns
    if (LOW_DENSITY_PATTERNS.acknowledgment.test(content)) score -= 0.3;
    if (LOW_DENSITY_PATTERNS.placeholder.test(content)) score -= 0.2;
    if (LOW_DENSITY_PATTERNS.filler.test(content)) score -= 0.2;
    
    // Length-based adjustment (very short messages tend to be low density)
    if (content.length < 20) score -= 0.1;
    
    return Math.max(0, Math.min(1.0, score));
  }

  /**
   * Select messages to survive pruning within token budget
   * Uses greedy selection by survival score
   */
  selectSurvivors(
    messages: Message[], 
    tokenBudget: number
  ): { survivors: Message[]; scores: ScoredMessage[] } {
    const total = messages.length;
    
    // Score all messages
    const scored = messages.map((msg, idx) => 
      this.scoreMessage(msg, idx, total)
    );
    
    // Sort by survival score (descending)
    const sorted = [...scored].sort((a, b) => b.survivalScore - a.survivalScore);
    
    // Greedily select until budget exhausted
    const survivors: Message[] = [];
    let tokensUsed = 0;
    const selectedIndices = new Set<number>();
    
    // Always keep system message (index 0)
    if (messages[0]?.role === "system") {
      const systemTokens = Math.ceil(JSON.stringify(messages[0]).length / 4);
      survivors.push(messages[0]);
      tokensUsed += systemTokens;
      selectedIndices.add(0);
    }
    
    // Select by score
    for (const scored of sorted) {
      if (selectedIndices.has(scored.index)) continue;
      
      if (tokensUsed + scored.tokens <= tokenBudget) {
        survivors.push(scored.message);
        tokensUsed += scored.tokens;
        selectedIndices.add(scored.index);
      }
    }
    
    // Sort survivors by original index to maintain conversation order
    survivors.sort((a, b) => {
      const idxA = messages.indexOf(a);
      const idxB = messages.indexOf(b);
      return idxA - idxB;
    });
    
    return { survivors, scores: scored };
  }
}

export default SurvivalScorer;

// Export types for TypeScript
export type { Message } from "./memory";
