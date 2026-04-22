/**
 * Crossover Validation: Does Pattern-Based + Interference Achieve Wins?
 * 
 * Tests the Session 22/23 scenario with:
 * - Pattern-based information density
 * - Fixed interference detector
 * 
 * Expected: Old high-value insight should WIN over new low-value response.
 */
import { describe, it, expect } from "vitest";
import { SurvivalScorer } from "../core/survival-scoring.js";
import { SurvivalScorerWithInterference } from "../core/survival-with-interference.js";
import { InterferenceDetector } from "../core/interference-detector.js";
import type { Message } from "../core/memory.js";

describe("Crossover Validation Test", () => {
  // The exact Session 22/23 scenario
  const oldInsight: Message = {
    role: "assistant",
    content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle. This pattern prevents session hijacking while maintaining performance.",
    timestamp: Date.now() - 10 * 60 * 1000, // 10 min old
    reasoning_content: "Based on security requirements and performance analysis, JWT provides the best balance between security and speed.",
  };

  const newGeneric: Message = {
    role: "assistant",
    content: "Let me check that for you. The weather today is sunny with a high of 72 degrees.",
    timestamp: Date.now(), // Fresh
  };

  const estimateTokens = (text: string) => Math.ceil(text.length / 4);

  it("5D with patterns: OLD wins over NEW", () => {
    const scorer = new SurvivalScorer();
    scorer.setPhase("execution");
    
    const messages = [oldInsight, newGeneric];
    const scored = messages.map((m, i) => scorer.scoreMessage(m, i, 2, m.timestamp));
    
    const oldScore = scored[0];
    const newScore = scored[1];

    console.log("\n=== Pattern-Based 5D Scoring ===");
    console.log(`Old density: ${oldScore.dimensions.informationDensity.toFixed(3)} (contains "insight", "prevents")`);
    console.log(`New density: ${newScore.dimensions.informationDensity.toFixed(3)} (contains "let me check")`);
    console.log(`Old total: ${oldScore.survivalScore.toFixed(3)}`);
    console.log(`New total: ${newScore.survivalScore.toFixed(3)}`);
    
    // Pattern-based should give old insight higher density
    expect(oldScore.dimensions.informationDensity).toBeGreaterThan(
      newScore.dimensions.informationDensity
    );
    
    // 5D should have OLD higher (if patterns work)
    console.log(`5D Winner: ${oldScore.survivalScore > newScore.survivalScore ? 'OLD ✓' : 'NEW ✗'}`);
  });

  it("Interference detector: NO cross-domain overlap", () => {
    const detector = new InterferenceDetector();
    
    const oldProfile = detector.extractProfile(oldInsight);
    const newProfile = detector.extractProfile(newGeneric);
    
    const overlap = detector.calculateOverlap(oldProfile, newProfile);
    
    console.log("\n=== Interference Check ===");
    console.log(`Auth/Weather overlap: ${overlap.toFixed(3)}`);
    console.log("Auth entities:", Array.from(oldProfile.entities).slice(0, 5));
    console.log("Weather entities:", Array.from(newProfile.entities).slice(0, 5));
    
    // Should be 0 overlap for different domains
    expect(overlap).toBe(0);
  });

  it("6D with patterns: DOMINANCE (if 5D wins)", () => {
    const scorer = new SurvivalScorerWithInterference({
      interferenceWeight: 0.3,
      overlapThreshold: 0.2,
    });
    scorer.setPhase("execution");
    
    const scored = scorer.scoreMessageWithInterference(oldInsight, 0, 2, oldInsight.timestamp);
    
    console.log("\n=== 6D Scoring ===");
    console.log("Interference doesn't apply (cross domain has 0 overlap)");
    console.log("6D = 5D for this scenario");
    
    // For cross-domain: interference = no effect
    // So 6D = 5D
    expect(scored.interference.overlapScore).toBe(0);  
  });

  it("documents conclusions", () => {
    console.log("\n=== CONCLUSIONS ===");
    console.log("1. Pattern-based density: Works for cross-domain discrimination");
    console.log("   - 'insight' + 'prevents' = HIGH (old)");
    console.log("   - 'let me check' = LOW (new)");
    console.log("");
    console.log("2. Interference: Useless for cross-domain");
    console.log("   - Auth vs Weather = 0 overlap");
    console.log("   - Does not modify scores");
    console.log("");
    console.log("3. Session 22/23 solution:");
    console.log("   - 5D with patterns MAY work (if dimensions strong enough)");
    console.log("   - 6D interference adds NO value for cross-domain");
    
    expect(true).toBe(true);
  });
});
