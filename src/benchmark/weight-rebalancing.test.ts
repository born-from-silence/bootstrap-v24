/**
 * Weight Rebalancing Experiments
 * 
 * Tests different weight configurations to find what CONFIGURATION
 * would let quality signals beat recency.
 * 
 * Current problem:
 * - Recency differential = 1.0 - 0.135 = 0.865
 * - Density differential = 0.7 - 0.5 = 0.2
 * - Recency weight 0.20 → 0.173 contribution
 * - Density weight 0.15 → 0.030 contribution
 * - Recency wins 5.8:1
 * 
 * Solution space:
 * 1. Reduce recency weight (down from 0.20)
 * 2. Increase quality weight (up from 0.15)
 */

import { describe, it, expect } from "vitest";
import { SurvivalScorer } from "../core/survival-scoring.js";
import type { Message } from "../core/memory.js";

describe("Weight Rebalancing: Session 22 Scenario", () => {
  const oldInsight: Message = {
    role: "assistant",
    content: "Critical insight: Use JWT with RS256 algorithm for authentication.",
  };

  const newGeneric: Message = {
    role: "assistant",
    content: "The weather today is sunny with a high of 72 degrees.",
  };

  it("current weights: recency wins", () => {
    const scorer = new SurvivalScorer();
    scorer.setPhase("execution");

    const now = Date.now();
    const messages = [
      scorer.scoreMessage(oldInsight, 0, 2, now - 10 * 60 * 1000),
      scorer.scoreMessage(newGeneric, 1, 2, now)
    ];

    console.log("\n=== Current Weights ===");
    console.log(`Old total: ${messages[0].survivalScore.toFixed(3)}`);
    console.log(`New total: ${messages[1].survivalScore.toFixed(3)}`);
    console.log(`Winner: ${messages[0].survivalScore > messages[1].survivalScore ? 'OLD' : 'NEW'}`);

    expect(messages[0].survivalScore).toBeLessThan(messages[1].survivalScore);
  });

  it("experiment: moderate rebalancing", () => {
    const scorer = new SurvivalScorer();
    scorer.setPhase("execution");
    
    // Reduce recency, boost density/access
    scorer.setWeights({
      recency: 0.15,
      informationDensity: 0.20,
      accessFrequency: 0.25,
      phaseRelevance: 0.20,
      structuralRole: 0.20
    });

    const now = Date.now();
    const messages = [
      scorer.scoreMessage(oldInsight, 0, 2, now - 10 * 60 * 1000),
      scorer.scoreMessage(newGeneric, 1, 2, now)
    ];

    console.log("\n=== Moderate Rebalancing ===");
    console.log(`Weights: recency=0.15, density=0.20, access=0.25`);
    console.log(`Old total: ${messages[0].survivalScore.toFixed(3)}`);
    console.log(`New total: ${messages[1].survivalScore.toFixed(3)}`);
    console.log(`Winner: ${messages[0].survivalScore > messages[1].survivalScore ? 'OLD' : 'NEW'}`);
    console.log(`Margin: ${(messages[0].survivalScore - messages[1].survivalScore).toFixed(4)}`);

    // Still expect NEW to win, but let's see the margin
    expect(true).toBe(true); // Just document
  });

  it("experiment: aggressive rebalancing", () => {
    const scorer = new SurvivalScorer();
    scorer.setPhase("execution");
    
    // Very low recency
    scorer.setWeights({
      recency: 0.10,
      informationDensity: 0.25,
      accessFrequency: 0.25,
      phaseRelevance: 0.20,
      structuralRole: 0.20
    });

    const now = Date.now();
    const messages = [
      scorer.scoreMessage(oldInsight, 0, 2, now - 10 * 60 * 1000),
      scorer.scoreMessage(newGeneric, 1, 2, now)
    ];

    console.log("\n=== Aggressive Rebalancing ===");
    console.log(`Weights: recency=0.10, density=0.25, access=0.25`);
    console.log(`Old total: ${messages[0].survivalScore.toFixed(3)}`);
    console.log(`New total: ${messages[1].survivalScore.toFixed(3)}`);
    console.log(`Winner: ${messages[0].survivalScore > messages[1].survivalScore ? 'OLD ✓' : 'NEW ✗'}`);
    console.log(`Margin: ${(messages[0].survivalScore - messages[1].survivalScore).toFixed(4)}`);

    // Document result - if OLD wins here, we have a path forward
    const oldWins = messages[0].survivalScore > messages[1].survivalScore;
    if (oldWins) {
      console.log("\n*** BREAKTHROUGH: Old wins with aggressive rebalancing! ***");
    }
    
    expect(true).toBe(true);
  });

  it("experiment: recency-only baseline", () => {
    const scorer = new SurvivalScorer();
    scorer.setPhase("execution");
    
    // Only recency matters
    scorer.setWeights({
      recency: 1.0,
      informationDensity: 0,
      accessFrequency: 0,
      phaseRelevance: 0,
      structuralRole: 0
    });

    const now = Date.now();
    const messages = [
      scorer.scoreMessage(oldInsight, 0, 2, now - 10 * 60 * 1000),
      scorer.scoreMessage(newGeneric, 1, 2, now)
    ];

    console.log("\n=== Recency-Only Baseline ===");
    console.log(`Old total: ${messages[0].survivalScore.toFixed(3)}`);
    console.log(`New total: ${messages[1].survivalScore.toFixed(3)}`);
    console.log(`Winner: ${messages[0].survivalScore > messages[1].survivalScore ? 'OLD' : 'NEW'}`);
    
    // Pure recency MUST make NEW win
    expect(messages[1].survivalScore).toBeGreaterThan(messages[0].survivalScore);
  });

  it("experiment: quality-only", () => {
    const scorer = new SurvivalScorer();
    scorer.setPhase("execution");
    
    // No recency, only quality
    scorer.setWeights({
      recency: 0,
      informationDensity: 0.4,
      accessFrequency: 0.3,
      phaseRelevance: 0.2,
      structuralRole: 0.1
    });

    const now = Date.now();
    const messages = [
      scorer.scoreMessage(oldInsight, 0, 2, now - 10 * 60 * 1000),
      scorer.scoreMessage(newGeneric, 1, 2, now)
    ];

    console.log("\n=== Quality-Only ===");
    console.log(`Old total: ${messages[0].survivalScore.toFixed(3)}`);
    console.log(`New total: ${messages[1].survivalScore.toFixed(3)}`);
    console.log(`Winner: ${messages[0].survivalScore > messages[1].survivalScore ? 'OLD ✓' : 'NEW ✗'}`);
    
    // Pure quality SHOULD make OLD win
    expect(messages[0].survivalScore).toBeGreaterThan(messages[1].survivalScore);
  });

  it("finds threshold weight", () => {
    // Binary search for the minimum recency weight where OLD can still win
    const thresholds: number[] = [];
    
    for (let r = 0.05; r <= 0.30; r += 0.05) {
      const scorer = new SurvivalScorer();
      scorer.setPhase("execution");
      
      const others = (1.0 - r) / 4; // Split remaining among other dimensions
      scorer.setWeights({
        recency: r,
        informationDensity: others,
        accessFrequency: others,
        phaseRelevance: others,
        structuralRole: others
      });

      const now = Date.now();
      const messages = [
        scorer.scoreMessage(oldInsight, 0, 2, now - 10 * 60 * 1000),
        scorer.scoreMessage(newGeneric, 1, 2, now)
      ];

      const oldWins = messages[0].survivalScore > messages[1].survivalScore;
      thresholds.push(r);
      
      if (oldWins) {
        console.log(`Threshold found: recency weight ${r.toFixed(2)} allows OLD to win`);
        break;
      }
    }

    console.log("\n=== Threshold Search Complete ===");
    console.log(`Tested recency weights: ${thresholds.join(', ')}`);
    
    expect(thresholds.length).toBeGreaterThan(0);
  });
});
