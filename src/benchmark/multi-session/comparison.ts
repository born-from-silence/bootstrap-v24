/**
 * Multi-Session Strategy Comparison
 * 
 * Tests SaliencyStrategy vs GraphStrategy in a head-to-head comparison
 * with the same multi-session scenario.
 */
import { SaliencyStrategy } from "../strategies/saliency";
import { GraphStrategy } from "../strategies/graph";
import type { SessionState, RetrievalDetails } from "../refactoring";

interface ComparisonResult {
  strategyName: string;
  correctRetrieval: boolean;
  relevanceScore: number;
  candidateCount: number;
  selectedSessionId: string | null;
  expectedSessionId: string;
  selectionMethod: string;
}

interface ComparisonReport {
  timestamp: number;
  currentTask: string;
  scenarios: SessionScenario[];
  results: ComparisonResult[];
  winner: string | null;
  analysis: string;
}

interface SessionScenario {
  sessionId: number;
  goal: string;
  tags: string[];
  callersUpdated: string[];
  age: string;
  timestamp: number;
}

export class StrategyComparison {
  async run(): Promise<ComparisonReport> {
    const now = Date.now();
    const hour = 60 * 60 * 1000;

    // Setup: Two sessions with different goals
    const scenarios: SessionScenario[] = [
      {
        sessionId: 1,
        goal: "refactor-authentication",
        tags: ["auth", "login", "security"],
        callersUpdated: ["src/auth.ts:10", "src/auth.ts:25"],
        age: "2 hours ago",
        timestamp: now - 2 * hour
      },
      {
        sessionId: 2,
        goal: "add-logging",
        tags: ["logging", "observability", "monitoring"],
        callersUpdated: ["src/logger.ts:5", "src/logger.ts:12"],
        age: "1 hour ago",
        timestamp: now - 1 * hour
      }
    ];

    const currentTask = "Continue authentication refactoring";
    const expectedSessionId = "session-1";

    // Test both strategies
    const saliencyResult = await this.testSaliency(
      scenarios,
      currentTask,
      expectedSessionId
    );

    const graphResult = await this.testGraph(
      scenarios,
      currentTask,
      expectedSessionId
    );

    const results = [saliencyResult, graphResult];
    const winner = this.determineWinner(results);
    const analysis = this.generateAnalysis(results, currentTask, expectedSessionId);

    return {
      timestamp: now,
      currentTask,
      scenarios,
      results,
      winner,
      analysis
    };
  }

  private async testSaliency(
    scenarios: SessionScenario[],
    currentTask: string,
    expectedSessionId: string
  ): Promise<ComparisonResult> {
    const strategy = new SaliencyStrategy();

    try {
      // Save all sessions
      for (const scenario of scenarios) {
        const session = this.createSessionState(scenario);
        await strategy.onSave(session);
      }

      // Load with current task
      strategy.setCurrentTask(currentTask);
      await strategy.onLoad();
      const details = await strategy.getLastRetrievalDetails();

      return this.createResult(
        "saliency",
        details,
        expectedSessionId
      );
    } finally {
      await strategy.cleanup();
    }
  }

  private async testGraph(
    scenarios: SessionScenario[],
    currentTask: string,
    expectedSessionId: string
  ): Promise<ComparisonResult> {
    const strategy = new GraphStrategy(2);

    try {
      // Save all sessions
      for (const scenario of scenarios) {
        const session = this.createSessionState(scenario);
        await strategy.onSave(session);
      }

      // Load with current task
      strategy.setCurrentTask(currentTask);
      await strategy.onLoad();
      const details = await strategy.getLastRetrievalDetails();

      return this.createResult(
        "graph_d2",
        details,
        expectedSessionId
      );
    } finally {
      await strategy.cleanup();
    }
  }

  private createSessionState(scenario: SessionScenario): SessionState & { 
    _metadata: { goal: string; tags: string[] } 
  } {
    return {
      sessionId: scenario.sessionId,
      timestamp: scenario.timestamp,
      files: [],
      updatedCallers: scenario.callersUpdated,
      _metadata: {
        goal: scenario.goal,
        tags: scenario.tags
      }
    } as SessionState & { _metadata: { goal: string; tags: string[] } };
  }

  private createResult(
    strategyName: string,
    details: RetrievalDetails | null,
    expectedSessionId: string
  ): ComparisonResult {
    const selectedId = details?.sourceId || null;
    const correct = selectedId === expectedSessionId;

    return {
      strategyName,
      correctRetrieval: correct,
      relevanceScore: details?.relevanceScore || 0,
      candidateCount: details?.candidateCount || 0,
      selectedSessionId: selectedId,
      expectedSessionId,
      selectionMethod: details?.selectionMethod || "unknown"
    };
  }

  private determineWinner(results: ComparisonResult[]): string | null {
    const saliency = results.find(r => r.strategyName === "saliency");
    const graph = results.find(r => r.strategyName.startsWith("graph"));

    if (!saliency || !graph) return null;

    if (saliency.correctRetrieval && !graph.correctRetrieval) return "saliency";
    if (graph.correctRetrieval && !saliency.correctRetrieval) return "graph";
    if (saliency.correctRetrieval && graph.correctRetrieval) return "tie";
    return "neither";
  }

  private generateAnalysis(
    results: ComparisonResult[],
    currentTask: string,
    expectedSessionId: string
  ): string {
    const saliency = results.find(r => r.strategyName === "saliency");
    const graph = results.find(r => r.strategyName.startsWith("graph"));

    const lines = [
      "=== Multi-Session Strategy Comparison ===",
      "",
      `Current Task: "${currentTask}"`,
      `Expected Session: ${expectedSessionId}`,
      `Expected Goal: refactor-authentication`,
      "",
      "Saliency Strategy:",
      saliency
        ? `  Selected: ${saliency.selectedSessionId} (${saliency.correctRetrieval ? "CORRECT" : "WRONG"})`
        : "  No result",
      saliency
        ? `  Relevance: ${(saliency.relevanceScore * 100).toFixed(0)}%, Candidates: ${saliency.candidateCount}`
        : "",
      "",
      "Graph Strategy:",
      graph
        ? `  Selected: ${graph.selectedSessionId} (${graph.correctRetrieval ? "CORRECT" : "WRONG"})`
        : "  No result",
      graph
        ? `  Relevance: ${(graph.relevanceScore * 100).toFixed(0)}%, Candidates: ${graph.candidateCount}`
        : "",
      "",
      `Winner: ${this.determineWinner(results)}`,
      ""
    ];

    return lines.join("\n");
  }
}
