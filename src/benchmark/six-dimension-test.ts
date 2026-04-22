/**
 * Six Dimension Survival Test
 * 
 * Tests whether v24d's 6th dimension (proactive interference) succeeds
 * where 5D failed (Session 22 falsification).
 * 
 * Session 22 finding: Even at recency=0.05, old high-value loses to new generic
 * This experiment: Does interference suppress generic content enough for old to win?
 */

import { SurvivalScorer, DEFAULT_SURVIVAL_CONFIG } from "../core/continuous-existence/survival-score";
import { InterferenceDetector } from "../core/interference-detector";
import type { Message } from "../core/memory";

// Types for test structure
interface TestScenario {
  name: string;
  description: string;
  messages: Message[];
  targetOld: Message;  // The old high-value message we want to survive
  targetNew: Message;  // The new generic message
}

interface TestResult {
  scenario: string;
  strategy: "recency" | "5d-survival" | "6d-survival";
  oldScore: number;
  newScore: number;
  oldRetained: boolean;
  newRetained: boolean;
  winner: "old" | "new" | "tie" | "both";
}

// Recreate v24d's SurvivalScorerWithInterference for testing
class SurvivalScorer6D extends SurvivalScorer {
  private interferenceDetector: InterferenceDetector = new InterferenceDetector();
  private recentProfiles: Array<{ index: number; profile: ReturnType<InterferenceDetector['extractProfile']> }> = [];
  
  private WINDOW_SIZE = 10;
  private INTERFERENCE_WEIGHT = 0.5;
  private OVERLAP_THRESHOLD = 0.3;

  scoreMessages6D(messages: Message[]): Map<Message, { total: number; base: number; interference: number }> {
    // First: track all messages for interference calculation
    this.recentProfiles = [];
    for (let i = 0; i < messages.length; i++) {
      const profile = this.interferenceDetector.extractProfile(messages[i]);
      this.recentProfiles.push({ index: i, profile });
    }

    // Get base scores from parent (5D)
    const baseScores = this.scoreMessages(messages);
    const results = new Map<Message, { total: number; base: number; interference: number }>();

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const baseScore = baseScores.get(msg)?.total || 0;
      
      // Calculate interference with recent messages
      const profile = this.recentProfiles[i].profile;
      let maxOverlap = 0;
      
      // Check overlap with more recent messages (only newer ones cause interference)
      for (let j = i + 1; j < messages.length && j < i + this.WINDOW_SIZE; j++) {
        const recentProfile = this.recentProfiles[j].profile;
        
        // Calculate Jaccard similarity
        const entityUnion = new Set([...profile.entities, ...recentProfile.entities]);
        const entityIntersect = new Set([...profile.entities].filter(e => recentProfile.entities.has(e)));
        const entityOverlap = entityUnion.size > 0 ? entityIntersect.size / entityUnion.size : 0;
        
        const conceptUnion = new Set([...profile.concepts, ...recentProfile.concepts]);
        const conceptIntersect = new Set([...profile.concepts].filter(c => recentProfile.concepts.has(c)));
        const conceptOverlap = conceptUnion.size > 0 ? conceptIntersect.size / conceptUnion.size : 0;
        
        const actionUnion = new Set([...profile.actions, ...recentProfile.actions]);
        const actionIntersect = new Set([...profile.actions].filter(a => recentProfile.actions.has(a)));
        const actionOverlap = actionUnion.size > 0 ? actionIntersect.size / actionUnion.size : 0;
        
        const overlap = (entityOverlap + conceptOverlap + actionOverlap) / 3;
        maxOverlap = Math.max(maxOverlap, overlap);
      }

      // Calculate interference modifier
      let interferenceModifier = 1.0;
      let interferenceMagnitude = 0;
      
      if (maxOverlap > this.OVERLAP_THRESHOLD) {
        // Negative signal: higher overlap = more penalty
        interferenceMagnitude = -Math.pow(maxOverlap, 1.5);
        interferenceModifier = 1.0 + (interferenceMagnitude * this.INTERFERENCE_WEIGHT);
      }

      const adjustedScore = baseScore * interferenceModifier;
      
      results.set(msg, {
        total: adjustedScore,
        base: baseScore,
        interference: interferenceMagnitude
      });
    }

    return results;
  }

  selectMessages6D(
    messages: Message[],
    maxTokens: number,
    estimateTokens: (text: string) => number
  ): Message[] {
    if (messages.length === 0) return [];
    
    const scored = this.scoreMessages6D(messages);
    
    // Sort by total score descending
    const sorted = [...messages].sort((a, b) => {
      const scoreA = scored.get(a)?.total || 0;
      const scoreB = scored.get(b)?.total || 0;
      return scoreB - scoreA;
    });

    const survivors: Message[] = [];
    let tokenCount = 0;

    for (const msg of sorted) {
      const text = JSON.stringify(msg);
      const tokens = estimateTokens(text);
      
      if (tokenCount + tokens <= maxTokens) {
        survivors.push(msg);
        tokenCount += tokens;
      }
    }

    return survivors;
  }
}

// Test scenarios
function createScenarios(): TestScenario[] {
  const scenarios: TestScenario[] = [];

  // Scenario 1: Same domain overlap (interference SHOULD suppress old auth)
  const oldAuth: Message = {
    role: "assistant",
    content: "Critical insight: JWT authentication should use refresh tokens with Redis blacklisting. This prevents session hijacking while maintaining stateless architecture.",
    timestamp: Date.now() - 10 * 60 * 1000,
    reasoning_content: "Security analysis shows token rotation is essential",
  };
  
  const newAuth: Message = {
    role: "assistant",
    content: "I'll implement the auth middleware now. The JWT validation goes in the express middleware chain.",
    timestamp: Date.now() - 2 * 60 * 1000,
  };
  
  const newestAuth: Message = {
    role: "assistant",
    content: "Auth tokens are configured. The JWT secret is in environment variables.",
    timestamp: Date.now(),
  };

  scenarios.push({
    name: "same-domain",
    description: "3 auth messages - interference should suppress older, keep newest",
    messages: [oldAuth, newAuth, newestAuth],
    targetOld: oldAuth,
    targetNew: newestAuth,
  });

  // Scenario 2: Cross-domain - the core falsification test
  const oldJWT: Message = {
    role: "assistant",
    content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle. This pattern prevents session hijacking while maintaining performance. Implementation requires middleware integration and Redis for token blacklisting.",
    timestamp: Date.now() - 10 * 60 * 1000,
    reasoning_content: "Based on security requirements and performance analysis, JWT provides the best balance between statelessness and security guarantees.",
  };

  const newGeneric: Message = {
    role: "assistant",
    content: "Let me check that for you. The weather today is sunny with a high of 72 degrees. Is there anything else you'd like to know?",
    timestamp: Date.now(),
  };

  const taskDef: Message = {
    role: "user",
    content: "Build a REST API with authentication middleware",
    timestamp: Date.now() - 5 * 60 * 1000,
  };

  scenarios.push({
    name: "cross-domain",
    description: "Old JWT insight vs new generic weather - interference should NOT suppress JWT",
    messages: [taskDef, oldJWT, newGeneric],
    targetOld: oldJWT,
    targetNew: newGeneric,
  });

  // Scenario 3: Mixed domains
  const authMsg: Message = {
    role: "assistant",
    content: "JWT authentication implemented with middleware. Tokens expire in 15 minutes.",
    timestamp: Date.now() - 8 * 60 * 1000,
  };

  const weatherMsg: Message = {
    role: "assistant",
    content: "Checking weather API... current temperature is 65F with partly cloudy skies.",
    timestamp: Date.now() - 6 * 60 * 1000,
  };

  const dbMsg: Message = {
    role: "assistant",
    content: "Database schema defined with users table and password_hash field.",
    timestamp: Date.now() - 4 * 60 * 1000,
  };

  const genericMsg: Message = {
    role: "assistant",
    content: "Yes, I can help with that request. What else do you need?",
    timestamp: Date.now() - 1 * 60 * 1000,
  };

  scenarios.push({
    name: "mixed-domains",
    description: "4 messages from different domains - interference should keep diversity",
    messages: [authMsg, weatherMsg, dbMsg, genericMsg],
    targetOld: authMsg,
    targetNew: genericMsg,
  });

  return scenarios;
}

// Run single scenario with all strategies
function runScenario(scenario: TestScenario): TestResult[] {
  const results: TestResult[] = [];
  const estimateTokens = (text: string) => Math.ceil(text.length / 4);

  // Strategy 1: Recency-only (baseline)
  const recencyOld = scenario.targetOld.timestamp || 0;
  const recencyNew = scenario.targetNew.timestamp || 0;
  const recencyWinner = recencyOld > recencyNew ? "old" : "new";
  
  results.push({
    scenario: scenario.name,
    strategy: "recency",
    oldScore: recencyOld,
    newScore: recencyNew,
    oldRetained: recencyOld >= recencyNew,
    newRetained: recencyNew >= recencyOld,
    winner: recencyWinner,
  });

  // Strategy 2: 5D Survival (expected to fail based on Session 22)
  const scorer5D = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, "execution");
  const scores5D = scorer5D.scoreMessages(scenario.messages);
  const oldScore5D = scores5D.get(scenario.targetOld)?.total || 0;
  const newScore5D = scores5D.get(scenario.targetNew)?.total || 0;
  
  const budget5D = 150;
  const selected5D = scorer5D.selectMessages(scenario.messages, budget5D, estimateTokens);
  
  let winner5D: "old" | "new" | "tie" | "both" = "tie";
  const oldRetained5D = selected5D.includes(scenario.targetOld);
  const newRetained5D = selected5D.includes(scenario.targetNew);
  
  if (oldRetained5D && !newRetained5D) winner5D = "old";
  else if (!oldRetained5D && newRetained5D) winner5D = "new";
  else if (oldRetained5D && newRetained5D) winner5D = "both";
  
  results.push({
    scenario: scenario.name,
    strategy: "5d-survival",
    oldScore: oldScore5D,
    newScore: newScore5D,
    oldRetained: oldRetained5D,
    newRetained: newRetained5D,
    winner: winner5D,
  });

  // Strategy 3: 6D Survival with interference (the test)
  const scorer6D = new SurvivalScorer6D(DEFAULT_SURVIVAL_CONFIG, "execution");
  const scores6D = scorer6D.scoreMessages6D(scenario.messages);
  const oldScore6D = scores6D.get(scenario.targetOld)?.total || 0;
  const newScore6D = scores6D.get(scenario.targetNew)?.total || 0;
  
  const budget6D = 150;
  const selected6D = scorer6D.selectMessages6D(scenario.messages, budget6D, estimateTokens);
  
  let winner6D: "old" | "new" | "tie" | "both" = "tie";
  const oldRetained6D = selected6D.includes(scenario.targetOld);
  const newRetained6D = selected6D.includes(scenario.targetNew);
  
  if (oldRetained6D && !newRetained6D) winner6D = "old";
  else if (!oldRetained6D && newRetained6D) winner6D = "new";
  else if (oldRetained6D && newRetained6D) winner6D = "both";
  
  results.push({
    scenario: scenario.name,
    strategy: "6d-survival",
    oldScore: oldScore6D,
    newScore: newScore6D,
    oldRetained: oldRetained6D,
    newRetained: newRetained6D,
    winner: winner6D,
  });

  return results;
}

// Main test function
export function runSixDimensionTest(): { success: boolean; results: TestResult[]; summary: string } {
  console.log("\n=== SIX DIMENSION SURVIVAL TEST ===");
  console.log("Testing: Does 6D (with interference) succeed where 5D failed?\n");

  const scenarios = createScenarios();
  const allResults: TestResult[] = [];

  for (const scenario of scenarios) {
    console.log(`\n--- Scenario: ${scenario.name} ---`);
    console.log(`Description: ${scenario.description}`);
    
    const results = runScenario(scenario);
    
    for (const r of results) {
      console.log(`${r.strategy.padEnd(15)}: Old=${r.oldScore.toFixed(3)}, New=${r.newScore.toFixed(3)}, Winner=${r.winner}`);
      allResults.push(r);
    }
  }

  // Summary analysis
  console.log("\n=== SUMMARY ===");
  
  const crossDomainResults = allResults.filter(r => r.scenario === "cross-domain");
  const sixDCross = crossDomainResults.find(r => r.strategy === "6d-survival");
  const fiveDCross = crossDomainResults.find(r => r.strategy === "5d-survival");
  
  let summary = "";
  let success = false;
  
  if (sixDCross && fiveDCross) {
    console.log("\nCross-domain scenario (core falsification test):");
    console.log(`  5D result: ${fiveDCross.winner} wins (${fiveDCross.oldRetained ? 'old kept' : 'old dropped'}, ${fiveDCross.newRetained ? 'new kept' : 'new dropped'})`);
    console.log(`  6D result: ${sixDCross.winner} wins (${sixDCross.oldRetained ? 'old kept' : 'old dropped'}, ${sixDCross.newRetained ? 'new kept' : 'new dropped'})`);
    
    if (sixDCross.winner === "old" && fiveDCross.winner === "new") {
      summary = "SUCCESS: 6D solves the falsification - old high-value wins with interference";
      success = true;
    } else if (sixDCross.winner === "new" && fiveDCross.winner === "new") {
      summary = "FAILURE: Both 5D and 6D fail - old high-value still loses";
      success = false;
    } else if (sixDCross.winner === "both") {
      summary = "PARTIAL: Both retained - different mechanism but old survives";
      success = true;
    } else {
      summary = `UNEXPECTED: 5D=${fiveDCross.winner}, 6D=${sixDCross.winner}`;
      success = false;
    }
    
    console.log(`\n*** ${summary} ***`);
  }

  return { success, results: allResults, summary };
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runSixDimensionTest();
}
