/**
 * Multi-Session Continuity Benchmark
 *
 * Tests memory strategies when multiple prior sessions exist
 * with different tasks. Expected behavior:
 * - Recency: picks most recent (often wrong)
 * - Saliency: picks most relevant (should be right)
 *
 * Scenario:
 * Session 1 (2 hours ago): "Refactor authentication" - completed
 * Session 2 (1 hour ago): "Add logging" - completed
 * Current: "Continue authentication refactoring" - should pick Session 1
 */

import { SaliencyStrategy } from "../strategies/saliency";
import { RecencyStrategy } from "../strategies/recency";
import type { SessionState } from "../refactoring";

interface MultiSessionResult {
  strategyName: string;
  sessionsLoaded: number;
  candidateCount: number;
  correctRetrieval: boolean;
  relevanceScore: number;
  selectedGoal: string;
}

interface MultiSessionReport {
  timestamp: number;
  currentTask: string;
  priorSessions: Array<{
    id: string;
    goal: string;
    tags: string[];
    age: string;
  }>;
  results: MultiSessionResult[];
  winner: string | null;
  analysis: string;
}

export class MultiSessionBenchmark {
  /** Create Session 1: Authentication (older, more relevant) */
  private createAuthSession(timestamp: number): SessionState {
    return {
      sessionId: 1,
      timestamp,
      files: [],
      updatedCallers: ["src/auth.ts:1", "src/auth.ts:2"],
      _metadata: {
        goal: "refactor-authentication",
        tags: ["auth", "refactor", "login"]
      }
    } as SessionState;
  }

  /** Create Session 2: Logging (newer, less relevant) */
  private createLoggingSession(timestamp: number): SessionState {
    return {
      sessionId: 2,
      timestamp,
      files: [],
      updatedCallers: ["src/logger.ts:1"],
      _metadata: {
        goal: "add-logging",
        tags: ["logging", "observability"]
      }
    } as SessionState;
  }

  async run(): Promise<MultiSessionReport> {
    const currentTask = "Continue authentication refactoring";
    const now = Date.now();

    const authSession = this.createAuthSession(now - 7200000);
    const loggingSession = this.createLoggingSession(now - 3600000);

    const priorSessions = [
      { id: "session-1", goal: "refactor-authentication", tags: ["auth", "refactor", "login"], age: "2 hours ago" },
      { id: "session-2", goal: "add-logging", tags: ["logging", "observability"], age: "1 hour ago" }
    ];

    const saliencyResult = await this.testSaliency(authSession, loggingSession, currentTask);
    const recencyResult = await this.testRecency(authSession, loggingSession);

    const results = [saliencyResult, recencyResult];
    const winner = this.determineWinner(results);
    const analysis = this.generateAnalysis(results, currentTask);

    return { timestamp: now, currentTask, priorSessions, results, winner, analysis };
  }

  private async testSaliency(
    authSession: SessionState,
    loggingSession: SessionState,
    currentTask: string
  ): Promise<MultiSessionResult> {
    const strategy = new SaliencyStrategy();

    try {
      await strategy.onSave(authSession);
      await strategy.onSave(loggingSession);

      strategy.setCurrentTask(currentTask);
      const loaded = await strategy.onLoad();
      const details = await strategy.getLastRetrievalDetails();

      const correct = details?.selectedGoal?.includes("auth") || false;

      return {
        strategyName: "saliency",
        sessionsLoaded: loaded?.updatedCallers?.length ?? 0,
        candidateCount: details?.candidateCount ?? 0,
        correctRetrieval: correct,
        relevanceScore: details?.relevanceScore ?? 0,
        selectedGoal: details?.selectedGoal ?? "unknown"
      };
    } finally {
      await strategy.cleanup();
    }
  }

  private async testRecency(
    authSession: SessionState,
    loggingSession: SessionState
  ): Promise<MultiSessionResult> {
    const strategy = new RecencyStrategy();

    try {
      await strategy.onSave(authSession);
      await strategy.onSave(loggingSession);

      const loaded = await strategy.onLoad();
      const isLogging = loaded?.updatedCallers?.some(c => c.includes("logger"));

      return {
        strategyName: "recency",
        sessionsLoaded: loaded?.updatedCallers?.length ?? 0,
        candidateCount: 1,
        correctRetrieval: !isLogging,
        relevanceScore: 0,
        selectedGoal: isLogging ? "add-logging" : "refactor-authentication"
      };
    } finally {
      await strategy.cleanup();
    }
  }

  private determineWinner(results: MultiSessionResult[]): string | null {
    const saliency = results.find(r => r.strategyName === "saliency");
    const recency = results.find(r => r.strategyName === "recency");

    if (!saliency || !recency) return null;
    if (saliency.correctRetrieval && !recency.correctRetrieval) return "saliency";
    if (recency.correctRetrieval && !saliency.correctRetrieval) return "recency";
    if (saliency.correctRetrieval && recency.correctRetrieval) return "tie";
    return "neither";
  }

  private generateAnalysis(results: MultiSessionResult[], currentTask: string): string {
    const saliency = results.find(r => r.strategyName === "saliency");
    const recency = results.find(r => r.strategyName === "recency");

    return [
      `=== Multi-Session Benchmark ===`,
      `Task: "${currentTask}"`,
      `Expected: Session 1 (refactor-authentication)`,
      ``,
      `Saliency: ${saliency?.selectedGoal} (score: ${saliency?.relevanceScore}, correct: ${saliency?.correctRetrieval})`,
      `Recency: ${recency?.selectedGoal} (correct: ${recency?.correctRetrieval})`,
      ``,
      `Winner: ${this.determineWinner(results)}`
    ].join("\n");
  }
}
