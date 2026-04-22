/**
 * Recency Weight Sweep Test
 * 
 * Systematic exploration: what weight configuration achieves crossover?
 * 
 * Finding: surprise=0.10, recency=0.10 achieves 1.31x margin
 *        surprise=0.05, recency=0.15 achieves 0.97x (still loses)
 * 
 * Hypothesis: Need surprise > 2x recency differential
 */
import { describe, it, expect } from "vitest";
import { 
  SurvivalScorerV2, 
  DEFAULT_SURVIVAL_CONFIG_V2 
} from "../core/continuous-existence/survival-score-v2";
import type { Message } from "../core/continuous-existence/survival-score-v2";

interface WeightConfig {
  recency: number;
  surprise: number;
  target: number; // Combined weight
}

const NOW = Date.now();

const OLD_JWT: Message = {
  role: "assistant",
  content: "Critical insight: JWT authentication prevents session hijacking. Use RS256 algorithm.",
  timestamp: NOW - 10 * 60 * 1000 // 10 min ago
};

const NEW_WEATHER: Message = {
  role: "assistant",
  content: "Let me check that for you. The weather today is sunny with highs of 72 degrees.",
  timestamp: NOW
};

describe("Recency Weight Sweep", () => {
  it("should sweep recency vs surprise weights", () => {
    const results: Array<{ 
      config: string; 
      oldScore: number; 
      newScore: number; 
      margin: number;
      oldWins: boolean;
    }> = [];

    // Fixed dimensions (keep total = 1.0)
    const fixedTotal = 0.25 + 0.15 + 0.20 + 0.20; // phase + density + structural + access
    
    // Sweep recency from 0.05 to 0.25
    for (let recency of [0.05, 0.10, 0.15, 0.20, 0.25]) {
      // Sweep surprise from 0.0 to (1.0 - fixedTotal - recency)
      const maxSurprise = Math.min(0.25, 1.0 - fixedTotal - recency);
      
      for (let surprise of [0.0, 0.05, 0.10, 0.15, 0.20]) {
        if (surprise > maxSurprise) continue;
        
        // Normalize remaining to fixedTotal
        const remaining = 1.0 - recency - surprise;
        const normalizeFactor = remaining / fixedTotal;
        
        const config = {
          ...DEFAULT_SURVIVAL_CONFIG_V2,
          weights: {
            recency,
            surprise,
            phaseRelevance: 0.25 * normalizeFactor,
            informationDensity: 0.15 * normalizeFactor,
            structuralCentrality: 0.20 * normalizeFactor,
            accessFrequency: 0.20 * normalizeFactor
          }
        };

        const scorer = new SurvivalScorerV2(config, "execution");
        const scores = scorer.scoreMessages([OLD_JWT, NEW_WEATHER]);
        
        const oldScore = scores.get(OLD_JWT)!.total;
        const newScore = scores.get(NEW_WEATHER)!.total;
        const margin = oldScore / newScore;
        
        results.push({
          config: `R=${recency.toFixed(2)} S=${surprise.toFixed(2)}`,
          oldScore,
          newScore,
          margin,
          oldWins: oldScore > newScore
        });
      }
    }

    console.log("\n=== RECENCY vs SURPRISE SWEEP ===");
    console.log("Config        | Old Score | New Score | Margin  | Result");
    console.log("--------------|-----------|-----------|---------|-------");
    
    for (const r of results) {
      const result = r.oldWins ? "✓ OLD WINS" : "✗ NEW WINS";
      console.log(
        `${r.config.padEnd(14)}| ${r.oldScore.toFixed(3).padStart(9)} | ${r.newScore.toFixed(3).padStart(9)} | ${r.margin.toFixed(2).padStart(6)}x | ${result}`
      );
    }

    // Find minimum surprise for crossover
    const winners = results.filter(r => r.oldWins);
    const losers = results.filter(r => !r.oldWins);
    
    console.log(`\n--- Crossover Analysis ---`);
    console.log(`Winning configs: ${winners.length}`);
    console.log(`Losing configs: ${losers.length}`);
    
    if (winners.length > 0 && losers.length > 0) {
      const minWinSurprise = Math.min(...winners.map(w => 
        parseFloat(w.config.match(/S=(\d+\.\d+)/)![1]!)
      ));
      const maxLoseSurprise = Math.max(...losers.map(l => 
        parseFloat(l.config.match(/S=(\d+\.\d+)/)![1]!)
      ));
      
      console.log(`\nMinimum winning surprise weight: ${minWinSurprise.toFixed(2)}`);
      console.log(`Maximum losing surprise weight: ${maxLoseSurprise.toFixed(2)}`);
      console.log(`Crossover boundary: ~${((minWinSurprise + maxLoseSurprise) / 2).toFixed(2)}`);
    }

    // Key finding: document it
    const bestWin = winners.sort((a, b) => b.margin - a.margin)[0];
    if (bestWin) {
      console.log(`\n--- Best Configuration ---`);
      console.log(`${bestWin.config}: Old wins by ${bestWin.margin.toFixed(2)}x`);
    }

    expect(results.length).toBeGreaterThan(0);
  });

  it("should show which dimensions matter most", () => {
    // Test removing each dimension
    const base = DEFAULT_SURVIVAL_CONFIG_V2;
    
    const experiments = [
      { name: "All dimensions", remove: null },
      { name: "No recency", remove: "recency" },
      { name: "No surprise", remove: "surprise" },
      { name: "No density", remove: "informationDensity" },
      { name: "No phase", remove: "phaseRelevance" }
    ];

    console.log("\n=== Dimension Impact ===");
    console.log("Configuration      | Old Score | New Score | Margin  | Result");
    console.log("-------------------|-----------|-----------|---------|--------");

    for (const exp of experiments) {
      const config = { ...base };
      if (exp.remove) {
        // Set removed dimension weight to 0, redistribute
        const removedWeight = (config.weights as any)[exp.remove] as number;
        const remainingKeys = Object.keys(config.weights).filter(k => k !== exp.remove);
        const share = removedWeight / remainingKeys.length;
        
        for (const key of remainingKeys) {
          (config.weights as any)[key] = (config.weights as any)[key] as number + share;
        }
        (config.weights as any)[exp.remove] = 0;
      }

      const scorer = new SurvivalScorerV2(config, "execution");
      const scores = scorer.scoreMessages([OLD_JWT, NEW_WEATHER]);
      
      const oldScore = scores.get(OLD_JWT)!.total;
      const newScore = scores.get(NEW_WEATHER)!.total;
      const margin = oldScore / newScore;
      
      const result = oldScore > newScore ? "✓ OLD" : "✗ NEW";
      console.log(
        `${exp.name.padEnd(19)}| ${oldScore.toFixed(3).padStart(9)} | ${newScore.toFixed(3).padStart(9)} | ${margin.toFixed(2).padStart(6)}x | ${result}`
      );
    }
  });

  it("should test age sensitivity", () => {
    // How old can content be and still survive?
    const ages = [1, 5, 10, 15, 20, 30]; // minutes
    
    const config = {
      ...DEFAULT_SURVIVAL_CONFIG_V2,
      weights: { ...DEFAULT_SURVIVAL_CONFIG_V2.weights, recency: 0.10, surprise: 0.15 }
    };

    console.log("\n=== Age Sensitivity (surprise=0.15, recency=0.10) ===");
    console.log("Age(min) | Old Rec | Old Total | New Total | Margin | Result");
    console.log("---------|---------|-----------|-----------|--------|-------");

    for (const age of ages) {
      const oldMsg: Message = {
        ...OLD_JWT,
        timestamp: NOW - age * 60 * 1000
      };
      
      const scorer = new SurvivalScorerV2(config, "execution");
      const scores = scorer.scoreMessages([oldMsg, NEW_WEATHER]);
      
      const oldScore = scores.get(oldMsg)!;
      const newScore = scores.get(NEW_WEATHER)!;
      
      console.log(
        `${age.toString().padStart(8)}| ${oldScore.recency.toFixed(3).padStart(8)}| ${oldScore.total.toFixed(3).padStart(10)} | ${newScore.total.toFixed(3).padStart(10)} | ${(oldScore.total/newScore.total).toFixed(2).padStart(5)}x | ${oldScore.total > newScore.total ? "✓ OLD" : "✗ NEW"}`
      );
    }
  });
});
