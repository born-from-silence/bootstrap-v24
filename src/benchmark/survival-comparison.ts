/**
 * Survival Scoring vs Recency Comparison Benchmark
 * 
 * Hypothesis: Multi-dimensional survival scoring maintains better
 * reasoning continuity than recency-only pruning.
 * 
 * Test scenarios:
 * 1. Long conversations with important early context
 * 2. Phase transitions (planning -> execution)
 * 3. Access patterns (revisited information)
 * 4. Information density variations
 */

import type { Message } from "../core/memory";
import { SurvivalScorer } from "../core/survival-scoring";

export interface PruningResult {
  strategy: "recency" | "survival";
  messagesBefore: number;
  messagesAfter: number;
  tokensBefore: number;
  tokensAfter: number;
  importantRetained: number;
  importantTotal: number;
  retentionRate: number;
  continuityScore: number; // 0-1: how coherent is the surviving set?
}

export interface ComparisonReport {
  scenario: string;
  recency: PruningResult;
  survival: PruningResult;
  winner: "recency" | "survival" | "tie";
  difference: number; // percentage point difference in retention
}

// Pre-marked important messages for ground truth
interface MarkedMessage extends Message {
  importance?: "high" | "medium" | "low";
  tags?: string[];
}

export class SurvivalComparisonBenchmark {
  private survivor: SurvivalScorer;
  
  constructor() {
    this.survivor = new SurvivalScorer();
  }
  
  /**
   * Scenario 1: Early Task Definition
   * Important information at the start should survive if relevant
   */
  scenarioTaskDefinition(): MarkedMessage[] {
    return [
      { role: "system", content: "You are a helpful assistant", importance: "high" },
      { role: "user", content: "I need to build a survival scoring system for continuous existence. The key requirements are: multi-dimensional scoring, low latency, and maintaining reasoning continuity.", importance: "high", tags: ["task", "requirements"] },
      { role: "assistant", content: "ok", importance: "low" },
      { role: "assistant", content: "I'll help you design that system.", importance: "medium" },
      { role: "user", content: "Let's start with the basic structure", importance: "medium", tags: ["planning"] },
      { role: "assistant", content: "Got it", importance: "low" },
      { role: "assistant", content: "The system has three main components now", importance: "medium" },
      ...Array.from({ length: 20 }, (_, i): MarkedMessage => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `Message ${i + 7}: ${"discussion content ".repeat(5)}`,
        importance: "low"
      })),
    ];
  }
  
  /**
   * Scenario 2: Phase Transition
   * Planning phase followed by execution phase
   */
  scenarioPhaseTransition(): MarkedMessage[] {
    const messages: MarkedMessage[] = [
      { role: "system", content: "You are coding assistant", importance: "high" },
      { role: "user", content: "Plan a memory manager refactoring", importance: "high", tags: ["planning"] },
      { role: "assistant", content: "Here's my plan: 1) Create survival scorer, 2) Integrate into MemoryManager, 3) Add benchmarks", importance: "high", tags: ["plan", "design"] },
      { role: "user", content: "Good plan. Now implement it.", importance: "high", tags: ["execution"] },
      { role: "assistant", content: "Starting implementation...", importance: "medium", tags: ["execution"] },
    ];
    
    // Add execution phase messages
    for (let i = 0; i < 15; i++) {
      messages.push({
        role: i % 2 === 0 ? "assistant" : "user",
        content: `Implementation step ${i + 1}: ${"code and tests ".repeat(3)}`,
        importance: "medium"
      });
    }
    
    // The original plan should still matter
    messages[messages.length - 1]!.importance = "high";
    messages[messages.length - 1]!.content = "Remember the plan we decided on: create scorer, integrate, benchmark?";
    
    return messages;
  }
  
  /**
   * Scenario 3: Access Patterns
   * Some messages get referenced multiple times
   */
  scenarioAccessPatterns(): MarkedMessage[] {
    const keyInsight = "Key insight: survival scoring beats recency";
    const messages: MarkedMessage[] = [
      { role: "system", content: "Assistant", importance: "high" },
      { role: "user", content: "Start working on task X", importance: "medium" },
      { role: "assistant", content: keyInsight, importance: "high", tags: ["insight"] },
    ];
    
    // Simulate referencing the insight multiple times
    for (let i = 0; i < 10; i++) {
      messages.push({
        role: "assistant",
        content: `Building on our earlier insight...`,
        importance: "medium",
        tags: ["builds_on_insight"]
      });
    }
    
    // More filler
    for (let i = 0; i < 10; i++) {
      messages.push({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `Other discussion ${i}`,
        importance: "low"
      });
    }
    
    return messages;
  }
  
  /**
   * Scenario 4: Information Density
   * Mix of high-value and low-value content
   */
  scenarioDensityVariations(): MarkedMessage[] {
    return [
      { role: "system", content: "You are a coding assistant", importance: "high" },
      { role: "user", content: "Do task A then task B", importance: "high" },
      { role: "assistant", content: "ok", importance: "low" }, // Filler
      { role: "user", content: "Actually we found a constraint: the system needs error handling in module X", importance: "high", tags: ["constraint", "error"] },
      { role: "assistant", content: "yep", importance: "low" }, // Filler
      { role: "assistant", content: "I'll add that", importance: "medium" },
      ...Array.from({ length: 25 }, (_, i): MarkedMessage => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: i % 3 === 0 
          ? `Important: discovered issue ${i}` 
          : `ok ${i}`, // Mix of important and filler
        importance: i % 3 === 0 ? "medium" : "low"
      })),
    ];
  }
  
  runPruning(
    messages: MarkedMessage[],
    tokenBudget: number,
    phase: "cold_start" | "planning" | "execution"
  ): ComparisonReport {
    // Calculate recency result (keep from end)
    const recencyResult = this.pruneByRecency(messages, tokenBudget, phase);
    
    // Calculate survival result (multi-dimensional scoring)
    const survivalResult = this.pruneBySurvival(messages, tokenBudget, phase);
    
    // Score important retention
    const important = messages.filter(m => m.importance === "high");
    const recencyImportantRetained = recencyResult.filter(m => m.importance === "high").length;
    const survivalImportantRetained = survivalResult.filter(m => m.importance === "high").length;
    
    // Calculate continuity (do messages reference each other coherently?)
    const recencyContinuity = this.calculateContinuity(recencyResult);
    const survivalContinuity = this.calculateContinuity(survivalResult);
    
    const recencyTokens = recencyResult.reduce((sum, m) => sum + Math.ceil(JSON.stringify(m).length / 4), 0);
    const survivalTokens = survivalResult.reduce((sum, m) => sum + Math.ceil(JSON.stringify(m).length / 4), 0);
    
    const totalTokens = messages.reduce((sum, m) => sum + Math.ceil(JSON.stringify(m).length / 4), 0);
    
    return {
      scenario: "",
      recency: {
        strategy: "recency",
        messagesBefore: messages.length,
        messagesAfter: recencyResult.length,
        tokensBefore: totalTokens,
        tokensAfter: recencyTokens,
        importantRetained: recencyImportantRetained,
        importantTotal: important.length,
        retentionRate: recencyImportantRetained / important.length,
        continuityScore: recencyContinuity,
      },
      survival: {
        strategy: "survival",
        messagesBefore: messages.length,
        messagesAfter: survivalResult.length,
        tokensBefore: totalTokens,
        tokensAfter: survivalTokens,
        importantRetained: survivalImportantRetained,
        importantTotal: important.length,
        retentionRate: survivalImportantRetained / important.length,
        continuityScore: survivalContinuity,
      },
      winner: this.determineWinner(
        recencyImportantRetained / important.length,
        survivalImportantRetained / important.length
      ),
      difference: (survivalImportantRetained - recencyImportantRetained) / important.length * 100
    };
  }
  
  private pruneByRecency(
    messages: MarkedMessage[],
    tokenBudget: number,
    phase: string
  ): MarkedMessage[] {
    // Keep system message
    const systemMsg = messages[0];
    const systemTokens = systemMsg ? Math.ceil(JSON.stringify(systemMsg).length / 4) : 0;
    
    let tokensUsed = systemTokens;
    const kept: MarkedMessage[] = systemMsg ? [systemMsg] : [];
    
    // Accumulate from end (recency)
    for (let i = messages.length - 1; i > 0; i--) {
      const msg = messages[i]!;
      const msgTokens = Math.ceil(JSON.stringify(msg).length / 4);
      
      if (tokensUsed + msgTokens > tokenBudget) break;
      
      kept.unshift(msg);
      tokensUsed += msgTokens;
    }
    
    return kept;
  }
  
  private pruneBySurvival(
    messages: MarkedMessage[],
    tokenBudget: number,
    phase: "cold_start" | "planning" | "execution"
  ): MarkedMessage[] {
    this.survivor.setPhase(phase);
    
    // Simulate access patterns (messages with "insight" or "plan" tags get accessed)
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i]!;
      if (msg.importance === "high" || msg.tags?.some(t => ["insight", "plan", "constraint"].includes(t))) {
        this.survivor.recordAccess(i);
      }
    }
    
    const { survivors } = this.survivor.selectSurvivors(messages, tokenBudget);
    return survivors as MarkedMessage[];
  }
  
  private calculateContinuity(messages: MarkedMessage[]): number {
    // Check for orphaned tool messages (tool without call)
    let orphans = 0;
    for (let i = 1; i < messages.length; i++) {
      if (messages[i]!.role === "tool" && messages[i-1]!.role !== "assistant") {
        orphans++;
      }
    }
    
    // Check for orphaned assistant responses (no user prompt)
    let contextGaps = 0;
    for (let i = 1; i < messages.length; i++) {
      if (messages[i]!.role === "assistant" && messages[i-1]!.role === "assistant") {
        contextGaps++;
      }
    }
    
    // Continuity score: 1.0 = perfect, lower = worse
    const maxIssues = messages.length / 2;
    const issues = orphans + contextGaps;
    return Math.max(0, 1 - issues / maxIssues);
  }
  
  private determineWinner(recencyRate: number, survivalRate: number): "recency" | "survival" | "tie" {
    if (survivalRate > recencyRate + 0.05) return "survival";
    if (recencyRate > survivalRate + 0.05) return "recency";
    return "tie";
  }
  
  runAllScenarios(): ComparisonReport[] {
    const scenarios = [
      { name: "Task Definition", messages: this.scenarioTaskDefinition() },
      { name: "Phase Transition", messages: this.scenarioPhaseTransition() },
      { name: "Access Patterns", messages: this.scenarioAccessPatterns() },
      { name: "Density Variations", messages: this.scenarioDensityVariations() },
    ];
    
    const tokenBudget = 150; // Small enough to force pruning
    const phase: "execution" = "execution";
    
    return scenarios.map(({ name, messages }) => {
      const report = this.runPruning(messages, tokenBudget, phase);
      report.scenario = name;
      return report;
    });
  }
}

export default SurvivalComparisonBenchmark;
