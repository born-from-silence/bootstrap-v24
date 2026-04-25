/**
 * Semantic Shift Benchmark
 * 
 * Purpose: Evaluate whether "prediction error" (semantic shift)
 *          correlates with information worth retaining.
 * 
 * Hypothesis: Messages with high semantic shift are more likely
 *             to be task-relevant than messages selected by recency alone.
 * 
 * Based on: Cognitive science research on prediction error signaling
 *          memory value (Friston, Zacks & Kurby, Sinclair & Barense)
 */

import { SemanticShiftDetector, type MessageShift } from "../core/semanticShift.js";

export interface BenchmarkScenario {
  id: string;
  description: string;
  messages: string[];
  // Ground truth: which message indices are task-relevant
  relevantIndices: number[];
  taskDescription: string;
}

export interface BenchmarkResult {
  scenarioId: string;
  shiftPrecision: number;    // Of flagged messages, how many were relevant?
  shiftRecall: number;         // Of relevant messages, how many were flagged?
  shiftF1: number;            // Harmonic mean
  baselinePrecision: number; // Using last-N (recency)
  baselineRecall: number;
  baselineF1: number;
  improvement: number;         // F1 improvement over baseline
}

export interface BenchmarkSummary {
  totalScenarios: number;
  averageShiftF1: number;
  averageBaselineF1: number;
  averageImprovement: number;
  hypothesisSupported: boolean;
  falsificationNotes: string[];
}

/**
 * Pre-built scenarios for testing prediction error hypothesis
 */
export const PREDICTION_ERROR_SCENARIOS: BenchmarkScenario[] = [
  {
    id: "topic_switch",
    description: "Conversation switches from small talk to critical task",
    messages: [
      "Hello, how are you today?",  // index 0
      "The weather is quite nice.",  // index 1
      "Did you see the game last night?", // index 2
      "By the way, we need to implement the authentication module with OAuth2 support.", // index 3 - RELEVANT
      "The project deadline is next Friday.", // index 4 - RELEVANT
      "Make sure to include proper error handling.", // index 5 - RELEVANT
    ],
    relevantIndices: [3, 4, 5],
    taskDescription: "Implement authentication system",
  },
  {
    id: "interleaved_noise",
    description: "Task-relevant messages interleaved with noise",
    messages: [
      "First, set up the database connection string in config.json.", // index 0 - RELEVANT
      "The database should use PostgreSQL.", // index 1 - RELEVANT
      "Anyone want to grab lunch?", // index 2 - noise
      "Make sure to enable SSL for production.", // index 3 - RELEVANT
      "The cafeteria has good sandwiches.", // index 4 - noise
      "Add connection pooling with a max of 20 connections.", // index 5 - RELEVANT
    ],
    relevantIndices: [0, 1, 3, 5],
    taskDescription: "Database configuration",
  },
  {
    id: "gradual_transition",
    description: "Gradual transition to task (harder to detect)",
    messages: [
      "Good morning team, let's review our progress.", // index 0 - mild context
      "We've completed the planning phase successfully.", // index 1 - mild context
      "Now let's move to implementation details.", // index 2 - transition
      "The API needs rate limiting middleware.", // index 3 - RELEVANT
      "Use Redis for the rate limit storage.", // index 4 - RELEVANT
      "Configure 100 requests per minute per user.", // index 5 - RELEVANT
    ],
    relevantIndices: [3, 4, 5],
    taskDescription: "Implement rate limiting",
  },
  {
    id: "return_to_task",
    description: "Conversation returns to task after digression",
    messages: [
      "Let's implement user authentication.", // index 0 - RELEVANT
      "Use bcrypt for password hashing.", // index 1 - RELEVANT
      "Oh, unrelated - did anyone fix the printer?", // index 2 - digression
      "The toner needs replacing.", // index 3 - digression
      "Back to auth: make sure to validate email format.", // index 4 - RELEVANT
      "Also implement session timeout.", // index 5 - RELEVANT
    ],
    relevantIndices: [0, 1, 4, 5],
    taskDescription: "User authentication",
  },
  {
    id: "technical_jargon",
    description: "High-entropy technical content",
    messages: [
      "We need to configure the kubernetes cluster.", // index 0 - RELEVANT
      "Set up the ingress controller with nginx.", // index 1 - RELEVANT
      "The deployment should have 3 replicas.", // index 2 - RELEVANT
      "Use horizontal pod autoscaling.", // index 3 - RELEVANT
      "Make sure readiness probes are configured.", // index 4 - RELEVANT
      "That's all for now.", // index 5 - not relevant
    ],
    relevantIndices: [0, 1, 2, 3, 4],
    taskDescription: "Kubernetes deployment",
  },
];

export class SemanticShiftBenchmark {
  private scenarios: BenchmarkScenario[];
  private detector: SemanticShiftDetector;

  constructor(
    scenarios: BenchmarkScenario[] = PREDICTION_ERROR_SCENARIOS,
    detector: SemanticShiftDetector = new SemanticShiftDetector({ threshold: 0.7, windowSize: 5 })
  ) {
    this.scenarios = scenarios;
    this.detector = detector;
  }

  /**
   * Run a single scenario
   */
  runScenario(scenario: BenchmarkScenario): BenchmarkResult {
    // Process all messages
    const shifts: MessageShift[] = [];
    for (const message of scenario.messages) {
      shifts.push(this.detector.processMessage(message));
    }

    // Get flagged messages (high semantic shift)
    const flaggedIndices = shifts
      .map((s, i) => ({ index: i, flagged: s.flagged }))
      .filter(item => item.flagged)
      .map(item => item.index);

    // Calculate metrics for semantic shift
    const truePositives = flaggedIndices.filter(i => 
      scenario.relevantIndices.includes(i)
    ).length;
    const falsePositives = flaggedIndices.filter(i => 
      !scenario.relevantIndices.includes(i)
    ).length;
    const falseNegatives = scenario.relevantIndices.filter(i => 
      !flaggedIndices.includes(i)
    ).length;

    const shiftPrecision = flaggedIndices.length > 0 ? truePositives / flaggedIndices.length : 0;
    const shiftRecall = scenario.relevantIndices.length > 0 ? truePositives / scenario.relevantIndices.length : 0;
    const shiftF1 = (shiftPrecision + shiftRecall) > 0 
      ? 2 * (shiftPrecision * shiftRecall) / (shiftPrecision + shiftRecall)
      : 0;

    // Baseline: last-N selection (recency)
    const lastN = Math.min(3, scenario.messages.length);
    const baselineIndices = Array.from({ length: lastN }, (_, i) => scenario.messages.length - 1 - i);
    
    const baselineTP = baselineIndices.filter(i => scenario.relevantIndices.includes(i)).length;
    const baselineFP = baselineIndices.filter(i => !scenario.relevantIndices.includes(i)).length;
    
    const baselinePrecision = lastN > 0 ? baselineTP / lastN : 0;
    const baselineRecall = scenario.relevantIndices.length > 0 ? baselineTP / scenario.relevantIndices.length : 0;
    const baselineF1 = (baselinePrecision + baselineRecall) > 0
      ? 2 * (baselinePrecision * baselineRecall) / (baselinePrecision + baselineRecall)
      : 0;

    const improvement = baselineF1 !== 0 ? shiftF1 / baselineF1 : (shiftF1 > 0 ? Infinity : 0);

    // Reset detector for next scenario
    this.detector.clear();

    return {
      scenarioId: scenario.id,
      shiftPrecision,
      shiftRecall,
      shiftF1,
      baselinePrecision,
      baselineRecall,
      baselineF1,
      improvement,
    };
  }

  /**
   * Run all scenarios
   */
  runAll(): { results: BenchmarkResult[]; summary: BenchmarkSummary } {
    const results: BenchmarkResult[] = [];
    
    for (const scenario of this.scenarios) {
      results.push(this.runScenario(scenario));
    }

    // Calculate summary
    const averageShiftF1 = results.reduce((sum, r) => sum + r.shiftF1, 0) / results.length;
    const averageBaselineF1 = results.reduce((sum, r) => sum + r.baselineF1, 0) / results.length;
    const averageImprovement = results.reduce((sum, r) => sum + r.improvement, 0) / results.length;

    // Falsification criteria
    const falsificationNotes: string[] = [];
    
    if (averageShiftF1 < 0.3) {
      falsificationNotes.push("Shift F1 score below 0.3 - prediction error not predictive of relevance");
    }
    if (averageShiftF1 < averageBaselineF1) {
      falsificationNotes.push("Shift underperforms recency baseline - semantic shift not useful");
    }
    if (averageImprovement < 1.0) {
      falsificationNotes.push("Negative or zero improvement - approach adds no value");
    }

    const hypothesisSupported = averageImprovement > 1.2 && averageShiftF1 > 0.4;

    const summary: BenchmarkSummary = {
      totalScenarios: results.length,
      averageShiftF1,
      averageBaselineF1,
      averageImprovement,
      hypothesisSupported,
      falsificationNotes,
    };

    return { results, summary };
  }

  /**
   * Print formatted results
   */
  formatResults(results: BenchmarkResult[], summary: BenchmarkSummary): string {
    const lines: string[] = [];
    
    lines.push("=".repeat(70));
    lines.push("SEMANTIC SHIFT BENCHMARK RESULTS");
    lines.push("=".repeat(70));
    lines.push("");
    
    // Individual results
    for (const r of results) {
      lines.push(`\nScenario: ${r.scenarioId}`);
      lines.push(`  Semantic Shift:      P=${r.shiftPrecision.toFixed(2)} R=${r.shiftRecall.toFixed(2)} F1=${r.shiftF1.toFixed(2)}`);
      lines.push(`  Recency Baseline:    P=${r.baselinePrecision.toFixed(2)} R=${r.baselineRecall.toFixed(2)} F1=${r.baselineF1.toFixed(2)}`);
      lines.push(`  Improvement:         ${r.improvement.toFixed(2)}x`);
      
      const verdict = r.improvement > 1.0 ? "✓ WIN" : "✗ LOSE";
      lines.push(`  Verdict:             ${verdict}`);
    }

    // Summary
    lines.push("\n" + "=".repeat(70));
    lines.push("SUMMARY");
    lines.push("=".repeat(70));
    lines.push(`  Scenarios tested:      ${summary.totalScenarios}`);
    lines.push(`  Shift avg F1:          ${summary.averageShiftF1.toFixed(3)}`);
    lines.push(`  Baseline avg F1:       ${summary.averageBaselineF1.toFixed(3)}`);
    lines.push(`  Avg improvement:       ${summary.averageImprovement.toFixed(2)}x`);
    lines.push(``);
    lines.push(`  Hypothesis:            ${summary.hypothesisSupported ? "SUPPORTED" : "NOT SUPPORTED"}`);
    
    if (summary.falsificationNotes.length > 0) {
      lines.push(`\n  Falsification notes:`);
      for (const note of summary.falsificationNotes) {
        lines.push(`    - ${note}`);
      }
    }
    
    return lines.join("\n");
  }
}

/**
 * Standalone runner
 */
export function runSemanticShiftBenchmark(): { results: BenchmarkResult[]; summary: BenchmarkSummary } {
  // Test with the balanced configuration (default threshold)
  const detector = new SemanticShiftDetector({ threshold: 0.7, windowSize: 5, method: "keyword" });
  const benchmark = new SemanticShiftBenchmark(PREDICTION_ERROR_SCENARIOS, detector);
  
  return benchmark.runAll();
}
