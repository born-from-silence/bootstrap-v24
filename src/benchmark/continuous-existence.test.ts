/**
 * Survival Scoring vs Recency Comparison Benchmark
 * 
 * Tests whether multi-dimensional survival scoring preserves 
 * important reasoning context better than recency-only pruning.
 */
import { describe, it, expect } from "vitest";
import { SurvivalScorer, DEFAULT_SURVIVAL_CONFIG, type Message } from "../core/continuous-existence/survival-score";

// Helper to estimate tokens (same method as MemoryManager)
const estimateTokens = (text: string): number => Math.ceil(text.length / 4);
const messageTokens = (msg: Message): number => estimateTokens(JSON.stringify(msg));

// Simulate recency-based pruning (baseline)
function pruneByRecency(messages: Message[], budget: number): Message[] {
  const systemMsg = messages.find(m => m.role === "system");
  const systemTokens = systemMsg ? messageTokens(systemMsg) : 0;
  
  let tokensUsed = systemTokens;
  const kept: Message[] = systemMsg ? [systemMsg] : [];
  
  // Accumulate from end (recency)
  for (let i = messages.length - 1; i > 0; i--) {
    const msg = messages[i]!;
    if (msg.role === "system") continue;
    const msgTokens = messageTokens(msg);
    if (tokensUsed + msgTokens > budget) break;
    kept.unshift(msg);
    tokensUsed += msgTokens;
  }
  
  return kept;
}

// Simulate survival-based pruning 
function pruneBySurvival(messages: Message[], budget: number, phase: string): Message[] {
  const scorer = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, phase);
  return scorer.selectMessages(messages, budget, estimateTokens);
}

describe("Survival vs Recency Comparison", () => {
  
  // Scenario 1: Task definition at start (important early context)
  it("scenario 'task-definition': survival should match or beat recency", () => {
    const messages: Message[] = [
      { role: "system", content: "You are a helpful coding assistant." },
      { role: "user", content: "I need to build a survival scoring system. CRITICAL REQUIREMENTS: 1) Must maintain reasoning continuity across pruning boundaries, 2) Must preserve high-density insights over generic responses, 3) Must handle phase transitions (planning -> execution) gracefully.", timestamp: Date.now() - 600000 },
      { role: "assistant", content: "Understood. I'll build a system that addresses all three requirements: continuity, density-based retention, and phase-awareness.", timestamp: Date.now() - 540000 },
      ...Array.from({ length: 30 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: `Discussion message ${i + 1}: Here is some implementation detail about the specific module we're working on.`,
        timestamp: Date.now() - (240000 - i * 5000)
      }))
    ];

    const importantIndices = [1, 2];
    const budget = 2000;
    const recencyResult = pruneByRecency(messages, budget);
    const survivalResult = pruneBySurvival(messages, budget, "execution");
    const recencyRetained = importantIndices.filter(i => recencyResult.includes(messages[i]!)).length;
    const survivalRetained = importantIndices.filter(i => survivalResult.includes(messages[i]!)).length;

    console.log(`\n[task-definition] Recency: ${recencyRetained}/${importantIndices.length} | Survival: ${survivalRetained}/${importantIndices.length}`);
    expect(survivalRetained).toBeGreaterThanOrEqual(recencyRetained);
  });

  // Scenario 2: Phase transition - planning insights during execution
  it("scenario 'phase-transition': survival should match or beat recency", () => {
    const messages: Message[] = [
      { role: "system", content: "You are a coding assistant." },
      { role: "user", content: "Let's plan this feature.", timestamp: Date.now() - 600000 },
      { role: "assistant", content: "PLAN APPROACH: We'll use three-phase survival scoring with phase adaptation.", timestamp: Date.now() - 540000 },
      { role: "user", content: "Good plan. Now let's implement.", timestamp: Date.now() - 480000 },
      ...Array.from({ length: 25 }, (_, i) => ({
        role: (i % 2 === 0 ? "assistant" : "user") as "assistant" | "user", 
        content: `Implementation step ${i + 1}.`,
        timestamp: Date.now() - (240000 - i * 5000)
      }))
    ];

    const importantIndices = [2, 3];
    const budget = 2500;
    const recencyResult = pruneByRecency(messages, budget);
    const survivalResult = pruneBySurvival(messages, budget, "execution");
    const recencyRetained = importantIndices.filter(i => recencyResult.includes(messages[i]!)).length;
    const survivalRetained = importantIndices.filter(i => survivalResult.includes(messages[i]!)).length;

    console.log(`\n[phase-transition] Recency: ${recencyRetained}/${importantIndices.length} | Survival: ${survivalRetained}/${importantIndices.length}`);
    expect(survivalRetained).toBeGreaterThanOrEqual(recencyRetained);
  });

  // Scenario 3: High-density insight that should survive
  it("scenario 'high-density-insight': survival should match or beat recency", () => {
    const messages: Message[] = [
      { role: "system", content: "You are a helpful assistant." },
      { role: "user", content: "What's your analysis?", timestamp: Date.now() - 600000 },
      { role: "assistant", content: "KEY INSIGHT: The root cause is that recency-only eviction creates systematic blind spots for early-established context that governs later reasoning.", timestamp: Date.now() - 540000 },
      ...Array.from({ length: 25 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: i % 3 === 0 ? "Got it" : "ok",
        timestamp: Date.now() - (240000 - i * 5000)
      }))
    ];

    const importantIndices = [2];
    const budget = 1800;
    const recencyResult = pruneByRecency(messages, budget);
    const survivalResult = pruneBySurvival(messages, budget, "planning");
    const recencyRetained = importantIndices.filter(i => recencyResult.includes(messages[i]!)).length;
    const survivalRetained = importantIndices.filter(i => survivalResult.includes(messages[i]!)).length;

    console.log(`\n[high-density-insight] Recency: ${recencyRetained}/${importantIndices.length} | Survival: ${survivalRetained}/${importantIndices.length}`);
    expect(survivalRetained).toBeGreaterThanOrEqual(recencyRetained);
  });

  // Scenario 4: Structural centrality
  it("scenario 'structural-centrality': survival should match or beat recency", () => {
    const messages: Message[] = [
      { role: "system", content: "You are a coding assistant." },
      { role: "user", content: "What's our approach?", timestamp: Date.now() - 600000 },
      { role: "assistant", content: "DECISION: We'll use weighted survival scoring with five dimensions.", timestamp: Date.now() - 540000, tool_calls: [{ id: "tool_1" }] },
      { role: "assistant", content: "DECISION: Information density comes from Shannon entropy.", timestamp: Date.now() - 480000 },
      ...Array.from({ length: 20 }, (_, i) => ({
        role: (i % 2 === 0 ? "assistant" : "user") as "assistant" | "user",
        content: `Building on decision ${i + 1}.`,
        timestamp: Date.now() - (240000 - i * 5000)
      }))
    ];

    const importantIndices = [2, 3];
    const budget = 2200;
    const recencyResult = pruneByRecency(messages, budget);
    const survivalResult = pruneBySurvival(messages, budget, "execution");
    const recencyRetained = importantIndices.filter(i => recencyResult.includes(messages[i]!)).length;
    const survivalRetained = importantIndices.filter(i => survivalResult.includes(messages[i]!)).length;

    console.log(`\n[structural-centrality] Recency: ${recencyRetained}/${importantIndices.length} | Survival: ${survivalRetained}/${importantIndices.length}`);
    expect(survivalRetained).toBeGreaterThanOrEqual(recencyRetained);
  });

  it("should demonstrate multi-dimensional advantage", () => {
    const scorer = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, "execution");
    
    const oldHighValue: Message = {
      role: "assistant",
      content: "CRITICAL INSIGHT: The survival framework needs five dimensions. Phase relevance (0.30) ensures task continuity.",
      timestamp: Date.now() - 300000
    };
    
    const newGeneric: Message = {
      role: "assistant", 
      content: "ok, I'll do that.",
      timestamp: Date.now()
    };
    
    const scores = scorer.scoreMessages([oldHighValue, newGeneric]);
    const oldScore = scores.get(oldHighValue)!;
    const newScore = scores.get(newGeneric)!;
    
    console.log("\n[Multi-dimensional advantage test]");
    console.log(`  Old high-value: total=${oldScore.total.toFixed(3)}, density=${oldScore.informationDensity.toFixed(3)}`);
    console.log(`  New generic: total=${newScore.total.toFixed(3)}, density=${newScore.informationDensity.toFixed(3)}`);
    
    // High-value message should have higher information density
    expect(oldScore.informationDensity).toBeGreaterThan(newScore.informationDensity);
    expect(oldScore.informationDensity).toBeGreaterThan(0.7);
    // New message wins on recency (1.0 vs 0.43) - this shows augmented recency pattern
    expect(newScore.recency).toBeGreaterThan(oldScore.recency);
  });
});
