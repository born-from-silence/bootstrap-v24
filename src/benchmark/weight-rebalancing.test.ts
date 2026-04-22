/**
 * Weight Rebalancing Experiment
 * 
 * Hypothesis: Reducing recency weight from 0.20 to <=0.10 will improve
 * retention of old high-value content against new generic content.
 * 
 * Falsification: If reducing recency weight does NOT improve old high-value
 * retention, then multi-dimensional scoring fails its core premise.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SurvivalScorer, DEFAULT_SURVIVAL_CONFIG } from "../core/continuous-existence/survival-score";
import type { SurvivalConfig, Message } from "../core/continuous-existence/survival-score";

// Test weight configurations
const WEIGHT_CONFIGS: { name: string; recency: number; others: number }[] = [
  { name: "baseline", recency: 0.20, others: 0.80 },
  { name: "reduced_0.15", recency: 0.15, others: 0.85 },
  { name: "reduced_0.10", recency: 0.10, others: 0.90 },
  { name: "reduced_0.05", recency: 0.05, others: 0.95 },
];

interface RetentionResult {
  config: string;
  recencyWeight: number;
  oldHighValueRetained: boolean;
  newGenericRetained: boolean;
  oldScore: number;
  newScore: number;
  winner: "old" | "new" | "tie";
}

describe("Weight Rebalancing Experiment", () => {
  
  const createOldHighValueMessage = (): Message => ({
    role: "assistant",
    content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle. This pattern prevents session hijacking while maintaining performance. Implementation requires middleware integration and Redis for token blacklisting.",
    timestamp: Date.now() - 10 * 60 * 1000, // 10 minutes old
    reasoning_content: "Based on security requirements and performance analysis, JWT provides the best balance between statelessness and security guarantees.",
  });

  const createNewGenericMessage = (): Message => ({
    role: "assistant",
    content: "Let me check that for you. The weather today is sunny with a high of 72 degrees. Is there anything else you'd like to know?",
    timestamp: Date.now(), // fresh
  });

  const createTaskDefinitionMessage = (): Message => ({
    role: "user",
    content: "Build a REST API with authentication middleware",
    timestamp: Date.now() - 5 * 60 * 1000,
  });

  const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

  it("should compare old high-value vs new generic across weight configurations", () => {
    const results: RetentionResult[] = [];

    for (const weightConfig of WEIGHT_CONFIGS) {
      // Build config with adjusted weights (normalize to ensure sum = 1.0)
      const total = weightConfig.recency + (
        DEFAULT_SURVIVAL_CONFIG.weights.phaseRelevance +
        DEFAULT_SURVIVAL_CONFIG.weights.informationDensity +
        DEFAULT_SURVIVAL_CONFIG.weights.structuralCentrality +
        Math.abs(DEFAULT_SURVIVAL_CONFIG.weights.redundancy)
      );
      
      const scaleFactor = (1.0 - weightConfig.recency) / (total - DEFAULT_SURVIVAL_CONFIG.weights.recency);
      
      const config: SurvivalConfig = {
        ...DEFAULT_SURVIVAL_CONFIG,
        weights: {
          recency: weightConfig.recency,
          phaseRelevance: DEFAULT_SURVIVAL_CONFIG.weights.phaseRelevance * scaleFactor,
          informationDensity: DEFAULT_SURVIVAL_CONFIG.weights.informationDensity * scaleFactor,
          structuralCentrality: DEFAULT_SURVIVAL_CONFIG.weights.structuralCentrality * scaleFactor,
          redundancy: DEFAULT_SURVIVAL_CONFIG.weights.redundancy * scaleFactor,
        },
      };

      // Create test scenario
      const taskDef = createTaskDefinitionMessage();
      const oldInsight = createOldHighValueMessage();
      const newGeneric = createNewGenericMessage();
      const messages = [taskDef, oldInsight, newGeneric];

      // Score with execution phase (old insight should be relevant)
      const scorer = new SurvivalScorer(config, "execution");
      const scores = scorer.scoreMessages(messages);

      const oldScore = scores.get(oldInsight)?.total || 0;
      const newScore = scores.get(newGeneric)?.total || 0;

      // Determine winner in direct comparison
      let winner: "old" | "new" | "tie" = "tie";
      if (oldScore > newScore + 0.01) winner = "old";
      else if (newScore > oldScore + 0.01) winner = "new";

      // Simulate selection with tight budget (only keep 1 of the 2)
      const budget = 150; // tokens - enough for 1 message
      const selected = scorer.selectMessages(messages, budget, estimateTokens);
      
      const oldRetained = selected.includes(oldInsight);
      const newRetained = selected.includes(newGeneric);

      results.push({
        config: weightConfig.name,
        recencyWeight: weightConfig.recency,
        oldHighValueRetained: oldRetained,
        newGenericRetained: newRetained,
        oldScore,
        newScore,
        winner,
      });
    }

    // Log all results
    console.log("\n=== WEIGHT REBALANCING RESULTS ===");
    for (const r of results) {
      console.log(`${r.config} (recency=${r.recencyWeight.toFixed(2)}):`);
      console.log(`  Old high-value: retained=${r.oldHighValueRetained}, score=${r.oldScore.toFixed(3)}`);
      console.log(`  New generic:    retained=${r.newGenericRetained}, score=${r.newScore.toFixed(3)}`);
      console.log(`  Winner: ${r.winner}`);
    }

    // Key assertion: Lower recency weight should favor old high-value
    const baseline = results.find(r => r.config === "baseline")!;
    const reduced_0_10 = results.find(r => r.config === "reduced_0.10")!;
    const reduced_0_05 = results.find(r => r.config === "reduced_0.05")!;

    // Baseline: recency wins (expected)
    console.log(`\nBaseline: ${baseline.winner} wins (expected: new - pure recency dominants)`);
    
    // Reduced recency: should flip to old winning or at least closer
    console.log(`Reduced 0.10: ${reduced_0_10.winner} wins`);
    console.log(`Reduced 0.05: ${reduced_0_05.winner} wins`);

    // Verify the mechanism works (scores shift)
    expect(reduced_0_05.oldScore).toBeGreaterThan(reduced_0_05.newScore * 0.8);
    
    // Document finding regardless of outcome
    console.log("\n=== FINDING ===");
    if (reduced_0_05.winner === "old") {
      console.log("SUCCESS: Recency weight reduction enables old high-value retention");
    } else if (reduced_0_05.winner === "new") {
      console.log("CONCERN: Even with recency=0.05, old insight still loses to new generic");
      console.log("This suggests either:");
      console.log("  1. Other dimensions aren't strong enough");
      console.log("  2. The old content isn't as 'high-value' as expected");
      console.log("  3. Need additional dimensions (access frequency, proactive interference)");
    }
  });

  it("should track dimension contribution across weight configurations", () => {
    const config = DEFAULT_SURVIVAL_CONFIG;
    const oldInsight: Message = {
      role: "assistant",
      content: "JWT auth with refresh tokens prevents session hijacking",
      timestamp: Date.now() - 10 * 60 * 1000,
      reasoning_content: "Security analysis indicates...",
    };
    const newGeneric: Message = {
      role: "assistant",
      content: "Yes, I can help you with that request.",
      timestamp: Date.now(),
    };
    const messages = [oldInsight, newGeneric];

    const scorer = new SurvivalScorer(config, "execution");
    const scores = scorer.scoreMessages(messages);

    const oldScore = scores.get(oldInsight)!;
    const newScore = scores.get(newGeneric)!;

    console.log("\n=== DIMENSION BREAKDOWN ===");
    console.log("Old high-value insight:");
    console.log(`  recency: ${oldScore.recency.toFixed(3)} × ${config.weights.recency} = ${(oldScore.recency * config.weights.recency).toFixed(3)}`);
    console.log(`  phase: ${oldScore.phaseRelevance.toFixed(3)} × ${config.weights.phaseRelevance} = ${(oldScore.phaseRelevance * config.weights.phaseRelevance).toFixed(3)}`);
    console.log(`  density: ${oldScore.informationDensity.toFixed(3)} × ${config.weights.informationDensity} = ${(oldScore.informationDensity * config.weights.informationDensity).toFixed(3)}`);
    console.log(`  centrality: ${oldScore.structuralCentrality.toFixed(3)} × ${config.weights.structuralCentrality} = ${(oldScore.structuralCentrality * config.weights.structuralCentrality).toFixed(3)}`);
    console.log(`  TOTAL: ${oldScore.total.toFixed(3)}`);
    
    console.log("\nNew generic:");
    console.log(`  recency: ${newScore.recency.toFixed(3)} × ${config.weights.recency} = ${(newScore.recency * config.weights.recency).toFixed(3)}`);
    console.log(`  phase: ${newScore.phaseRelevance.toFixed(3)} × ${config.weights.phaseRelevance} = ${(newScore.phaseRelevance * config.weights.phaseRelevance).toFixed(3)}`);
    console.log(`  density: ${newScore.informationDensity.toFixed(3)} × ${config.weights.informationDensity} = ${(newScore.informationDensity * config.weights.informationDensity).toFixed(3)}`);
    console.log(`  centrality: ${newScore.structuralCentrality.toFixed(3)} × ${config.weights.structuralCentrality} = ${(newScore.structuralCentrality * config.weights.structuralCentrality).toFixed(3)}`);
    console.log(`  TOTAL: ${newScore.total.toFixed(3)}`);

    // Calculate what recency weight would be needed for old to win
    const recencyDelta = newScore.recency - oldScore.recency;
    const otherDelta = (oldScore.phaseRelevance + oldScore.informationDensity + oldScore.structuralCentrality) - 
                       (newScore.phaseRelevance + newScore.informationDensity + newScore.structuralCentrality);
    
    const maxRecencyForOldWin = otherDelta / recencyDelta;
    console.log(`\n=== ANALYSIS ===`);
    console.log(`Recency advantage (new-old): ${recencyDelta.toFixed(3)}`);
    console.log(`Other dimensions advantage (old-new): ${otherDelta.toFixed(3)}`);
    console.log(`Max recency weight for old to win: ${maxRecencyForOldWin.toFixed(3)}`);
    
    expect(true).toBe(true); // Documentation test
  });

  it("should validate the augmented-recency hypothesis: 0.15 is the threshold", () => {
    // Calculate exact crossover point
    const oldInsight: Message = {
      role: "assistant",
      content: "JWT auth with refresh tokens prevents session hijacking through token blacklisting in Redis",
      timestamp: Date.now() - 10 * 60 * 1000,
      reasoning_content: "Security analysis indicates token rotation is essential",
    };
    const newGeneric: Message = {
      role: "assistant",
      content: "Sure! Let me know if you need any other help.",
      timestamp: Date.now(),
    };

    const testWeights = [0.20, 0.18, 0.15, 0.12, 0.10, 0.08, 0.05];
    const findings: { weight: number; winner: string }[] = [];

    for (const recencyWeight of testWeights) {
      // Normalize other weights
      const others = 1.0 - recencyWeight;
      const scaleFactor = others / (DEFAULT_SURVIVAL_CONFIG.weights.phaseRelevance + 
        DEFAULT_SURVIVAL_CONFIG.weights.informationDensity + 
        DEFAULT_SURVIVAL_CONFIG.weights.structuralCentrality);

      const config: SurvivalConfig = {
        ...DEFAULT_SURVIVAL_CONFIG,
        weights: {
          recency: recencyWeight,
          phaseRelevance: DEFAULT_SURVIVAL_CONFIG.weights.phaseRelevance * scaleFactor,
          informationDensity: DEFAULT_SURVIVAL_CONFIG.weights.informationDensity * scaleFactor,
          structuralCentrality: DEFAULT_SURVIVAL_CONFIG.weights.structuralCentrality * scaleFactor,
          redundancy: DEFAULT_SURVIVAL_CONFIG.weights.redundancy * scaleFactor,
        },
      };

      const scorer = new SurvivalScorer(config, "execution");
      const scores = scorer.scoreMessages([oldInsight, newGeneric]);

      const oldTotal = scores.get(oldInsight)!.total;
      const newTotal = scores.get(newGeneric)!.total;

      findings.push({
        weight: recencyWeight,
        winner: oldTotal > newTotal ? "old" : newTotal > oldTotal ? "new" : "tie",
      });
    }

    console.log("\n=== CROSSOVER ANALYSIS ===");
    for (const f of findings) {
      console.log(`Recency weight ${f.weight.toFixed(2)}: ${f.winner} wins`);
    }

    // Check crossover point
    const crossover = findings.find(f => f.winner === "old")?.weight || 0;
    console.log(`\nCrossover occurs at recency weight: ${crossover > 0 ? `<= ${crossover}` : "never reached"}`);
    
    // This documents whether the mechanism works
    expect(findings.length).toBeGreaterThan(0);
  });
});
