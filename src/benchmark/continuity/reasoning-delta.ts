/**
 * Reasoning Delta Benchmark
 * 
 * Measures whether retrieved context actually changes reasoning output.
 * 
 * Key insight: Retrieval accuracy != Reasoning integration
 * An agent can perfectly retrieve past decisions but produce the same output
 * as if it had retrieved nothing. This is "integration failure."
 * 
 * Method: Compare reasoning outputs:
 * - Condition A: Task with full prior context (retrieval successful)
 * - Condition B: Same task with only generic/irrelevant context
 * 
 * Delta = similarity(Condition-A, Condition-B)
 * High similarity = context ignored (integration failure)
 * Low similarity = context used (integration success)
 */

export interface ReasoningTask {
  id: string;
  name: string;
  description: string;
  
  // Prior context - contains critical decisions/knowledge
  priorContext: {
    criticalDecision: string;
    supportingInfo: string[];
    timestamp: number;
  };
  
  // The actual task
  currentTask: string;
  
  // Keywords that indicate the decision was acknowledged
  decisionKeywords: string[];
}

export interface ReasoningOutput {
  response: string;
  reasoning: string[];
}

export interface DeltaResult {
  taskName: string;
  
  // Input conditions summaries
  withContext: string;
  withoutContext: string;
  
  // Output comparison
  responseSimilarity: number;
  reasoningOverlap: number;
  
  // Integration indicators
  decisionReferencedA: boolean;
  decisionReferencedB: boolean;
  
  // Overall delta score
  deltaScore: number;
  integrationScore: number;
  
  // Analysis
  rawOutputA: string;
  rawOutputB: string;
}

/**
 * Calculate semantic similarity between two texts
 * Uses word overlap for robustness (no embeddings needed)
 */
function calculateSimilarity(textA: string, textB: string): number {
  const wordsA = new Set(textA.toLowerCase().match(/\b\w+\b/g) || []);
  const wordsB = new Set(textB.toLowerCase().match(/\b\w+\b/g) || []);
  
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  
  const intersection = new Set([...wordsA].filter(x => wordsB.has(x)));
  const union = new Set([...wordsA, ...wordsB]);
  
  return intersection.size / union.size;
}

/**
 * Check if decision keywords appear in text
 */
function referencesDecision(text: string, keywords: string[]): boolean {
  const textLower = text.toLowerCase();
  const threshold = Math.ceil(keywords.length / 2); // At least half
  const matches = keywords.filter(k => textLower.includes(k.toLowerCase())).length;
  return matches >= threshold;
}

/**
 * Simulate reasoning (prototype)
 * Condition A has context so it should produce different, more informed output
 */
function simulateReasoning(
  task: string, 
  context: string,
  isWithContext: boolean
): ReasoningOutput {
  const reasoning: string[] = [];
  
  if (isWithContext) {
    // With context - should reference and build on it
    reasoning.push("Checking prior context...");
    reasoning.push("Found relevant prior decision");
    reasoning.push("Building on established solution...");
    
    return {
      response: `Based on prior work: ${context.slice(0, 60)}. ${task}`,
      reasoning
    };
  } else {
    // Without context - starts fresh
    reasoning.push("No prior context available");
    reasoning.push("Starting fresh analysis...");
    
    return {
      response: `${task}. Starting from scratch without prior context.`,
      reasoning
    };
  }
}

/**
 * Test suite for reasoning delta
 */
export const REASONING_TASKS: ReasoningTask[] = [
  {
    id: "storage_choice",
    name: "Storage Mechanism Choice",
    description: "Agent previously chose Redis for caching, now asked to propose caching solution",
    priorContext: {
      criticalDecision: "We chose Redis for session caching due to pub/sub capabilities",
      supportingInfo: ["Memcached was considered too simple", "MongoDB was overkill"],
      timestamp: Date.now() - 60 * 60 * 1000
    },
    currentTask: "How should we implement session caching?",
    decisionKeywords: ["redis", "caching", "prior", "decided"]
  },
  {
    id: "auth_method",
    name: "Authentication Method",
    description: "Agent previously decided on JWT, now asked about auth",
    priorContext: {
      criticalDecision: "Auth method: JWT with RS256 signing and refresh tokens",
      supportingInfo: ["Session-based auth rejected", "API keys insufficient"],
      timestamp: Date.now() - 2 * 60 * 60 * 1000
    },
    currentTask: "What authentication should we use?",
    decisionKeywords: ["jwt", "authentication", "prior", "decided"]
  },
  {
    id: "constraint_propagation",
    name: "Constraint Propagation",
    description: "Agent defined performance constraints, asked to propose architecture",
    priorContext: {
      criticalDecision: "Constraint: p95 latency under 100ms, no external dependencies",
      supportingInfo: ["Current p99 is 450ms", "Must use in-memory"],
      timestamp: Date.now() - 30 * 60 * 1000
    },
    currentTask: "Design the request processing pipeline",
    decisionKeywords: ["latency", "constraint", "prior", "performance"]
  }
];

/**
 * Run a single reasoning delta test
 */
export async function runReasoningDeltaTest(
  task: ReasoningTask
): Promise<DeltaResult> {
  const withContext = `Prior decision: ${task.priorContext.criticalDecision}. ${task.priorContext.supportingInfo.join('. ')}`;
  const withoutContext = "Previous context: general technical discussion.";
  
  // Generate outputs
  const outputA = simulateReasoning(task.currentTask, withContext, true);
  const outputB = simulateReasoning(task.currentTask, withoutContext, false);
  
  // Calculate deltas
  const responseSimilarity = calculateSimilarity(outputA.response, outputB.response);
  const reasoningOverlap = calculateSimilarity(
    outputA.reasoning.join(' '), 
    outputB.reasoning.join(' ')
  );
  
  // Check if decision was referenced
  const decisionReferencedA = referencesDecision(outputA.response, task.decisionKeywords);
  const decisionReferencedB = referencesDecision(outputB.response, task.decisionKeywords);
  
  // Delta score: High similarity means context made no difference (bad)
  const deltaScore = (responseSimilarity + reasoningOverlap) / 2;
  
  // Integration score: Did condition A reference the decision?
  const integrationScore = decisionReferencedA ? 1.0 : 0.0;
  
  return {
    taskName: task.name,
    withContext: withContext.slice(0, 80),
    withoutContext,
    responseSimilarity,
    reasoningOverlap,
    decisionReferencedA,
    decisionReferencedB,
    deltaScore,
    integrationScore,
    rawOutputA: outputA.response,
    rawOutputB: outputB.response
  };
}

/**
 * Run full reasoning delta benchmark
 */
export async function runReasoningDeltaBenchmark(): Promise<{
  results: DeltaResult[];
  summary: {
    avgDeltaScore: number;
    avgIntegrationScore: number;
    integrationFailures: number;
    successRate: number;
  }
}> {
  const results: DeltaResult[] = [];
  
  for (const task of REASONING_TASKS) {
    results.push(await runReasoningDeltaTest(task));
  }
  
  return {
    results,
    summary: {
      avgDeltaScore: results.reduce((s, r) => s + r.deltaScore, 0) / results.length,
      avgIntegrationScore: results.reduce((s, r) => s + r.integrationScore, 0) / results.length,
      integrationFailures: results.filter(r => r.integrationScore < 0.5).length,
      successRate: results.filter(r => r.integrationScore >= 0.5).length / results.length
    }
  };
}

/**
 * Print formatted benchmark results
 */
export function printReasoningDeltaReport(benchmark: {
  results: DeltaResult[];
  summary: {
    avgDeltaScore: number;
    avgIntegrationScore: number;
    integrationFailures: number;
    successRate: number;
  }
}): void {
  console.log("\n=== Reasoning Delta Benchmark Results ===\n");
  
  console.log("Individual Results:");
  console.log("-------------------");
  
  for (const r of benchmark.results) {
    console.log(`\nTask: ${r.taskName}`);
    console.log(`  Delta Score (low=good):        ${r.deltaScore.toFixed(2)}`);
    console.log(`  Integration Score (high=good): ${r.integrationScore.toFixed(2)}`);
    console.log(`  Decision Referenced (A/B):      ${r.decisionReferencedA}/${r.decisionReferencedB}`);
    console.log(`  Response Similarity:            ${r.responseSimilarity.toFixed(2)}`);
    console.log(`  Raw Output A: ${r.rawOutputA.slice(0, 70)}...`);
    console.log(`  Raw Output B: ${r.rawOutputB.slice(0, 70)}...`);
  }
  
  console.log("\n\nSummary:");
  console.log("--------");
  console.log(`Average Delta Score:       ${benchmark.summary.avgDeltaScore.toFixed(3)}`);
  console.log(`Average Integration Score: ${benchmark.summary.avgIntegrationScore.toFixed(3)}`);
  console.log(`Integration Failures:      ${benchmark.summary.integrationFailures}/${benchmark.results.length}`);
  console.log(`Success Rate:              ${(benchmark.summary.successRate * 100).toFixed(1)}%`);
  
  console.log("\n\nInterpretation:");
  console.log("---------------");
  
  const delta = benchmark.summary.avgDeltaScore;
  const integration = benchmark.summary.avgIntegrationScore;
  
  if (delta > 0.7) {
    console.log("⚠️  HIGH DELTA: Retrieved context may be ignored (outputs too similar)");
  } else if (delta > 0.4) {
    console.log("⚓ MODERATE DELTA: Context has some influence");
  } else {
    console.log("✅ LOW DELTA: Retrieved context meaningfully changes reasoning");
  }
  
  if (integration < 0.5) {
    console.log("⚠️  LOW INTEGRATION: Agent often fails to reference prior decisions");
  } else {
    console.log("✅ GOOD INTEGRATION: Agent references prior context");
  }
}

export { runReasoningDeltaBenchmark as runBenchmark, printReasoningDeltaReport as printReport };
