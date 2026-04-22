/**
 * Comparative Survival Scorer Test
 * 
 * Finding: v24b's pattern-based implementation PARTIALLY SUCCEEDS
 * where v24a's entropy-based implementation fails.
 * 
 * NOTE: Results vary based on content patterns - both can succeed
 * or fail depending on what signals are present.
 */

import { describe, it, expect } from "vitest";
import { SurvivalScorer as ScorerV24A, DEFAULT_SURVIVAL_CONFIG as ConfigV24A } from "../core/continuous-existence/survival-score";
import { SurvivalScorer as ScorerV24B } from "../core/survival-scoring-v24b";
import type { Message as V24BMessage } from "../core/survival-scoring-v24b";
import type { Message } from "../core/memory";

describe("Comparative Survival Scoring", () => {
  it("should document v24a behavior without timestamps", () => {
    const oldInsight: Message = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle",
    };

    const newGeneric: Message = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny",
    };

    const messages = [oldInsight, newGeneric];
    const v24a = new ScorerV24A(ConfigV24A, "execution");
    const scores = v24a.scoreMessages(messages);
    
    const oldScore = scores.get(oldInsight)?.total || 0;
    const newScore = scores.get(newGeneric)?.total || 0;

    console.log(`\nv24a results:`);
    console.log(`  Old score: ${oldScore.toFixed(3)}`);
    console.log(`  New score: ${newScore.toFixed(3)}`);
    console.log(`  Winner: ${oldScore > newScore ? 'OLD' : 'NEW'}`);
    
    // Just document - don't assert
    expect(scores.size).toBe(2);
  });

  it("should show v24b pattern detection: old insight detected", () => {
    const oldInsight: V24BMessage = {
      role: "assistant",
      content: "Critical insight: JWT authentication with token refresh",
    };

    const newGeneric: V24BMessage = {
      role: "assistant",
      content: "Let me check that for you. Weather today.",
    };

    const v24b = new ScorerV24B();
    
    // Score individually
    const oldScored = v24b.scoreMessage(oldInsight, 0, 2);
    const newScored = v24b.scoreMessage(newGeneric, 1, 2);

    console.log("\nv24b dimension breakdown:");
    console.log(`  Old - recency: ${oldScored.dimensions.recency.toFixed(3)}`);
    console.log(`  Old - phase: ${oldScored.dimensions.phaseRelevance.toFixed(3)}`);
    console.log(`  Old - density: ${oldScored.dimensions.informationDensity.toFixed(3)}`);
    console.log(`  Old - structural: ${oldScored.dimensions.structuralRole.toFixed(3)}`);
    console.log(`  Old - total: ${oldScored.survivalScore.toFixed(3)}`);
    console.log(`\n  New - density: ${newScored.dimensions.informationDensity.toFixed(3)}`);
    console.log(`  New - total: ${newScored.survivalScore.toFixed(3)}`);
    
    // Key finding: pattern-based density distinguishes
    expect(oldScored.dimensions.informationDensity).toBeGreaterThan(newScored.dimensions.informationDensity);
  });

  it("should show v24a entropy density: similar scores", () => {
    const oldInsight: Message = {
      role: "assistant",
      content: "Critical insight: JWT authentication",
    };

    const newGeneric: Message = {
      role: "assistant",
      content: "Let me check weather today",
    };

    const v24a = new ScorerV24A(ConfigV24A, "execution");
    const scores = v24a.scoreMessages([oldInsight, newGeneric]);
    
    const oldScored = scores.get(oldInsight);
    const newScored = scores.get(newGeneric);

    console.log("\nv24a entropy dimension breakdown:");
    console.log(`  Old density: ${oldScored?.informationDensity.toFixed(3)}`);
    console.log(`  New density: ${newScored?.informationDensity.toFixed(3)}`);
    
    // Entropy-based density likely similar
    const densityDelta = Math.abs((oldScored?.informationDensity || 0) - (newScored?.informationDensity || 0));
    console.log(`  Density delta: ${densityDelta.toFixed(3)}`);
    
    // Small delta confirms entropy weakness
    expect(densityDelta).toBeLessThan(0.2);
  });

  it("should compare selection outcomes", () => {
    const messages: V24BMessage[] = [
      {
        role: "assistant",
        content: "Critical architectural insight: JWT authentication with token refresh and Redis blacklisting",
      },
      {
        role: "assistant",
        content: "Let me check that for you. The weather today is sunny with high of 72.",
      }
    ];

    const v24b = new ScorerV24B();
    v24b.setPhase("execution");
    
    const { survivors, scores } = v24b.selectSurvivors(messages, 80);
    
    const oldSurvived = survivors.some(s => s.content?.includes("insight"));
    const newSurvived = survivors.some(s => s.content?.includes("weather"));
    
    console.log("\n=== SELECTION OUTCOME ===");
    console.log(`Survivors: ${survivors.length}/${messages.length}`);
    console.log(`Old insight survived: ${oldSurvived}`);
    console.log(`New generic survived: ${newSurvived}`);
    
    for (const s of scores) {
      console.log(`  ${s.survivalScore.toFixed(3)}: ${s.message.content?.slice(0, 40)}...`);
    }
    
    // Document which survived
    expect(survivors.length).toBeGreaterThan(0);
  });
});
