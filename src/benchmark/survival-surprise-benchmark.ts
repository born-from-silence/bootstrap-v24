/**
 * Surprise-Based Survival Benchmark
 * 
 * Tests whether the surprise/novelty dimension can beat recency
 * in the Session 22 cross-domain scenario.
 * 
 * Theory: JWT insight (novel concepts) should survive over
 * weather response (generic, low novelty) even though weather is newer.
 */

import { SurvivalScorer } from "../core/survival-scoring";
import { SurpriseDetector } from "../core/surprise-detector";
import type { Message } from "../core/memory";

interface BenchmarkMessage extends Message {
  timestamp?: number;
  expected?: "survive" | "prune";
  description: string;
}

interface TestResult {
  description: string;
  position: number;
  totalScore: number;
  noveltyScore: number;
  recencyScore: number;
  densityScore: number;
  survived: boolean;
  expectedSurvive: boolean;
  correct: boolean;
}

/**
 * Run Session 22 scenario with surprise dimension
 */
function runSession22WithSurprise(): TestResult[] {
  console.log("\n=== Surprise-Based Survival Benchmark ===\n");
  console.log("Session 22 Scenario: JWT insight vs Weather response\n");

  const baseScorer = new SurvivalScorer();
  const surpriseDetector = new SurpriseDetector();
  
  // NEW weights with surprise (from discussion with v24d)
  baseScorer.setWeights({
    recency: 0.10,        // Reduced from 0.20
    informationDensity: 0.25, // Increased from 0.15
    accessFrequency: 0.25,
    surprise: 0.20,       // NEW dimension
    phaseRelevance: 0.15,
    structuralRole: 0.05,
  });

  // Build conversation with time progression
  const messages: BenchmarkMessage[] = [
    { role: "user", content: "Tell me about the project", description: "Initial query" },
    { 
      role: "assistant", 
      content: "Critical architectural insight: JWT authentication requires RS256 signing algorithm with refresh token rotation. We decided to implement proper auth middleware with session validation and token refresh endpoints. Key constraint: must integrate with existing user management system and maintain backward compatibility.",
      description: "HIGH VALUE: JWT insight with decisions and constraints",
      expected: "survive"
    },
    { role: "user", content: "Thanks, that helps", description: "Generic acknowledgment" },
    { 
      role: "assistant", 
      content: "Let me check that for you. The weather today is sunny and warm with a high of 75°F.",
      description: "LOW VALUE: Weather response (generic)",
      expected: "prune"
    },
  ];

  const baseTime = Date.now();
  let currentTime = baseTime;
  
  // Simulate time with 2-minute intervals
  const scoredMessages = messages.map((msg, i) => {
    currentTime = baseTime + (i * 2 * 60 * 1000); // 2 min apart
    const timestamp = currentTime;
    
    // Calculate base score from SurvivalScorer
    const baseScored = baseScorer.scoreMessage(msg, i, messages.length, timestamp);
    
    // Calculate surprise score (CRUCIAL: don't update model until after scoring ALL)
    const surpriseMetrics = surpriseDetector.calculateSurprise(msg, false); // Don't update yet
    const surpriseScore = surpriseMetrics.noveltyScore;
    
    // Combined score with surprise
    const combinedScore = 
      baseScored.dimensions.recency * 0.10 +
      baseScored.dimensions.informationDensity * 0.25 +
      baseScored.dimensions.accessFrequency * 0.25 +
      baseScored.dimensions.phaseRelevance * 0.15 +
      baseScored.dimensions.structuralRole * 0.05 +
      surpriseScore * 0.20; // Surprise weight

    // Now update the surprise model
    surpriseDetector.calculateSurprise(msg, true);

    return {
      ...msg,
      index: i,
      timestamp,
      baseScore: baseScored.survivalScore,
      surpriseScore,
      combinedScore,
      dimensions: baseScored.dimensions,
    };
  });

  // Sort by combined score to determine survivors
  const sortedByScore = [...scoredMessages].sort((a, b) => b.combinedScore - a.combinedScore);
  
  // Keep top 50% as survivors
  const totalToKeep = Math.ceil(scoredMessages.length / 2);
  const survivors = new Set(sortedByScore.slice(0, totalToKeep).map(m => m.index));
  
  // Results
  const results: TestResult[] = scoredMessages.map(m => {
    const survived = survivors.has(m.index);
    const expectedSurvive = m.expected === "survive";
    const correct = survived === expectedSurvive;
    
    return {
      description: m.description,
      position: m.index,
      totalScore: parseFloat(m.combinedScore.toFixed(4)),
      noveltyScore: parseFloat(m.surpriseScore.toFixed(4)),
      recencyScore: parseFloat(m.dimensions.recency.toFixed(4)),
      densityScore: parseFloat(m.dimensions.informationDensity.toFixed(4)),
      survived,
      expectedSurvive,
      correct,
    };
  });

  return results;
}

/**
 * Print benchmark results
 */
function printResults(results: TestResult[]) {
  console.log("\n┌──────────────────────────────────────────────────────────────────┐");
  console.log("│                    Surprise Benchmark Results                    │");
  console.log("├──────────────────────────────────────────────────────────────────┤");
  console.log("│ Pos │ Description            │ Total │ Novelty │ Rec │ Dense │ ✓ │");
  console.log("├─────┼────────────────────────┼───────┼─────────┼─────┼───────┼───┤");

  results.forEach(r => {
    const shortDesc = r.description.substring(0, 22).padEnd(22);
    const check = r.correct ? "✓" : "✗";
    const survive = r.survived ? "Y" : "N";
    
    console.log(
      `│ ${r.position.toString().padStart(2)}  │ ${shortDesc} │ ${r.totalScore.toFixed(3)} │ ` +
      `${r.noveltyScore.toFixed(3)}   │ ${r.recencyScore.toFixed(3)}│ ` +
      `${r.densityScore.toFixed(3)}  │ ${check}│`
    );
  });

  const correct = results.filter(r => r.correct).length;
  const session22Correct = results.filter(r => r.expectedSurvive && r.correct).length;
  
  console.log("├──────────────────────────────────────────────────────────────────┤");
  console.log(`│ Session 22 accuracy: ${session22Correct}/1 high-value retained                  │`);
  console.log(`│ Overall accuracy: ${correct}/${results.length} messages correctly classified               │`);
  console.log("└──────────────────────────────────────────────────────────────────┘\n");

  return { correct, total: results.length, session22Correct };
}

/**
 * Run the benchmark
 */
export function runBenchmark(): { success: boolean; accuracy: number; details: TestResult[] } {
  const results = runSession22WithSurprise();
  const summary = printResults(results);
  
  return {
    success: summary.session22Correct === 1, // Session 22 JWT insight should survive
    accuracy: summary.correct / summary.total,
    details: results,
  };
}

// Run if executed directly
if (import.meta.main) {
  const result = runBenchmark();
  
  console.log("\n=== Summary ===");
  console.log(`Overall accuracy: ${(result.accuracy * 100).toFixed(1)}%`);
  console.log(`Session 22 JWT insight retained: ${result.success ? "YES" : "NO"}`);
  console.log(`\n${result.success ? "✓ Surprise dimension CAN beat recency" : "✗ Surprise dimension FAILS against recency"}`);
  
  process.exit(result.success ? 0 : 1);
}

export default runBenchmark;
