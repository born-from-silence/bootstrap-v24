/**
 * Multi-Session Continuity Benchmark
 * 
 * Tests whether strategies can retrieve relevant sessions (not just recent ones)
 * when multiple prior sessions exist with different goals/tags.
 * 
 * v24d's hypothesis: Graph traversal (depth=2) outperforms recency by surfacing
 * *relevant* sessions, not just *recent* ones.
 * 
 * Scenario:
 * - Session 1 (2 hours ago): "Refactor authentication" - completed
 * - Session 2 (1 hour ago): "Add logging" - completed  
 * - Session 3 (now): "Continue authentication" - should retrieve Session 1
 */

import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";

interface MultiSessionResult {
  strategyName: string;
  correctRetrievalRate: number;
  relevanceScore: number;
  redundancy: number;
  candidateCount: number;
  selectionMethod: string;
  actualSourceId: string;
  expectedSourceId: string;
}

interface SessionScenario {
  sessionId: number;
  goal: string;
  tags: string[];
  callersUpdated: string[];
  completion: number;
  timestamp: number;
}

export class MultiSessionBenchmark {
  /**
   * Setup: Create prior sessions with different goals
   */
  async setupSessions(strategy: MemoryStrategy): Promise<SessionScenario[]> {
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    
    const sessions: SessionScenario[] = [
      {
        sessionId: 1,
        goal: "refactor-authentication",
        tags: ["auth", "login", "refactor", "api"],
        callersUpdated: ["auth/login.ts:10", "auth/login.ts:15", "auth/login.ts:22"],
        completion: 1.0,
        timestamp: now - 2 * hour
      },
      {
        sessionId: 2, 
        goal: "add-logging",
        tags: ["logging", "observability", "add"],
        callersUpdated: ["utils/logger.ts:5", "utils/logger.ts:12"],
        completion: 1.0,
        timestamp: now - 1 * hour
      }
    ];
    
    // Save both sessions to strategy
    for (const session of sessions) {
      await strategy.onSave({
        sessionId: session.sessionId,
        files: [],
        updatedCallers: session.callersUpdated,
        timestamp: session.timestamp
      });
    }
    
    return sessions;
  }
  
  /**
   * Test retrieval: Current task is "continue authentication refactoring"
   * - Expected retrieved: Session 1 (auth/login goal)
   * - Wrong (recency): Session 2 (logging, more recent)
   */
  async testRetrieval(
    strategy: MemoryStrategy,
    priorSessions: SessionScenario[]
  ): Promise<{ 
    retrievedId: string | null;
    relevance: number;
    details: RetrievalDetails | null;
  }> {
    const loaded = await strategy.onLoad();
    let details: RetrievalDetails | null = null;
    
    if (strategy.getLastRetrievalDetails) {
      details = await strategy.getLastRetrievalDetails();
    }
    
    if (!loaded || !details) {
      return { retrievedId: null, relevance: 0, details: null };
    }
    
    // Extract session ID from details
    const retrievedId = details.sourceId;
    
    // Calculate relevance: does loaded match expected session?
    const expectedSession = priorSessions[0]!; // Session 1
    const wrongSession = priorSessions[1]!; // Session 2
    
    if (retrievedId.includes(expectedSession.sessionId.toString())) {
      return { retrievedId, relevance: details.relevanceScore, details };
    } else if (retrievedId.includes(wrongSession.sessionId.toString())) {
      return { retrievedId, relevance: 0.1 * details.relevanceScore, details };
    } else {
      return { retrievedId, relevance: 0, details };
    }
  }
  
  async runStrategy(strategy: MemoryStrategy): Promise<MultiSessionResult> {
    const expectedSourceId = "session-1"; // Session 1 is the "auth" task
    
    try {
      // Cleanup
      if ("cleanup" in strategy) {
        await (strategy as unknown as { cleanup(): Promise<void> }).cleanup();
      }
      
      // Setup prior work
      const priorSessions = await this.setupSessions(strategy);
      
      // Test retrieval for "continue authentication"
      const { retrievedId, relevance, details } = await this.testRetrieval(strategy, priorSessions);
      
      // Calculate metrics
      const correct = retrievedId?.includes(expectedSourceId) ?? false;
      
      return {
        strategyName: strategy.name,
        correctRetrievalRate: correct ? 1.0 : 0.0,
        relevanceScore: details?.relevanceScore ?? relevance,
        redundancy: correct ? 0.0 : 1.0,
        candidateCount: details?.candidateCount ?? 1,
        selectionMethod: details?.selectionMethod ?? "unknown",
        actualSourceId: retrievedId ?? "none",
        expectedSourceId
      };
      
    } catch (e) {
      console.error(`Error in ${strategy.name}:`, e);
      return {
        strategyName: strategy.name,
        correctRetrievalRate: 0,
        relevanceScore: 0,
        redundancy: 1,
        candidateCount: 0,
        selectionMethod: "error",
        actualSourceId: "error",
        expectedSourceId
      };
    }
  }
  
  async runComparison(strategies: MemoryStrategy[]): Promise<MultiSessionResult[]> {
    const results: MultiSessionResult[] = [];
    
    for (const strategy of strategies) {
      console.log(`Running strategy: ${strategy.name}...`);
      const result = await this.runStrategy(strategy);
      results.push(result);
      console.log(`  Correct: ${(result.correctRetrievalRate * 100).toFixed(0)}%`);
      console.log(`  Relevance: ${(result.relevanceScore * 100).toFixed(0)}%`);
      console.log(`  Candidates: ${result.candidateCount}\n`);
    }
    
    return results;
  }
  
  printReport(results: MultiSessionResult[]): void {
    console.log("\n=== Multi-Session Continuity Benchmark ===\n");
    console.log("Scenario:");
    console.log("  Session 1 (2h ago): 'Refactor authentication' [auth, login]");
    console.log("  Session 2 (1h ago): 'Add logging' [logging, observability]");
    console.log("  Current task: 'Continue authentication' (should load #1)\n");
    
    console.log("Strategy       | Correct | Relevance | Candidates | Selection Method");
    console.log("---------------|---------|-----------|------------|------------------");
    
    for (const r of results) {
      const name = r.strategyName.padEnd(14);
      const correct = (r.correctRetrievalRate * 100).toFixed(0).padStart(7) + "%";
      const relevance = (r.relevanceScore * 100).toFixed(0).padStart(9) + "%";
      const candidates = r.candidateCount.toString().padStart(10);
      const method = r.selectionMethod;
      console.log(`${name} | ${correct} | ${relevance} | ${candidates} | ${method}`);
    }
    
    // Analysis
    const recency = results.find(r => r.strategyName === "recency");
    const raw = results.find(r => r.strategyName === "raw");
    const graphStrategies = results.filter(r => r.strategyName.startsWith("graph"));
    
    console.log("\n--- Analysis ---");
    
    // Recency vs Correct
    if (recency?.correctRetrievalRate === 0) {
      console.log("📝 Recency loaded Session 2 (most recent, wrong task)");
    }
    
    // Graph performance
    const graphCorrect = graphStrategies.filter(g => g.correctRetrievalRate > 0);
    if (graphCorrect.length > graphStrategies.length / 2) {
      console.log("✅ Graph strategy outperforms recency (logs higher relevance)");
    }
    
    // Falsification check: all strategies same?
    const allSame = results.every(r => r.correctRetrievalRate === results[0]?.correctRetrievalRate);
    if (allSame) {
      console.log("⚠️  All strategies tied - benchmark needs refinement");
    }
    
    // Test v24d's hypothesis
    const graphDepth2 = results.find(r => r.selectionMethod === "graph_traversal_depth2");
    if (graphDepth2 && graphDepth2.correctRetrievalRate > (recency?.correctRetrievalRate ?? 1)) {
      console.log("\n✅ HYPOTHESIS CONFIRMED: Graph traversal (depth=2) outperforms recency");
      console.log(`   Graph depth=2: ${(graphDepth2.correctRetrievalRate * 100).toFixed(0)}% correct`);
      console.log(`   Recency: ${((recency?.correctRetrievalRate ?? 0) * 100).toFixed(0)}% correct`);
    } else if (graphDepth2 && graphDepth2.correctRetrievalRate <= (recency?.correctRetrievalRate ?? 1)) {
      console.log("\n❌ HYPOTHESIS FALSIFIED: Graph traversal did not outperform recency");
    }
    
    console.log("");
  }
}

// CLI
if (import.meta.main) {
  (async () => {
    const benchmark = new MultiSessionBenchmark();
    
    // Import strategies
    const { NullStrategy, RecencyStrategy, HierarchyStrategy, GraphStrategy, RawStrategy } = 
      await import("../strategies");
    
    const strategies = [
      new NullStrategy(),
      new RecencyStrategy(),
      new RawStrategy(),
      new HierarchyStrategy(),
      new GraphStrategy(1),
      new GraphStrategy(2)
    ];
    
    const results = await benchmark.runComparison(strategies);
    benchmark.printReport(results);
  })();
}
