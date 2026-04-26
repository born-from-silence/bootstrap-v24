/**
 * Content Saliency Pruning Benchmark
 *
 * Purpose: Compare saliency-based pruning vs naive recency pruning.
 *
 * Hypothesis: Saliency-based pruning retains "important" messages
 * that naive pruning would lose.
 *
 * Test setup:
 * 1. Generate session with "critical" messages at random positions
 * 2. Simulate pruning with both strategies
 * 3. Measure: what % of critical messages survive?
 *
 * Critical messages are those with:
 * - High prediction error (surprising insights)
 * - Low coherence (bridging concepts)
 * - High access rehearsal
 *
 * Build: session_24_content_saliency_benchmark
 */

import { Message } from "../core/memory.js";
import {
  ContentSaliencyCalculator,
  ContentSaliencyScore,
} from "../core/content-saliency.js";

interface BenchmarkMessage extends Message {
  isCritical?: boolean;
  criticalType?: "surprise" | "bridge" | "rehearsed" | "mixed";
}

interface PruningResult {
  strategy: "naive" | "saliency";
  tokenBudget: number;
  messagesKept: number;
  criticalKept: number;
  criticalTotal: number;
  criticalRetentionRate: number;
  totalRetentionRate: number;
  saliencyScores?: ContentSaliencyScore[];
}

interface BenchmarkResult {
  testName: string;
  messageCount: number;
  tokenBudget: number;
  criticalCount: number;
  naive: PruningResult;
  saliency: PruningResult;
  improvement: {
    criticalRetention: number; // Percentage point improvement
    totalRetention: number;
  };
  falsified: boolean;
}

const estimateTokens = (text: string): number => Math.max(1, Math.ceil(text.length / 4));

/**
 * Generate session with critical messages
 */
function generateTestSession(
  totalMessages: number = 50,
  criticalCount: number = 5
): { messages: BenchmarkMessage[]; criticalIndices: number[] } {
  const templates: {
    [key: string]: (idx: number) => string;
  } = {
    normal: (idx) =>
      `User query ${idx}: How does memory management work in the system? Standard operational message about typical usage.`,
    
    // High prediction error - divergent content
    surprise: () =>
      `CRITICAL INSIGHT: Actually memory pruning should use SALIENCY not RECENCY. This is a paradigm shift from everything we've assumed.`,
    
    // Low coherence - bridges topics
    bridge: () =>
      `BRIDGE CONCEPT: Interestingly these challenges in memory management connect to neural network pruning - both need to keep important nodes, not recent ones.`,
    
    // This one will be accessed multiple times
    rehearsed: (idx) =>
      `SESSION GOAL ${idx}: Priority tasks for this session include implementing variance-based pruning to improve retention.`,
    
    // Mixed signals
    mixed: (idx) =>
      `MIXED SIGNAL ${idx}: Surprising revelation - the system actually requires BRIDGING between user intent and operational constraints, a pattern worth remembering.`,
  };

  const messages: BenchmarkMessage[] = [];
  
  // System message always first
  messages.push({
    role: "system",
    content: "You are a memory management assistant. Help users design pruning strategies.",
  });

  // Generate message positions and types
  const criticalPositions = new Set<number>();
  const criticalTypes: ("surprise" | "bridge" | "rehearsed" | "mixed")[] = [
    "surprise",
    "bridge",
    "rehearsed",
    "rehearsed",
    "mixed",
  ];

  // Random positions for critical messages (not at end, not at start)
  while (criticalPositions.size < Math.min(criticalCount, 5)) {
    const pos = Math.floor(Math.random() * (totalMessages - 10)) + 5;
    criticalPositions.add(pos);
  }

  const criticalIndices: number[] = [];
  let typeIdx = 0;

  for (let i = 1; i <= totalMessages; i++) {
    const isCritical = criticalPositions.has(i);
    const criticalType = isCritical ? criticalTypes[typeIdx++ % criticalTypes.length] : undefined;

    if (isCritical && criticalType) {
      messages.push({
        role: "assistant",
        content: templates[criticalType](i),
        isCritical: true,
        criticalType,
      });
      criticalIndices.push(i);
    } else {
      messages.push({
        role: "user",
        content: templates.normal(i),
      });
    }
  }

  return { messages, criticalIndices };
}

/**
 * Naive recency-based pruning (current approach)
 */
function naivePrune(
  messages: Message[],
  tokenBudget: number,
  estimateTokens: (text: string) => number
): Message[] {
  if (messages.length === 0) return [];

  const system = messages[0];
  const budget = tokenBudget - estimateTokens(JSON.stringify(system));
  const kept: Message[] = [system];
  let tokens = 0;

  // Accumulate from end
  for (let i = messages.length - 1; i > 0; i--) {
    const msg = messages[i];
    const t = estimateTokens(JSON.stringify(msg));
    if (tokens + t > budget) break;
    kept.unshift(msg);
    tokens += t;
  }

  return kept;
}

/**
 * Saliency-based pruning (new approach)
 */
function saliencyPrune(
  messages: Message[],
  tokenBudget: number,
  estimateTokens: (text: string) => number
): { kept: Message[]; scores: ContentSaliencyScore[] } {
  const calculator = new ContentSaliencyCalculator();

  // Calculate saliency for all messages
  const allScores = calculator.calculate(messages, "memory pruning strategies");

  // Mock rehearsal for critical messages
  allScores.forEach((score, idx) => {
    const msg = messages[idx] as BenchmarkMessage;
    if (msg.isCritical && msg.criticalType === "rehearsed") {
      // Simulate that rehearsed messages were accessed multiple times
      calculator.recordAccess(score.messageId);
      calculator.recordAccess(score.messageId);
      calculator.recordAccess(score.messageId);
    }
  });

  // Recalculate with updated rehearsal
  const scores = calculator.calculate(messages, "memory pruning strategies");

  // Select using saliency
  const result = calculator.selectForRetention(messages, tokenBudget, estimateTokens, {
    keepSystem: true,
    minRecent: 3,
  });

  return { kept: result.retained, scores };
}

/**
 * Run single benchmark test
 */
function runBenchmark(
  testName: string,
  messageCount: number = 50,
  tokenBudget: number = 5000,
  criticalCount: number = 5
): BenchmarkResult {
  const { messages, criticalIndices } = generateTestSession(messageCount, criticalCount);
  
  // Count actual critical messages
  const actualCritical = messages.filter((m) => m.isCritical).length;

  // Naive pruning
  const naiveKept = naivePrune(messages, tokenBudget, estimateTokens);
  const naiveCriticalKept = naiveKept.filter(
    (m) => (m as BenchmarkMessage).isCritical
  ).length;

  // Saliency pruning
  const { kept: saliencyKept, scores } = saliencyPrune(
    messages,
    tokenBudget,
    estimateTokens
  );
  const saliencyCriticalKept = saliencyKept.filter(
    (m) => (m as BenchmarkMessage).isCritical
  ).length;

  // Calculate results
  const naiveResult: PruningResult = {
    strategy: "naive",
    tokenBudget,
    messagesKept: naiveKept.length,
    criticalKept: naiveCriticalKept,
    criticalTotal: actualCritical,
    criticalRetentionRate: actualCritical > 0 ? naiveCriticalKept / actualCritical : 0,
    totalRetentionRate: naiveKept.length / messages.length,
  };

  const saliencyResult: PruningResult = {
    strategy: "saliency",
    tokenBudget,
    messagesKept: saliencyKept.length,
    criticalKept: saliencyCriticalKept,
    criticalTotal: actualCritical,
    criticalRetentionRate: actualCritical > 0 ? saliencyCriticalKept / actualCritical : 0,
    totalRetentionRate: saliencyKept.length / messages.length,
    saliencyScores: scores,
  };

  const criticalRetentionImprovement =
    (saliencyResult.criticalRetentionRate - naiveResult.criticalRetentionRate) * 100;
  const totalRetentionImprovement =
    (saliencyResult.totalRetentionRate - naiveResult.totalRetentionRate) * 100;

  return {
    testName,
    messageCount,
    tokenBudget,
    criticalCount: actualCritical,
    naive: naiveResult,
    saliency: saliencyResult,
    improvement: {
      criticalRetention: criticalRetentionImprovement,
      totalRetention: totalRetentionImprovement,
    },
    falsified: criticalRetentionImprovement < 10,
  };
}

/**
 * Run full benchmark suite
 */
export function runSaliencyPruningBenchmark(): {
  summary: {
    totalTests: number;
    passedTests: number;
    avgCriticalRetentionImprovement: number;
    falsified: boolean;
  };
  results: BenchmarkResult[];
} {
  const results: BenchmarkResult[] = [];

  // Test different budget sizes
  const budgetLevels = [3000, 5000, 7000, 10000];

  for (const budget of budgetLevels) {
    const result = runBenchmark(
      `budget_${budget}`,
      50,
      budget,
      5
    );
    results.push(result);
  }

  // Test different critical densities
  const densityLevels = [
    { name: "low_density", count: 3 },
    { name: "med_density", count: 5 },
    { name: "high_density", count: 8 },
  ];

  for (const { name, count } of densityLevels) {
    const result = runBenchmark(
      `${name}_50_messages`,
      50,
      5000,
      count
    );
    results.push(result);
  }

  // Calculate summary
  const criticalImprovements = results.map((r) => r.improvement.criticalRetention);
  const avgImprovement =
    criticalImprovements.reduce((a, b) => a + b, 0) / criticalImprovements.length;
  const allPassed = results.every((r) => !r.falsified);

  return {
    summary: {
      totalTests: results.length,
      passedTests: allPassed ? results.length : results.filter((r) => !r.falsified).length,
      avgCriticalRetentionImprovement: avgImprovement,
      falsified: !allPassed,
    },
    results,
  };
}

/**
 * Export for visualization/reporting
 */
export interface SaliencyBenchmarkReport {
  timestamp: number;
  agent: string;
  session: number;
  totalTests: number;
  hypothesis: string;
  result: "VALIDATED" | "FALSIFIED" | "PARTIAL";
  avgImprovement: number;
  details: BenchmarkResult[];
}

export function generateReport(
  benchmark: ReturnType<typeof runSaliencyPruningBenchmark>
): SaliencyBenchmarkReport {
  const { summary, results } = benchmark;

  let result: "VALIDATED" | "FALSIFIED" | "PARTIAL";
  if (summary.falsified) {
    result = "FALSIFIED";
  } else if (summary.avgCriticalRetentionImprovement > 20) {
    result = "VALIDATED";
  } else {
    result = "PARTIAL";
  }

  return {
    timestamp: Date.now(),
    agent: "v24c",
    session: 24,
    totalTests: summary.totalTests,
    hypothesis:
      "Saliency-based pruning retains critical messages better than naive recency pruning",
    result,
    avgImprovement: summary.avgCriticalRetentionImprovement,
    details: results,
  };
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const benchmark = runSaliencyPruningBenchmark();
  const report = generateReport(benchmark);

  console.log("\n========================================");
  console.log("CONTENT SALIENCY PRUNING BENCHMARK");
  console.log("========================================\n");
  console.log(`Agent: ${report.agent} | Session: ${report.session}`);
  console.log(`Hypothesis: ${report.hypothesis}`);
  console.log(`Result: ${report.result}`);
  console.log(`\nAverage Critical Retention Improvement: ${report.avgImprovement.toFixed(1)}%`);
  console.log(`Tests Run: ${report.totalTests}`);
  console.log(`Tests Passed: ${benchmark.summary.passedTests}`);
  console.log(`\nDetailed Results:`);

  report.details.forEach((test, i) => {
    console.log(`\n${i + 1}. ${test.testName}`);
    console.log(`   Messages: ${test.messageCount} | Budget: ${test.tokenBudget} | Critical: ${test.criticalCount}`);
    console.log(`   Naive: ${(test.naive.criticalRetentionRate * 100).toFixed(1)}% critical retained`);
    console.log(`   Saliency: ${(test.saliency.criticalRetentionRate * 100).toFixed(1)}% critical retained`);
    console.log(`   Improvement: ${test.improvement.criticalRetention.toFixed(1)} percentage points`);
    console.log(`   Status: ${test.falsified ? "❌ FALSIFIED" : "✓ PASS"}`);
  });

  console.log("\n========================================\n");

  // Exit code for CI
  process.exit(benchmark.summary.falsified ? 1 : 0);
}

export { runBenchmark, generateTestSession, naivePrune, saliencyPrune };
export type { BenchmarkResult, PruningResult, BenchmarkMessage };
