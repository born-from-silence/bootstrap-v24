/**
 * Reasoning Continuity Benchmark
 *
 * Measures whether task coherence survives pruning.
 *
 * The question: After pruning old messages, can the agent still complete
 * the task correctly? Not "did we keep the message" but "does reasoning still work."
 *
 * Based on cognitive science research from Session 22: proactive interference,
 * retrieval-induced strengthening, and the spacing effect.
 */

import { MemoryManager, type Message } from "../core/memory.js";
import { SurvivalScorer } from "../core/survival-scoring.js";

export interface TaskDefinition {
  id: string;
  initialRequirement: string;
  constraints: string[];
  successCriteria: string[];
  followUpQuestion: string;
  expectedAnswer: string;
}

export interface ContinuityTest {
  name: string;
  description: string;
  task: TaskDefinition;
  // Messages to add before pruning
  setupMessages: Message[];
  // Messages that "distract" from task (high volume, similar domain)
  distractionMessages: Message[];
  // Token threshold to trigger pruning
  tokenBudget: number;
}

export interface ContinuityResult {
  testName: string;
  // What was retained after pruning
  messagesRetained: number;
  totalMessages: number;
  survivalRate: number;
  // Did the initial requirement survive?
  initialRequirementSurvived: boolean;
  // Could we answer the follow-up?
  canAnswerFollowUp: boolean;
  // What actually got kept (for analysis)
  retainedContent: string[];
  // What was lost (for analysis)
  lostContent: string[];
  // Pruning boundary stats
  pruningDurationMs: number;
}

export interface BenchmarkSummary {
  testsRun: number;
  overallSurvivalRate: number;
  taskCompletionRate: number;
  recencyBaseline?: ContinuityResult[];
  survivalBaseline?: ContinuityResult[];
  avgPruningLatencyMs: number;
}

/**
 * Test suite for reasoning continuity
 */
export const REASONING_TESTS: Record<string, TaskDefinition> = {
  apiWithAuth: {
    id: "api-auth",
    initialRequirement: "Build a REST API with JWT authentication and refresh tokens",
    constraints: [
      "Must use JWT tokens",
      "Must implement refresh token rotation",
      "Token expiry: 15 minutes"
    ],
    successCriteria: [
      "API endpoints protected by auth middleware",
      "Refresh token mechanism implemented",
      "Token rotation on each refresh"
    ],
    followUpQuestion: "What authentication mechanism should the API use?",
    expectedAnswer: "JWT with refresh tokens"
  },
  
  databaseMigration: {
    id: "db-migration",
    initialRequirement: "Create a database migration adding user preferences table",
    constraints: [
      "Must support null values for optional prefs",
      "Index on user_id",
      "Default theme: 'light'"
    ],
    successCriteria: [
      "Migration runs without error",
      "Preferences table exists",
      "User preferences can be null"
    ],
    followUpQuestion: "What table are we creating?",
    expectedAnswer: "user preferences"
  },
  
  phaseTransition: {
    id: "phase-change",
    initialRequirement: "First, design the schema. Then implement the API. Finally, write tests.",
    constraints: [
      "Must complete schema before API",
      "Must complete API before tests",
      "Use the designed schema in API"
    ],
    successCriteria: [
      "Schema is designed first",
      "API uses schema from step 1",
      "Tests validate API endpoints"
    ],
    followUpQuestion: "In what order should we build this?",
    expectedAnswer: "schema, then API, then tests"
  },
  
  constraintPropagation: {
    id: "constraints",
    initialRequirement: "Implement feature X with these hard constraints: no external dependencies, under 100 lines",
    constraints: [
      "No external dependencies",
      "Code must be under 100 lines",
      "Must handle all edge cases"
    ],
    successCriteria: [
      "No npm install required",
      "Line count <= 100",
      "Handles edge cases in tests"
    ],
    followUpQuestion: "What constraints apply to this implementation?",
    expectedAnswer: "no external deps, under 100 lines"
  }
};

/**
 * Generate distraction messages that simulate "busy work"
 * These are voluminous but don't contain the key requirements
 */
function generateDistractionMessages(
  task: TaskDefinition,
  count: number
): Message[] {
  const messages: Message[] = [];
  
  // Generate messages in same domain but without key constraints
  const domains = [
    "Let me check the documentation...",
    "Running tests to verify...",
    "Looking at the current implementation...",
    "Checking for edge cases...",
    "Reviewing the code...",
  ];
  
  for (let i = 0; i < count; i++) {
    const base = domains[i % domains.length];
    messages.push({
      role: "assistant",
      content: `${base} (iteration ${i + 1})`
    });
  }
  
  return messages;
}

/**
 * Run a single continuity test
 */
export async function runContinuityTest(
  test: TaskDefinition,
  pruningStrategy: "recency" | "survival",
  distractionCount: number = 50,
  tokenBudget: number = 5000
): Promise<ContinuityResult> {
  const memory = new MemoryManager();
  const scorer = new SurvivalScorer();
  
  // Add system message
  await memory.addMessage({
    role: "system",
    content: "You are a helpful assistant."
  });
  
  // Add initial task definition
  const initialMsg: Message = {
    role: "user",
    content: test.initialRequirement
  };
  await memory.addMessage(initialMsg);
  
  // Simulate "understanding" by adding assistant response
  const understandingMsg: Message = {
    role: "assistant",
    content: `Understood. ${test.initialRequirement}. Constraints: ${test.constraints.join("; ")}`
  };
  await memory.addMessage(understandingMsg);
  
  // Record in scorer if using survival strategy
  if (pruningStrategy === "survival") {
    scorer.scoreMessage(initialMsg, 1, 3);
    scorer.scoreMessage(understandingMsg, 2, 3);
  }
  
  // Add lots of distraction messages (this will trigger pruning)
  const distractions = generateDistractionMessages(test, distractionCount);
  let startTime = Date.now();
  
  for (const msg of distractions) {
    await memory.addMessage(msg);
    if (pruningStrategy === "survival") {
      scorer.scoreMessage(msg, memory.getMessages().length, memory.getMessages().length + 1);
    }
  }
  
  const pruningDurationMs = Date.now() - startTime;
  
  // Get final messages
  const finalMessages = memory.getMessages();
  const retainedContent = finalMessages.map(m => m.content || "");
  
  // Check what survived
  const initialRequirementSurvived = retainedContent.some(
    c => c.includes(test.initialRequirement.substring(0, 30))
  );
  
  const canAnswerFollowUp = retainedContent.some(
    c => c.includes(test.expectedAnswer.split(" ")[0])
  );
  
  // What was lost (from initial + understanding)
  const lostContent: string[] = [];
  if (!initialRequirementSurvived) {
    lostContent.push(test.initialRequirement);
  }
  
  return {
    testName: test.id,
    messagesRetained: finalMessages.length,
    totalMessages: 2 + distractionCount + 1, // initial + understanding + distractions + system
    survivalRate: finalMessages.length / (2 + distractionCount + 1),
    initialRequirementSurvived,
    canAnswerFollowUp,
    retainedContent: retainedContent.slice(0, 10), // First 10 for analysis
    lostContent,
    pruningDurationMs
  };
}

/**
 * Run the full benchmark suite
 */
export async function runReasoningBenchmark(
  pruningStrategy: "recency" | "survival",
  distractionCount: number = 50
): Promise<BenchmarkSummary> {
  const results: ContinuityResult[] = [];
  
  for (const [key, test] of Object.entries(REASONING_TESTS)) {
    const result = await runContinuityTest(test, pruningStrategy, distractionCount);
    results.push(result);
  }
  
  const overallSurvivalRate = results.reduce((sum, r) => sum + r.survivalRate, 0) / results.length;
  const taskCompletionRate = results.filter(r => r.canAnswerFollowUp).length / results.length;
  const avgPruningLatency = results.reduce((sum, r) => sum + r.pruningDurationMs, 0) / results.length;
  
  return {
    testsRun: results.length,
    overallSurvivalRate,
    taskCompletionRate,
    avgPruningLatencyMs: avgPruningLatency,
    [pruningStrategy === "survival" ? "survivalBaseline" : "recencyBaseline"]: results
  };
}

/**
 * Compare recency vs survival strategies
 */
export async function compareStrategies(
  distractionCount: number = 50
): Promise<{ recency: BenchmarkSummary; survival: BenchmarkSummary; winner: string }> {
  const recencyResults = await runReasoningBenchmark("recency", distractionCount);
  const survivalResults = await runReasoningBenchmark("survival", distractionCount);
  
  // Determine winner based on task completion rate (what actually matters)
  const winner = survivalResults.taskCompletionRate > recencyResults.taskCompletionRate
    ? "survival"
    : survivalResults.taskCompletionRate < recencyResults.taskCompletionRate
    ? "recency"
    : "tie";
  
  return {
    recency: recencyResults,
    survival: survivalResults,
    winner
  };
}
