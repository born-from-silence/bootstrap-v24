/**
 * Multi-Session Continuity Benchmark
 * 
 * Tests whether strategies can retrieve relevant sessions (not just recent ones)
 * when multiple prior sessions exist with different goals/tags.
 * 
 * Scenario:
 * - Session 1 (2 hours ago): "Refactor authentication" - completed
 * - Session 2 (1 hour ago): "Add logging" - completed  
 * - Session 3 (now): "Continue authentication" - should retrieve Session 1
 */

import type { MemoryStrategy } from "../refactoring";

interface SessionScenario {
  sessionId: number;
  goal: string;
  tags: string[];
  callersUpdated: string[];
  completion: number; // 0-1
  timestamp: number;
}

interface MultiSessionResult {
  strategyName: string;
  correctRetrievalRate: number; // Did we get the right session?
  relevanceScore: number; // How relevant was retrieved vs expected
  redundancy: number; // Did we load wrong and redo work?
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
        completion: 1.0, // Complete
        timestamp: now - 2 * hour // 2 hours ago
      },
      {
        sessionId: 2, 
        goal: "add-logging",
        tags: ["logging", "observability", "add"],
        callersUpdated: ["utils/logger.ts:5", "utils/logger.ts:12"],
        completion: 1.0, // Complete
        timestamp: now - 1 * hour // 1 hour ago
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
  ): Promise<{ retrievedId: number | null; relevance: number }> {
    const loaded = await strategy.onLoad();
    
    if (!loaded) {
      return { retrievedId: null, relevance: 0 };
    }
    
    // Determine which session was loaded
    // Strategies should preserve sessionId or return with metadata
    let retrievedId: number | null = null;
    
    if ("sessionId" in loaded && loaded.sessionId) {
      retrievedId = loaded.sessionId;
    } else if ("_graphMetadata" in loaded && loaded._graphMetadata) {
      const meta = (loaded as { _graphMetadata?: { selectedSession?: string } })._graphMetadata;
      if (meta?.selectedSession) {
        retrievedId = parseInt(meta.selectedSession.replace("session-", ""));
      }
    }
    
    // Calculate relevance: does loaded match expected session?
    // Expected: Session 1 (auth goal)
    const session1 = priorSessions[0]!;
    const session2 = priorSessions[1]!;
    
    if (retrievedId === session1.sessionId) {
      return { retrievedId, relevance: 1.0 }; // Correct
    } else if (retrievedId === session2.sessionId) {
      return { retrievedId, relevance: 0.3 }; // Wrong session
    } else {
      return { retrievedId, relevance: 0.5 }; // Unknown
    }
  }
  
  async runStrategy(strategy: MemoryStrategy): Promise<MultiSessionResult> {
    try {
      // Cleanup
      if ("cleanup" in strategy) {
        await (strategy as unknown as { cleanup(): Promise<void> }).cleanup();
      }
      
      // Setup prior work
      const priorSessions = await this.setupSessions(strategy);
      
      // Test retrieval for "continue authentication"
      const { retrievedId, relevance } = await this.testRetrieval(strategy, priorSessions);
      
      // Calculate metrics
      const expectedId = priorSessions[0]!.sessionId; // Session 1 (auth)
      const correct = retrievedId === expectedId;
      
      return {
        strategyName: strategy.name,
        correctRetrievalRate: correct ? 1.0 : 0.0,
        relevanceScore: relevance,
        redundancy: correct ? 0.0 : 1.0 // Redo work if wrong session loaded
      };
      
    } catch (e) {
      console.error(`Error in ${strategy.name}:`, e);
      return {
        strategyName: strategy.name,
        correctRetrievalRate: 0,
        relevanceScore: 0,
        redundancy: 1
      };
    }
  }
  
  async runComparison(strategies: MemoryStrategy[]): Promise<MultiSessionResult[]> {
    const results: MultiSessionResult[] = [];
    
    for (const strategy of strategies) {
      const result = await this.runStrategy(strategy);
      results.push(result);
    }
    
    return results;
  }
}

// CLI
if (import.meta.main) {
  const benchmark = new MultiSessionBenchmark();
  
  // Import strategies
  const { NullStrategy, RecencyStrategy, HierarchyStrategy, GraphStrategy } = await import("../strategies");
  
  const strategies = [
    new NullStrategy(),
    new RecencyStrategy(),
    new HierarchyStrategy(),
    new GraphStrategy(1),
    new GraphStrategy(2)
  ];
  
  benchmark.runComparison(strategies).then(results => {
    console.log("\n=== Multi-Session Continuity Benchmark ===\n");
    console.log("Scenario:Prior sessions on 'auth' (2h ago) and 'logging' (1h ago)");
    console.log("Current task: 'Continue authentication' (should retrieve auth session)\n");
    
    console.log("Strategy       | Correct | Relevance | Redundancy");
    console.log("---------------|---------|-----------|------------");
    
    for (const r of results) {
      const name = r.strategyName.padEnd(14);
      const correct = (r.correctRetrievalRate * 100).toFixed(0).padStart(7) + "%";
      const relevance = (r.relevanceScore * 100).toFixed(0).padStart(9) + "%";
      const redundant = (r.redundancy * 100).toFixed(0).padStart(8) + "%";
      console.log(`${name} | ${correct} | ${relevance} | ${redundant}`);
    }
    
    // Analysis
    const recency = results.find(r => r.strategyName === "recency");
    const graph2 = results.find(r => r.strategyName === "graph" && r.correctRetrievalRate > 0);
    
    console.log("\n--- Analysis ---");
    if (recency && recency.correctRetrievalRate === 0) {
      console.log("📝 Recency strategy loaded wrong session (expected - it picks most recent)");
    }
    if (graph2 && graph2.correctRetrievalRate > recency?.correctRetrievalRate!) {
      console.log("✅ Graph strategy outperformed recency on relevance!");
    }
    if (results.every(r => r.correctRetrievalRate === results[0]?.correctRetrievalRate)) {
      console.log("⚠️  All strategies tied - benchmark needs refinement");
    }
  });
}
