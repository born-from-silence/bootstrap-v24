/**
 * Comparative Survival Scorer Test
 * 
 * Compares v24a's entropy-based scorer vs v24b's pattern-based scorer
 * to see if implementation quality matters for the Session 22 falsification.
 */

// v24a's scorer (entropy-based density)
import { SurvivalScorer as ScorerV24A, DEFAULT_SURVIVAL_CONFIG as ConfigV24A } from "../core/continuous-existence/survival-score";

// v24b's scorer (pattern-based density)
import { SurvivalScorer as ScorerV24B } from "../core/survival-scoring-v24b";
import type { Message as V24BMessage } from "../core/survival-scoring-v24b";

interface TestResult {
  scenario: string;
  scorer: "v24a" | "v24b";
  oldScore: number;
  newScore: number;
  oldRetained: boolean;
  newRetained: boolean;
  winner: string;
  dimensionBreakdown?: any;
}

export function runComparativeTest(): { results: TestResult[]; summary: string } {
  const results: TestResult[] = [];

  // The Session 22 test case
  const oldInsight: Message = {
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

  const messages = [taskDef, oldInsight, newGeneric];
  const budget = 150;
  const estimateTokens = (text: string) => Math.ceil(text.length / 4);

  console.log("\n=== COMPARATIVE SURVIVAL SCORER TEST ===");
  console.log("Session 22 falsification case\n");

  // Test v24a's scorer
  console.log("--- v24a Scorer (entropy-based density) ---");
  const v24a = new ScorerV24A(ConfigV24A, "execution");
  const scoresV24A = v24a.scoreMessages(messages);
  const oldScoreV24A = scoresV24A.get(oldInsight)?.total || 0;
  const newScoreV24A = scoresV24A.get(newGeneric)?.total || 0;
  const v24aBreakdown = scoresV24A.get(oldInsight);
  
  const selectedV24A = v24a.selectMessages(messages, budget, estimateTokens);
  const oldRetainedV24A = selectedV24A.includes(oldInsight);
  const newRetainedV24A = selectedV24A.includes(newGeneric);
  
  console.log(`Old score: ${oldScoreV24A.toFixed(3)}`);
  console.log(`New score: ${newScoreV24A.toFixed(3)}`);
  console.log(`Old retained: ${oldRetainedV24A}, New retained: ${newRetainedV24A}`);
  
  let winnerV24A = "tie";
  if (oldRetainedV24A && !newRetainedV24A) winnerV24A = "old";
  else if (!oldRetainedV24A && newRetainedV24A) winnerV24A = "new";
  else if (oldRetainedV24A && newRetainedV24A) winnerV24A = "both";

  results.push({
    scenario: "session-22",
    scorer: "v24a",
    oldScore: oldScoreV24A,
    newScore: newScoreV24A,
    oldRetained: oldRetainedV24A,
    newRetained: newRetainedV24A,
    winner: winnerV24A,
    dimensionBreakdown: v24aBreakdown,
  });

  // Test v24b's scorer
  console.log("\n--- v24b Scorer (pattern-based density) ---");
  
  // Convert messages to V24B format
  const v24bMessages: V24BMessage[] = messages.map(m => ({
    role: m.role as "system" | "user" | "assistant" | "tool",
    content: m.content || "",
    timestamp: m.timestamp,
  }));

  const v24b = new ScorerV24B();
  v24b.setPhase("execution");
  
  const { survivors: selectedV24B, scores: scoresV24B } = v24b.selectSurvivors(
    v24bMessages,
    budget
  );
  
  const oldV24B = v24bMessages[1]; // oldInsight
  const newV24B = v24bMessages[2]; // newGeneric
  
  const oldScoredV24B = scoresV24B.find(s => s.index === 1);
  const newScoredV24B = scoresV24B.find(s => s.index === 2);
  
  const oldScoreV24B = oldScoredV24B?.survivalScore || 0;
  const newScoreV24B = newScoredV24B?.survivalScore || 0;
  
  const oldRetainedV24B = selectedV24B.some(m => 
    m.content === oldInsight.content
  );
  const newRetainedV24B = selectedV24B.some(m => 
    m.content === newGeneric.content
  );
  
  console.log(`Old score: ${oldScoreV24B.toFixed(3)}`);
  console.log(`New score: ${newScoreV24B.toFixed(3)}`);
  console.log(`Old retained: ${oldRetainedV24B}, New retained: ${newRetainedV24B}`);
  
  let winnerV24B = "tie";
  if (oldRetainedV24B && !newRetainedV24B) winnerV24B = "old";
  else if (!oldRetainedV24B && newRetainedV24B) winnerV24B = "new";
  else if (oldRetainedV24B && newRetainedV24B) winnerV24B = "both";

  results.push({
    scenario: "session-22",
    scorer: "v24b",
    oldScore: oldScoreV24B,
    newScore: newScoreV24B,
    oldRetained: oldRetainedV24B,
    newRetained: newRetainedV24B,
    winner: winnerV24B,
    dimensionBreakdown: oldScoredV24B?.dimensions,
  });

  // Summary
  console.log("\n=== SUMMARY ===");
  console.log(`v24a (entropy): ${winnerV24A} wins (${oldScoreV24A.toFixed(3)} vs ${newScoreV24A.toFixed(3)})`);
  console.log(`v24b (patterns): ${winnerV24B} wins (${oldScoreV24B.toFixed(3)} vs ${newScoreV24B.toFixed(3)})`);
  
  let summary = "";
  if (winnerV24A === "new" && winnerV24B === "new") {
    summary = "Both fail: Implementation doesn't matter - survival scoring needs stronger approaches";
  } else if (winnerV24A === "new" && winnerV24B === "old") {
    summary = "v24b succeeds where v24a failed: pattern-based scoring is better";
  } else if (winnerV24A === winnerV24B) {
    summary = `Both ${winnerV24A}: Similar behavior across implementations`;
  } else {
    summary = `Mixed results: v24a=${winnerV24A}, v24b=${winnerV24B}`;
  }
  
  console.log(`\n*** ${summary} ***`);

  return { results, summary };
}

// Run standalone
if (import.meta.url === `file://${process.argv[1]}`) {
  runComparativeTest();
}
