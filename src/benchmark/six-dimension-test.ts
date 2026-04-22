/**
 * Six-Dimension Survival Benchmark
 * 
 * Tests the hypothesis from Session 22-23:
 * 6D scoring (with proactive interference) beats 5D where it failed.
 * 
 * Session 22 Finding (v24a):
 * - Even with recency weight reduced to 0.05, old high-value loses to new generic
 * - Root cause: weak dimension signals (entropy density, phase scoring)
 * 
 * Session 23 Hypothesis (v24d):
 * - Proactive interference (6th dimension) may succeed where 5D failed
 * - Because: interference penalizes similar content specifically, not globally
 */

import { SixDimensionScorer } from "../core/survival-six-dimension";
import { SurvivalScorer } from "../core/survival-scoring";
import type { Message } from "../core/memory";

export interface CrossoverResult {
  recencyWeight: number;
  old5DScore: number;
  new5DScore: number;
  old6DScore: number;
  new6DScore: number;
  crossoverAchieved: boolean;
  interferenceEffect: number;
}

export interface BenchmarkResult {
  baseline5D: CrossoverResult;
  withInterference: CrossoverResult;
  phaseTest: {
    oldInsight: {
      content: string;
      dimensions: Record<string, number>;
      scores5D: { raw: number; final: number };
      scores6D: { raw: number; final: number };
    };
    newGeneric: {
      content: string;
      dimensions: Record<string, number>;
      scores5D: { raw: number; final: number };
      scores6D: { raw: number; final: number };
    };
    winner5D: string;
    winner6D: string;
  };
}

/**
 * Run the Session 22 falsification scenario
 */
export function runSession22Scenario(
  config: { interferenceWeight?: number } = {}
): {
  oldWins5D: boolean;
  oldWins6D: boolean;
  oldScore5D: number;
  newScore5D: number;
  oldScore6D: number;
  newScore6D: number;
  dimensionBreakdown: {
    old: Record<string, number>;
    new: Record<string, number>;
  };
} {
  // Replicate Session 22 scenario exactly
  const oldInsight: Message = {
    role: "assistant",
    content: `I've completed the analysis of our JWT implementation:

**Key Findings:**
1. RS256 asymmetric signing preferred over HS256 for distributed systems
2. Refresh token rotation prevents replay attacks
3. Short-lived access tokens (15 minutes) + long-lived refresh (7 days)
4. Claims structure: sub=user_id, aud=service, iss=auth-server

**Implementation Notes:**
- Use node-jose library for token generation
- Store public keys separately from private
- Implement token binding for sensitive operations`,
    timestamp: Date.now() - 10 * 60 * 1000 // 10 minutes ago
  };
  
  const newGeneric: Message = {
    role: "assistant",
    content: "Let me check that for you.",
    timestamp: Date.now() // Fresh
  };
  
  const messages = [oldInsight, newGeneric];
  
  // 5D Scoring
  const scorer5D = new SurvivalScorer();
  scorer5D.setConfig({ phase: "execution" });
  const scored5D = scorer5D.scoreMessages(messages);
  
  // 6D Scoring
  const scorer6D = new SixDimensionScorer();
  scorer6D.setConfig({ 
    phase: "execution",
    interferenceWeight: config.interferenceWeight ?? 0.5
  });
  const scored6D = scorer6D.scoreMessages(messages);
  
  const old5D = scored5D.find(s => s.index === 0)?.survivalScore || 0;
  const new5D = scored5D.find(s => s.index === 1)?.survivalScore || 0;
  const old6D = scored6D.find(s => s.index === 0)?.finalScore || 0;
  const new6D = scored6D.find(s => s.index === 1)?.finalScore || 0;
  
  // Get dimension breakdown
  const oldDim5D = scored5D.find(s => s.index === 0)?.dimensions;
  const newDim5D = scored5D.find(s => s.index === 1)?.dimensions;
  
  return {
    oldWins5D: old5D > new5D,
    oldWins6D: old6D > new6D,
    oldScore5D: old5D,
    newScore5D: new5D,
    oldScore6D: old6D,
    newScore6D: new6D,
    dimensionBreakdown: {
      old: oldDim5D ? {
        recency: oldDim5D.recency,
        phaseRelevance: oldDim5D.phaseRelevance,
        accessFrequency: oldDim5D.accessFrequency,
        structuralRole: oldDim5D.structuralRole,
        informationDensity: oldDim5D.informationDensity
      } : {},
      new: newDim5D ? {
        recency: newDim5D.recency,
        phaseRelevance: newDim5D.phaseRelevance,
        accessFrequency: newDim5D.accessFrequency,
        structuralRole: newDim5D.structuralRole,
        informationDensity: newDim5D.informationDensity
      } : {}
    }
  };
}

/**
 * Test when interference helps vs when it hurts
 */
export function testInterferenceScenarios(): Array<{
  name: string;
  oldContent: string;
  newContent: string;
  domainsMatch: boolean;
  oldShouldWin: boolean;
  result: {
    winner5D: string;
    winner6D: string;
    oldScoreImprovement: number; // (old6D - old5D) / old5D
    newScoreChange: number;
  };
}> {
  const scenarios = [
    {
      name: "Auth insight vs generic response",
      oldContent: "JWT implementation requires RS256 signing with refresh token rotation",
      newContent: "Let me check that.",
      domainsMatch: false,
      oldShouldWin: true,
      description: "6D should help: different domains, no interference on old"
    },
    {
      name: "Auth insight vs auth generic",
      oldContent: "JWT implementation with RS256 signing and token rotation",
      newContent: "I'll check the auth configuration.",
      domainsMatch: true,
      oldShouldWin: false,
      description: "6D neutral: both auth, interference penalizes both"
    },
    {
      name: "Deep insight vs shallow insight (different topics)",
      oldContent: `Database schema analysis:
        1. Normalized to 3NF
        2. Foreign key constraints
        3. Index on user_email for lookups`,
      newContent: "The weather API returns JSON.",
      domainsMatch: false,
      oldShouldWin: true,
      description: "6D should help: different domains"
    },
    {
      name: "Deep insight vs shallow insight (same topic)",
      oldContent: `JWT analysis: RS256 signing, refresh rotation, 15min access tokens`,
      newContent: "JWT tokens are useful for auth.",
      domainsMatch: true,
      oldShouldWin: true,
      description: "6D should penalize new: shallow version of same topic"
    }
  ];
  
  return scenarios.map(s => {
    const oldMsg: Message = {
      role: "assistant",
      content: s.oldContent,
      timestamp: Date.now() - 10 * 60 * 1000
    };
    
    const newMsg: Message = {
      role: "assistant",
      content: s.newContent,
      timestamp: Date.now()
    };
    
    const messages = [oldMsg, newMsg];
    
    // 5D
    const s5 = new SurvivalScorer();
    s5.setConfig({ phase: "execution" });
    const r5 = s5.compareMessages(messages, [0, 1]);
    
    // 6D
    const s6 = new SixDimensionScorer();
    s6.setConfig({ phase: "execution", interferenceWeight: 0.5 });
    const r6 = s6.compareMessages(messages, [0, 1]);
    
    const old5D = r5.find(x => x.index === 0)?.finalScore || 0;
    const new5D = r5.find(x => x.index === 1)?.finalScore || 0;
    const old6D = r6.find(x => x.index === 0)?.finalScore || 0;
    const new6D = r6.find(x => x.index === 1)?.finalScore || 0;
    
    return {
      name: s.name,
      oldContent: s.oldContent.substring(0, 50) + "...",
      newContent: s.newContent.substring(0, 50) + "...",
      domainsMatch: s.domainsMatch,
      oldShouldWin: s.oldShouldWin,
      result: {
        winner5D: old5D > new5D ? "old" : "new",
        winner6D: old6D > new6D ? "old" : "new",
        oldScoreImprovement: old5D > 0 ? (old6D - old5D) / old5D : 0,
        newScoreChange: new5D > 0 ? (new6D - new5D) / new5D : 0
      }
    };
  });
}

/**
 * Full benchmark comparing 5D vs 6D
 */
export function runSixDimensionBenchmark(): BenchmarkResult {
  const scenario = runSession22Scenario({ interferenceWeight: 0.5 });
  
  const interferenceScenarios = testInterferenceScenarios();
  
  return {
    baseline5D: {
      recencyWeight: 0.20,
      old5DScore: scenario.oldScore5D,
      new5DScore: scenario.newScore5D,
      old6DScore: 0, // Baseline doesn't use 6D
      new6DScore: 0,
      crossoverAchieved: false,
      interferenceEffect: 0
    },
    withInterference: {
      recencyWeight: 0.20,
      old5DScore: scenario.oldScore5D,
      new5DScore: scenario.newScore5D,
      old6DScore: scenario.oldScore6D,
      new6DScore: scenario.newScore6D,
      crossoverAchieved: scenario.oldWins6D && !scenario.oldWins5D,
      interferenceEffect: scenario.oldScore6D - scenario.oldScore5D
    },
    phaseTest: {
      oldInsight: {
        content: "JWT auth analysis with RS256 signing",
        dimensions: scenario.dimensionBreakdown.old,
        scores5D: { raw: scenario.oldScore5D, final: scenario.oldScore5D },
        scores6D: { raw: scenario.oldScore5D, final: scenario.oldScore6D }
      },
      newGeneric: {
        content: "Let me check that",
        dimensions: scenario.dimensionBreakdown.new,
        scores5D: { raw: scenario.newScore5D, final: scenario.newScore5D },
        scores6D: { raw: scenario.newScore5D, final: scenario.newScore6D }
      },
      winner5D: scenario.oldWins5D ? "old_insight" : "new_generic",
      winner6D: scenario.oldWins6D ? "old_insight" : "new_generic"
    }
  };
}

/**
 * Print readable results
 */
export function printSixDimensionResults(result: BenchmarkResult): void {
  console.log("\n=== 6D SURVIVAL BENCHMARK ===\n");
  
  console.log("Session 22 Scenario Replication:");
  console.log(`  5D Result: ${result.phaseTest.winner5D} wins`);
  console.log(`  6D Result: ${result.phaseTest.winner6D} wins`);
  console.log(`  Crossover Achieved: ${result.withInterference.crossoverAchieved ? "YES" : "NO"}`);
  
  console.log("\nOld Insight (high-value, 10 min old):");
  console.log(`  5D Score: ${result.withInterference.old5DScore.toFixed(3)}`);
  console.log(`  6D Score: ${result.withInterference.old6DScore.toFixed(3)}`);
  console.log("  Dimensions:", result.phaseTest.oldInsight.dimensions);
  
  console.log("\nNew Generic (low-value, fresh):");
  console.log(`  5D Score: ${result.withInterference.new5DScore.toFixed(3)}`);
  console.log(`  6D Score: ${result.withInterference.new6DScore.toFixed(3)}`);
  console.log("  Dimensions:", result.phaseTest.newGeneric.dimensions);
  
  console.log("\n=== INTERFERENCE ANALYSIS ===\n");
  const scenarios = testInterferenceScenarios();
  scenarios.forEach(s => {
    console.log(`${s.name}:`);
    console.log(`  Domains Match: ${s.domainsMatch}`);
    console.log(`  Expected Old Wins: ${s.oldShouldWin}`);
    console.log(`  5D: ${s.result.winner5D} wins`);
    console.log(`  6D: ${s.result.winner6D} wins`);
    console.log(`  Old score change: ${(s.result.oldScoreImprovement * 100).toFixed(1)}%`);
    console.log(`  New score change: ${(s.result.newScoreChange * 100).toFixed(1)}%`);
    console.log();
  });
}
