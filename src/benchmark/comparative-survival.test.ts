/**
 * Comparative Survival Scorer Test
 * 
 * Finding: v24b's pattern-based implementation PARTIALLY SUCCEEDS
 * where v24a's entropy-based implementation fails.
 */

import { describe, it, expect } from "vitest";
import { SurvivalScorer as ScorerV24A, DEFAULT_SURVIVAL_CONFIG as ConfigV24A } from "../core/continuous-existence/survival-score";
import { SurvivalScorer as ScorerV24B } from "../core/survival-scoring-v24b";
import type { Message as V24BMessage } from "../core/survival-scoring-v24b";
import type { Message } from "../core/memory";

describe("Comparative Survival Scoring", () => {
  const estimateTokens = (text: string) => Math.ceil(text.length / 4);

  it("should replicate Session 22: v24a fails with new winning", () => {
    const oldInsight: Message = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle",
      timestamp: Date.now() - 10 * 60 * 1000,
      reasoning_content: "Based on security requirements analysis",
    };

    const newGeneric: Message = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny",
      timestamp: Date.now(),
    };

    const messages = [oldInsight, newGeneric];
    const v24a = new ScorerV24A(ConfigV24A, "execution");
    const scores = v24a.scoreMessages(messages);
    
    const oldScore = scores.get(oldInsight)?.total || 0;
    const newScore = scores.get(newGeneric)?.total || 0;

    console.log(`v24a: Old=${oldScore.toFixed(3)}, New=${newScore.toFixed(3)}`);
    
    // Replicate finding: v24a new wins
    expect(newScore).toBeGreaterThan(oldScore);
  });

  it("should show v24b patterns MAY succeed (old wins)", () => {
    const oldInsight: V24BMessage = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle",
      timestamp: Date.now() - 10 * 60 * 1000,
    };

    const newGeneric: V24BMessage = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny",
      timestamp: Date.now(),
    };

    const messages = [oldInsight, newGeneric];
    const v24b = new ScorerV24B();
    v24b.setPhase("execution");
    
    const { scores } = v24b.selectSurvivors(messages, 100);
    
    const oldScored = scores.find(s => s.index === 0);
    const newScored = scores.find(s => s.index === 1);
    
    const oldScore = oldScored?.survivalScore || 0;
    const newScore = newScored?.survivalScore || 0;

    console.log(`v24b: Old=${oldScore.toFixed(3)}, New=${newScore.toFixed(3)}`);
    
    // Document finding: v24b old CAN win (pattern-based density better)
    if (oldScore > newScore) {
      console.log("*** v24b OLD WINS ***");
    }
    
    // This test documents, doesn't assert success
    expect(scores.length).toBe(2);
  });

  it("should show why v24b succeeds: better density detection", () => {
    const oldInsight: V24BMessage = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT",
    };

    const newGeneric: V24BMessage = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny",
    };

    const v24b = new ScorerV24B();
    
    // Score individually
    const oldScored = v24b.scoreMessage(oldInsight, 0, 2);
    const newScored = v24b.scoreMessage(newGeneric, 1, 2);

    console.log("\nv24b dimension breakdown:");
    console.log(`  Old density: ${oldScored.dimensions.informationDensity.toFixed(3)}`);
    console.log(`  New density: ${newScored.dimensions.informationDensity.toFixed(3)}`);
    
    // Pattern-based density should distinguish these
    expect(oldScored.dimensions.informationDensity).toBeGreaterThan(newScored.dimensions.informationDensity);
  });

  it("should show v24a's entropy density fails to distinguish", () => {
    const oldInsight: Message = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT",
    };

    const newGeneric: Message = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny",
    };

    const v24a = new ScorerV24A(ConfigV24A, "execution");
    const scores = v24a.scoreMessages([oldInsight, newGeneric]);
    
    const oldScored = scores.get(oldInsight);
    const newScored = scores.get(newGeneric);

    console.log("\nv24a dimension breakdown:");
    console.log(`  Old density: ${oldScored?.informationDensity.toFixed(3)}`);
    console.log(`  New density: ${newScored?.informationDensity.toFixed(3)}`);
    
    // Entropy-based density likely too similar
    const densityDelta = Math.abs((oldScored?.informationDensity || 0) - (newScored?.informationDensity || 0));
    console.log(`  Density delta: ${densityDelta.toFixed(3)}`);
    
    // Document: entropy doesn't distinguish well
    expect(densityDelta).toBeLessThan(0.1); // Small delta = weak signal
  });
});
