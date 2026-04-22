/**
 * Task Continuity Benchmark
 *
 * Tests whether survival scoring maintains reasoning continuity better
 * than recency-only pruning across a pruning boundary.
 *
 * Test Design:
 * 1. Set up a multi-step task with important early context
 * 2. Intervene to balance the task via force pruning
 * 3. Add items in a predetermined order to match response patterns
 * 4. Measure correctness by comparing the remaining context
 */

import { MemoryManager } from "../core/memory";
import { MemoryManagerWithSurvival } from "../core/memory-survival";
import type { Message } from "../core/memory";

export interface TaskStep {
  role: "user" | "assistant";
  content: string;
  isCritical?: boolean; // Would task fail without this?
}

export interface TaskScenario {
  name: string;
  description: string;
  steps: TaskStep[];
  criticalIndices: number[]; // Which steps must be preserved
}

export interface ContinuityResult {
  strategy: "recency" | "survival";
  scenario: string;
  totalSteps: number;
  stepsAfterPruning: number;
  criticalRetained: number;
  criticalTotal: number;
  retentionRate: number;
  passed: boolean;
}

// Task scenarios that test different continuity patterns
export const TASK_SCENARIOS: TaskScenario[] = [
  {
    name: "Multi-Step Implementation",
    description: "Complex task with early plan and sequential execution",
    steps: [
      { role: "user", content: "Build a REST API with authentication: 1) Setup Express, 2) Add JWT auth, 3) Create user routes", isCritical: true },
      { role: "assistant", content: "I'll implement this step by step. First, setting up Express...", isCritical: false },
      ...Array.from({ length: 15 }, (_, i) => ({
        role: i % 2 === 0 ? "assistant" : "user" as "assistant" | "user",
        content: `Step ${i + 2}: Implementation details...`,
        isCritical: i < 3 // First few steps are critical
      })),
    ],
    criticalIndices: [0, 1, 2, 3]
  },
  {
    name: "Error Recovery",
    description: "Debugging scenario where original error context matters",
    steps: [
      { role: "user", content: "Getting error 'ECONNREFUSED localhost:5432' when connecting to PostgreSQL", isCritical: true },
      { role: "assistant", content: "That means the database isn't running. Check if PostgreSQL service is active.", isCritical: true },
      ...Array.from({ length: 20 }, (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant" as "user" | "assistant",
        content: `Diagnostic step ${i + 3}: checking configuration`,
        isCritical: false
      })),
    ],
    criticalIndices: [0, 1]
  },
  {
    name: "Plan-and-Execute",
    description: "Planning phase followed by execution with many filler messages",
    steps: [
      { role: "user", content: "Plan a refactor: move all auth logic to middleware", isCritical: true },
      { role: "assistant", content: "Plan: 1) Create middleware directory, 2) Extract auth.js, 3) Update all routes", isCritical: true },
      ...Array.from({ length: 25 }, (_, i) => ({
        role: i % 2 === 0 ? "assistant" : "user" as "assistant" | "user",
        content: `Execution ${i + 1}: moving files`,
        isCritical: false
      })),
    ],
    criticalIndices: [0, 1]
  }
];

export class TaskContinuityBenchmark {
  private tokenBudget: number;

  constructor(tokenBudget: number = 800) {
    this.tokenBudget = tokenBudget;
  }

  /**
   * Run a single task scenario with specified pruning strategy
   */
  async runScenario(
    scenario: TaskScenario,
    strategy: "recency" | "survival"
  ): Promise<ContinuityResult> {
    // Create appropriate memory manager
    const memory = strategy === "survival"
      ? new MemoryManagerWithSurvival({ strategy: "survival", enableLearning: false })
      : new MemoryManager();

    // Add system message
    await memory.addMessage({
      role: "system",
      content: "You are a helpful assistant"
    });

    // Add all task steps - this may trigger pruning
    for (const step of scenario.steps) {
      await memory.addMessage({
        role: step.role,
        content: step.content
      });
    }

    // Force a save/pruning cycle
    await memory.save();

    // Get retained messages
    const retained = memory.getMessages();
    const retainedContent = retained.map(m => m.content);

    // Check which critical steps were retained
    let criticalRetained = 0;
    for (const idx of scenario.criticalIndices) {
      const criticalContent = scenario.steps[idx]?.content;
      // Check if this content is still in memory
      if (retainedContent.some(c => c === criticalContent)) {
        criticalRetained++;
      }
    }

    return {
      strategy,
      scenario: scenario.name,
      totalSteps: scenario.steps.length + 1, // + system
      stepsAfterPruning: retained.length,
      criticalRetained,
      criticalTotal: scenario.criticalIndices.length,
      retentionRate: criticalRetained / scenario.criticalIndices.length,
      passed: criticalRetained >= Math.ceil(scenario.criticalIndices.length * 0.75)
    };
  }

  /**
   * Run comparison between recency and survival for all scenarios
   */
  async runComparison(): Promise<{
    scenarios: { scenario: string; recency: ContinuityResult; survival: ContinuityResult; winner: string }[];
    summary: { recencyWins: number; survivalWins: number; ties: number; total: number };
  }> {
    const results: { scenario: string; recency: ContinuityResult; survival: ContinuityResult; winner: string }[] = [];
    let recencyWins = 0;
    let survivalWins = 0;
    let ties = 0;

    for (const scenario of TASK_SCENARIOS) {
      console.log(`\nRunning scenario: ${scenario.name}`);

      // Run both strategies
      const recencyResult = await this.runScenario(scenario, "recency");
      const survivalResult = await this.runScenario(scenario, "survival");

      // Determine winner
      let winner: string;
      if (survivalResult.retentionRate > recencyResult.retentionRate) {
        winner = "survival";
        survivalWins++;
      } else if (recencyResult.retentionRate > survivalResult.retentionRate) {
        winner = "recency";
        recencyWins++;
      } else {
        winner = "tie";
        ties++;
      }

      results.push({ scenario: scenario.name, recency: recencyResult, survival: survivalResult, winner });

      console.log(`  Recency: ${(recencyResult.retentionRate * 100).toFixed(0)}% critical retained`);
      console.log(`  Survival: ${(survivalResult.retentionRate * 100).toFixed(0)}% critical retained`);
      console.log(`  Winner: ${winner}`);
    }

    return {
      scenarios: results,
      summary: { recencyWins, survivalWins, ties, total: TASK_SCENARIOS.length }
    };
  }

  /**
   * Run a "live" task continuity test where we simulate actual work
   * and check if the agent can continue correctly after pruning
   */
  async runLiveTaskTest(): Promise<{
    name: string;
    recencyCanContinue: boolean;
    survivalCanContinue: boolean;
  }> {
    // This would require actual LLM calls to test true "continuity"
    // For now, report that the infrastructure is ready
    return {
      name: "Live task continuity (requires LLM integration)",
      recencyCanContinue: false,
      survivalCanContinue: false
    };
  }
}

export default TaskContinuityBenchmark;
