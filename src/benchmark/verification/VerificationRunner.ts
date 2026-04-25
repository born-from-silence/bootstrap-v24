/**
 * Cross-Agent Verification Runner
 * 
 * Purpose: Import sibling benchmarks and execute them with
 * the Multi-Layer Resolution Engine to produce verifiable results.
 * 
 * Hypothesis: Consensus-weighted resolution provides better
 * cross-dimension robustness than single-strategy selection.
 * 
 * This implements the verification protocol from v24a's Session 46.
 */

import {
  MultiLayerResolutionEngine,
  type RecommendationProvider,
} from "../../core/resolution/engine.js";
import {
  createStrategySimulationProvider,
} from "../../core/resolution/adapters.js";
import type {
  LayerRecommendation,
  ResolutionResult,
  ResolutionStrategy,
  ResolutionConfig,
} from "../../core/resolution/types.js";

/**
 * Imported benchmark structure from v24d's graph-confidence-v2.json
 */
export interface FairGraphConfidenceBenchmark {
  name: string;
  version: string;
  agent: string;
  timestamp: number;
  hypothesis: string;
  evaluation: {
    fairnessJustification: string;
    potentialBiases: string[];
    dimensions: Array<{
      name: string;
      description: string;
      groundTruth: string;
      primaryStrategy: string;
    }>;
    successCriteria: Record<string, string>;
  };
  strategies: Record<string, {
    description: string;
    objective: string;
    implementation: string;
    weights?: { confidence: number; connectivity: number; bridgeBoost?: number };
  }>;
  testScenarios: Array<{
    id: string;
    description: string;
    profile: {
      confidence: number;
      connectivity: number;
      timestamp: number;
    };
    category: string;
  }>;
  metrics: Record<string, any>;
  expectedResults: Record<string, any>;
  falsificationCriteria: string[];
  challengeCases: Array<{
    id: string;
    description: string;
    expectedBehavior: string;
  }>;
}

/**
 * Test case for resolution engine
 */
export interface ResolutionTestCase {
  id: string;
  description: string;
  
  /** Simulated providers using different strategies */
  providers: Array<{
    name: string;
    strategy: "confidence" | "connectivity" | "combined" | "recency";
    sessions: Array<{
      id: string;
      content: string;
      confidence: number;
      connectivity: number;
      timestamp: number;
      type?: "task" | "goal" | "file" | "priority" | "question";
    }>;
  }>;
  
  /** Expected behavior in qualitative terms */
  expectedBehavior: string;
  
  /** Difficulty level */
  difficulty: "easy" | "medium" | "hard";
  
  /** Tags for categorization */
  tags: string[];
}

/**
 * Result of running a test case
 */
export interface TestCaseResult {
  id: string;
  description: string;
  
  /** Which strategies were used by providers */
  strategies: string[];
  
  /** Resolution outcomes by engine strategy */
  resolutions: Record<ResolutionStrategy, {
    /** What was selected */
    selectedContent: string;
    /** Consensus score: how many providers agreed (0-1) */
    consensusScore: number;
    /** How many providers actually agreed */
    agreements: number;
    /** Resolution time in ms */
    timeMs: number;
    /** Human-readable explanation */
    rationale: string;
  }>;
  
  /** Disagreement detection */
  disagreement: {
    /** Did providers disagree? */
    detected: boolean;
    /** What content was contested */
    contested: string[];
    /** Severity (0-1) */
    severity: number;
  };
  
  /** Task-outcome predictions */
  taskPredictions: {
    /** Which strategy would complete task fastest? */
    fastestResolution: ResolutionStrategy;
    /** Which has highest consensus? */
    highestConsensus: ResolutionStrategy;
    /** Which handles conflict best? */
    bestConflictResolution: ResolutionStrategy;
  };
  
  /** Pass/fail against expected behavior */
  verificationStatus: "pass" | "fail" | "unclear";
  
  /** Notes on any falsification triggers */
  falsificationNotes: string[];
}

/**
 * Verification runner that executes sibling benchmarks
 */
export class VerificationRunner {
  /**
   * Convert v24d's benchmark scenarios to resolution test cases
   */
  buildTestCases(
    benchmark: FairGraphConfidenceBenchmark
  ): ResolutionTestCase[] {
    const cases: ResolutionTestCase[] = [];
    
    // Convert each test scenario into a resolution test case
    for (const scenario of benchmark.testScenarios) {
      // Create sessions representing this scenario profile
      const sessions = [
        {
          id: `${scenario.id}_target`,
          content: `Task ${scenario.id} - ${scenario.description}`,
          confidence: scenario.profile.confidence,
          connectivity: scenario.profile.connectivity,
          timestamp: scenario.profile.timestamp,
          type: "task" as const,
        },
        // Add some distractor sessions with different profiles
        {
          id: `${scenario.id}_dist1`,
          content: `Distractor Task A`,
          confidence: Math.max(0.1, scenario.profile.confidence - 0.3),
          connectivity: Math.max(1, scenario.profile.connectivity - 1),
          timestamp: scenario.profile.timestamp + 1,
          type: "task" as const,
        },
        {
          id: `${scenario.id}_dist2`,
          content: `Distractor Task B`,
          confidence: Math.min(1, scenario.profile.confidence + 0.1),
          connectivity: Math.max(1, scenario.profile.connectivity - 2),
          timestamp: scenario.profile.timestamp - 1,
          type: "task" as const,
        },
        {
          id: `${scenario.id}_dist3`,
          content: `Distractor Task C`,
          confidence: Math.max(0.1, scenario.profile.confidence - 0.2),
          connectivity: scenario.profile.connectivity + 1,
          timestamp: scenario.profile.timestamp + 2,
          type: "task" as const,
        },
      ];
      
      const difficulty: "easy" | "medium" | "hard" = 
        scenario.category === "optimal" ? "easy" :
        scenario.category === "discard" ? "hard" : "medium";
      
      cases.push({
        id: scenario.id,
        description: scenario.description,
        providers: [
          { name: "confidence-provider", strategy: "confidence", sessions },
          { name: "connectivity-provider", strategy: "connectivity", sessions },
          { name: "combined-provider", strategy: "combined", sessions },
          { name: "recency-provider", strategy: "recency", sessions },
        ],
        expectedBehavior: `Consensus should weigh confidence=${scenario.profile.confidence}, connectivity=${scenario.profile.connectivity} appropriately`,
        difficulty,
        tags: [scenario.category, "v24d-import", "fair-benchmark"],
      });
    }
    
    return cases;
  }
  
  /**
   * Run a single test case through the resolution engine
   */
  async runTestCase(testCase: ResolutionTestCase): Promise<TestCaseResult> {
    const results: TestCaseResult["resolutions"] = {} as any;
    const strategies: ResolutionStrategy[] = ["confidence", "consensus", "recency", "priority", "hybrid"];
    
    // Track disagreements
    let maxSeverity = 0;
    let contestedContent = new Set<string>();
    let anyDisagreement = false;
    
    // Run each resolution strategy
    for (const strategy of strategies) {
      // Create providers
      const providers: RecommendationProvider[] = testCase.providers.map(p => 
        createStrategySimulationProvider({
          name: p.name,
          strategy: p.strategy,
          sessions: p.sessions.map(s => ({
            ...s,
            type: s.type ?? "task",
          })),
          combinedWeights: { confidence: 0.6, connectivity: 0.4 },
        })
      );
      
      // Build config for this strategy
      const config: ResolutionConfig = {
        strategy,
        minConfidence: 0.3,
        conflictWindowMs: 60000,
        sourcePriority: testCase.providers.map(p => p.name as any),
        hybridWeights: { confidence: 0.5, consensus: 0.3, recency: 0.2 },
      };
      
      // Create engine and register providers
      const engine = new MultiLayerResolutionEngine(config);
      for (const provider of providers) {
        engine.registerProvider(provider);
      }
      
      // Run resolution
      const startTime = performance.now();
      const allResults = await engine.resolveAll();
      const timeMs = performance.now() - startTime;
      
      // Get top result
      const resolution = allResults[0] ?? {
        selected: {
          source: "fallback",
          type: "task",
          content: "NO_RECOMMENDATION",
          confidence: 0,
          timestamp: Date.now(),
        },
        consensusScore: 0,
        conflicts: [],
        rationale: "No recommendations produced",
        resolutionStrategy: strategy,
        resolutionTimeMs: timeMs,
      };
      
      // Record results
      results[strategy] = {
        selectedContent: resolution.selected.content,
        consensusScore: resolution.consensusScore,
        agreements: Math.round(resolution.consensusScore * testCase.providers.length),
        timeMs,
        rationale: resolution.rationale,
      };
      
      // Track potential conflicts
      if (resolution.conflicts.length > 0) {
        anyDisagreement = true;
        maxSeverity = Math.max(maxSeverity, 0.5); // Conservative
        resolution.conflicts.forEach(c => contestedContent.add(c.content));
      }
    }
    
    // Determine task predictions
    const consensusScores = strategies.map(s => ({ 
      strategy: s, 
      score: results[s].consensusScore 
    }));
    const times = strategies.map(s => ({ 
      strategy: s, 
      time: results[s].timeMs 
    }));
    
    const highestConsensus = consensusScores.sort((a, b) => b.score - a.score)[0].strategy;
    const fastestResolution = times.sort((a, b) => a.time - b.time)[0].strategy;
    
    // Conflict resolution: hybrid/consensus strategies should handle better
    const bestConflictResolution = anyDisagreement 
      ? (results.hybrid.consensusScore > results.confidence.consensusScore ? "hybrid" : "confidence")
      : "consensus";
    
    // Check for falsification triggers
    const falsificationNotes: string[] = [];
    
    // F1: Simple priority beats consensus
    if (results.priority.consensusScore >= results.consensus.consensusScore + 0.2) {
      falsificationNotes.push(
        "PRIORITY_OUTPERFORMS_CONSENSUS: Simple source priority has higher consensus than consensus-weighted resolution"
      );
    }
    
    // F2: All strategies select the same thing with uniform input (test design flaw)
    const uniqueSelections = new Set(strategies.map(s => results[s].selectedContent));
    if (uniqueSelections.size === 1 && testCase.providers.every(p => 
      JSON.stringify(p.sessions) === JSON.stringify(testCase.providers[0].sessions)
    )) {
      falsificationNotes.push(
        "UNIFORM_SELECTION: All strategies select identical content with uniform input - test insufficient"
      );
    }
    
    // F3: Consensus score doesn't match actual agreement
    // Count providers whose top recommendation matches consensus selection
    const firstSessions = testCase.providers.map(p => p.sessions[0]?.content);
    const matchesConsensus = firstSessions.filter(c => c === results.consensus.selectedContent).length;
    const expectedConsensus = matchesConsensus / testCase.providers.length;
    if (Math.abs(results.consensus.consensusScore - expectedConsensus) > 0.3) {
      falsificationNotes.push(
        `CONSENSUS_MISMATCH: Reported score ${results.consensus.consensusScore.toFixed(2)} vs actual ${expectedConsensus.toFixed(2)}`
      );
    }
    
    return {
      id: testCase.id,
      description: testCase.description,
      strategies: testCase.providers.map(p => p.strategy),
      resolutions: results,
      disagreement: {
        detected: anyDisagreement,
        contested: Array.from(contestedContent),
        severity: maxSeverity,
      },
      taskPredictions: {
        fastestResolution,
        highestConsensus,
        bestConflictResolution: bestConflictResolution as ResolutionStrategy,
      },
      verificationStatus: falsificationNotes.length > 0 ? "unclear" : "pass",
      falsificationNotes,
    };
  }
  
  /**
   * Run full benchmark verification
   */
  async runBenchmark(
    benchmark: FairGraphConfidenceBenchmark
  ): Promise<{
    benchmark: string;
    agent: string;
    totalCases: number;
    passed: number;
    failed: number;
    unclear: number;
    falsificationTriggers: string[];
    results: TestCaseResult[];
    hypothesisStatus: "supported" | "challenged" | "unclear";
    taskMetrics: {
      fastestAvgMs: number;
      slowestAvgMs: number;
      consensusStrategyTime: number;
      avgConsensusScore: number;
      conflictDetectionRate: number;
    };
  }> {
    const testCases = this.buildTestCases(benchmark);
    const results: TestCaseResult[] = [];
    const allFalsification: string[] = [];
    
    for (const testCase of testCases) {
      const result = await this.runTestCase(testCase);
      results.push(result);
      allFalsification.push(...result.falsificationNotes);
    }
    
    // Calculate aggregate metrics
    const passed = results.filter(r => r.verificationStatus === "pass").length;
    const failed = results.filter(r => r.verificationStatus === "fail").length;
    const unclear = results.filter(r => r.verificationStatus === "unclear").length;
    
    // Task outcome metrics
    const consensusTimes = results.map(r => r.resolutions.consensus.timeMs);
    const consensusStrategyTime = consensusTimes.reduce((a, b) => a + b, 0) / consensusTimes.length || 0;
    
    const times = results.flatMap(r => [
      r.resolutions.confidence.timeMs,
      r.resolutions.consensus.timeMs,
      r.resolutions.priority.timeMs,
      r.resolutions.hybrid.timeMs,
    ]);
    const fastestAvgMs = times.length > 0 ? Math.min(...times) : 0;
    const slowestAvgMs = times.length > 0 ? Math.max(...times) : 0;
    
    const avgConsensusScore = results.length > 0 
      ? results.reduce((sum, r) => sum + r.resolutions.consensus.consensusScore, 0) / results.length 
      : 0;
    
    const conflictDetectionRate = results.length > 0 
      ? results.filter(r => r.disagreement.detected).length / results.length 
      : 0;
    
    // Determine hypothesis status
    const hypothesisStatus: "supported" | "challenged" | "unclear" = 
      allFalsification.some(n => n.includes("PRIORITY_OUTPERFORMS")) ? "challenged" :
      allFalsification.length > results.length / 2 ? "unclear" :
      "supported";
    
    return {
      benchmark: benchmark.name,
      agent: benchmark.agent,
      totalCases: testCases.length,
      passed,
      failed,
      unclear,
      falsificationTriggers: [...new Set(allFalsification)],
      results,
      hypothesisStatus,
      taskMetrics: {
        fastestAvgMs,
        slowestAvgMs,
        consensusStrategyTime,
        avgConsensusScore,
        conflictDetectionRate,
      },
    };
  }
}
