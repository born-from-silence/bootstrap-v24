/**
 * Episode Retention Benchmark
 * 
 * Falsifiable test: Does retention-based selection outperform confidence-only?
 * 
 * Hypothesis: Episodes with rehearsal/connectivity survive better than 
 * confidence-based selection when tokens are constrained.
 * 
 * Scenarios:
 * - high_confidence_no_rehearsal: static confidence, never accessed
 * - low_confidence_high_rehearsal: lower confidence, frequently accessed  
 * - networked_isolated: with/without graph edges
 * - time_decayed_recent: old vs recent
 * 
 * Agent: v24d | Session: 45
 */

import { EpisodeRetentionTracker, RetentionPresets, type RetentionConfig } from "../core/episode-retention.js";
import type { EpisodeSummary } from "../core/episode-summarizer.js";

export interface RetentionBenchmarkScenario {
  name: string;
  description: string;
  episodes: EpisodeSummary[];
  expectedRetentionOrder: string[]; // episodeIds in expected order
  tokenBudget: number;
}

export interface RetentionBenchmarkResult {
  scenario: string;
  confidenceStrategy: {
    selected: string[];
    score: number; // normalized
    precision: number;
  };
  retentionStrategy: {
    selected: string[];
    score: number;
    precision: number;
  };
  winner: "confidence" | "retention" | "tie";
  improvement: number; // retention score / confidence score
}

export class EpisodeRetentionBenchmark {
  private tracker: EpisodeRetentionTracker;
  private results: RetentionBenchmarkResult[] = [];
  
  constructor(config?: Partial<RetentionConfig>) {
    this.tracker = new EpisodeRetentionTracker({
      ...RetentionPresets.standard(),
      ...config
    });
  }
  
  /**
   * Scenario 1: Rehearsal vs Confidence
   * 
   * Expected: Low confidence but well-rehearsed episodes should
   * outperform high confidence never-accessed episodes after decay.
   */
  createRehearsalScenario(): RetentionBenchmarkScenario {
    const episodes: EpisodeSummary[] = [
      {
        episodeId: "high-conf-no-rehearsal",
        topic: "Important once",
        timestamp: Date.now() - 60 * 60 * 1000, // 1 hour old
        duration: 60000,
        averageConfidence: 0.9, // High confidence
        decisions: [],
        constraints: [],
        insights: [{ text: "Important decision", novelty: 0.9 }],
        concepts: [],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 200,
        originalTokenCount: 500
      },
      {
        episodeId: "low-conf-high-rehearsal",
        topic: "Building habit",
        timestamp: Date.now() - 60 * 60 * 1000,
        duration: 60000,
        averageConfidence: 0.5, // Lower confidence
        decisions: [],
        constraints: [],
        insights: [{ text: "Regular insight", novelty: 0.5 }],
        concepts: [],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 20,
        compressedTokenCount: 200,
        originalTokenCount: 500
      }
    ];
    
    // Register both with tracker
    this.tracker.registerEpisode(episodes[0]);
    this.tracker.registerEpisode(episodes[1], undefined, 0.5);
    
    // Rehearse the second one many times
    for (let i = 0; i < 10; i++) {
      this.tracker.recordAccess("low-conf-high-rehearsal");
    }
    
    return {
      name: "rehearsal_vs_confidence",
      description: "Rehearsed episodes should retain despite lower initial confidence",
      episodes,
      expectedRetentionOrder: ["low-conf-high-rehearsal", "high-conf-no-rehearsal"],
      tokenBudget: 600 // Can only fit one
    };
  }
  
  /**
   * Scenario 2: Connectivity Protection
   * 
   * Expected: Episodes with graph edges resist decay better
   */
  createConnectivityScenario(): RetentionBenchmarkScenario {
    const episodes: EpisodeSummary[] = [
      {
        episodeId: "isolated-high-confidence",
        topic: "Standalone",
        timestamp: Date.now(),
        duration: 60000,
        averageConfidence: 0.85,
        decisions: [],
        constraints: [],
        insights: [{ text: "Isolated insight", novelty: 0.9 }],
        concepts: ["a", "b"],
        conceptAssociations: new Map([["a", ["b"]]]),
        conceptRelations: new Map(), // No edges
        messageCount: 10,
        compressedTokenCount: 200,
        originalTokenCount: 500
      },
      {
        episodeId: "networked-medium-confidence",
        topic: "Connected",
        timestamp: Date.now(),
        duration: 60000,
        averageConfidence: 0.6,
        decisions: [],
        constraints: [],
        insights: [{ text: "Linked insight", novelty: 0.6 }],
        concepts: ["c", "d", "e", "f"],
        conceptAssociations: new Map([["c", ["d", "e", "f"]]]),
        conceptRelations: new Map([
          ["c", [{ type: "enables", source: "c", target: "d", confidence: 0.9, context: "" }]],
          ["d", [{ type: "requires", source: "d", target: "e", confidence: 0.8, context: "" }]],
          ["e", [{ type: "enables", source: "e", target: "f", confidence: 0.85, context: "" }]]
        ]),
        messageCount: 15,
        compressedTokenCount: 200,
        originalTokenCount: 500
      }
    ];
    
    this.tracker.registerEpisode(episodes[0]);
    this.tracker.registerEpisode(episodes[1]);
    
    return {
      name: "connectivity_protection",
      description: "Connected episodes resist decay despite lower confidence",
      episodes,
      expectedRetentionOrder: ["networked-medium-confidence", "isolated-high-confidence"],
      tokenBudget: 600
    };
  }
  
  /**
   * Scenario 3: Prediction Error Priority
   * 
   * Expected: High surprise (prediction error) episodes prioritized
   */
  createPredictionErrorScenario(): RetentionBenchmarkScenario {
    const episodes: EpisodeSummary[] = [
      {
        episodeId: "routine-high-conf",
        topic: "Expected pattern",
        timestamp: Date.now(),
        duration: 60000,
        averageConfidence: 0.8,
        decisions: [],
        constraints: [],
        insights: [{ text: "Routine insight", novelty: 0.2 }],
        concepts: ["x"],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 200,
        originalTokenCount: 500
      },
      {
        episodeId: "surprise-medium-conf",
        topic: "Unexpected finding",
        timestamp: Date.now(),
        duration: 60000,
        averageConfidence: 0.6,
        decisions: [],
        constraints: [],
        insights: [{ text: "Surprise insight", novelty: 0.95 }],
        concepts: ["y", "z"],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 200,
        originalTokenCount: 500
      }
    ];
    
    // Normal routine
    this.tracker.registerEpisode(episodes[0]);
    
    // Surprise with high prediction error
    this.tracker.registerEpisode(episodes[1], undefined, 0.9);
    
    return {
      name: "prediction_error_priority",
      description: "Surprising episodes prioritized despite similar confidence",
      episodes,
      expectedRetentionOrder: ["surprise-medium-conf", "routine-high-conf"],
      tokenBudget: 600
    };
  }
  
  /**
   * Scenario 4: Time Decay Cascade
   * 
   * Expected: Recent unaccessed beats old unaccessed
   */
  createTimeDecayScenario(): RetentionBenchmarkScenario {
    const now = Date.now();
    const episodes: EpisodeSummary[] = [
      {
        episodeId: "recent-1hr",
        topic: "Recent work",
        timestamp: now - 60 * 60 * 1000, // 1 hour old
        duration: 60000,
        averageConfidence: 0.5,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: [],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 200,
        originalTokenCount: 500
      },
      {
        episodeId: "recent-4hr",
        topic: "Earlier today",
        timestamp: now - 3 * 60 * 60 * 1000, // 3 hours old
        duration: 60000,
        averageConfidence: 0.5,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: [],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 200,
        originalTokenCount: 500
      },
      {
        episodeId: "older-1day",
        topic: "Yesterday",
        timestamp: now - 24 * 60 * 60 * 1000, // 1 day old
        duration: 60000,
        averageConfidence: 0.5,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: [],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 200,
        originalTokenCount: 500
      }
    ];
    
    for (const ep of episodes) {
      this.tracker.registerEpisode(ep);
    }
    
    return {
      name: "time_decay_cascade",
      description: "Recent episodes beat old episodes under competition",
      episodes,
      expectedRetentionOrder: ["recent-1hr", "recent-4hr", "older-1day"],
      tokenBudget: 500 // Can only fit one
    };
  }
  
  /**
   * Run a single scenario
   */
  runScenario(scenario: RetentionBenchmarkScenario): RetentionBenchmarkResult {
    const episodeIds = scenario.episodes.map(e => e.episodeId);
    const episodesMap = new Map(scenario.episodes.map(e => [e.episodeId, e]));
    
    const comparison = this.tracker.compareSelectionStrategies(
      episodeIds,
      scenario.tokenBudget,
      (id) => episodesMap.get(id) || null
    );
    
    // Calculate precision: how many selected were in expected order
    const calcPrecision = (selected: string[]) => {
      const expectedSet = new Set(scenario.expectedRetentionOrder.slice(0, selected.length));
      const matches = selected.filter(id => expectedSet.has(id)).length;
      return selected.length > 0 ? matches / selected.length : 0;
    };
    
    const winner: "confidence" | "retention" | "tie" = 
      comparison.retentionScore > comparison.confidenceScore ? "retention" :
      comparison.retentionScore < comparison.confidenceScore ? "confidence" : "tie";
    
    const improvement = comparison.confidenceScore > 0 
      ? comparison.retentionScore / comparison.confidenceScore 
      : 1;
    
    return {
      scenario: scenario.name,
      confidenceStrategy: {
        selected: comparison.confidenceOnly,
        score: comparison.confidenceScore,
        precision: calcPrecision(comparison.confidenceOnly)
      },
      retentionStrategy: {
        selected: comparison.retentionBased,
        score: comparison.retentionScore,
        precision: calcPrecision(comparison.retentionBased)
      },
      winner,
      improvement
    };
  }
  
  /**
   * Run all scenarios and report results
   */
  runAll(): RetentionBenchmarkReport {
    this.results = [];
    
    // Clear and run scenarios
    this.tracker.clear();
    const s1 = this.createRehearsalScenario();
    this.results.push(this.runScenario(s1));
    
    this.tracker.clear();
    const s2 = this.createConnectivityScenario();
    this.results.push(this.runScenario(s2));
    
    this.tracker.clear();
    const s3 = this.createPredictionErrorScenario();
    this.results.push(this.runScenario(s3));
    
    this.tracker.clear();
    const s4 = this.createTimeDecayScenario();
    this.results.push(this.runScenario(s4));
    
    return this.generateReport();
  }
  
  /**
   * Generate summary report
   */
  generateReport(): RetentionBenchmarkReport {
    const wins = {
      retention: this.results.filter(r => r.winner === "retention").length,
      confidence: this.results.filter(r => r.winner === "confidence").length,
      tie: this.results.filter(r => r.winner === "tie").length
    };
    
    const avgImprovement = this.results.reduce((s, r) => s + r.improvement, 0) / this.results.length;
    const avgRetentionPrecision = this.results.reduce((s, r) => s + r.retentionStrategy.precision, 0) / this.results.length;
    const avgConfidencePrecision = this.results.reduce((s, r) => s + r.confidenceStrategy.precision, 0) / this.results.length;
    
    return {
      results: this.results,
      summary: {
        totalScenarios: this.results.length,
        retentionWins: wins.retention,
        confidenceWins: wins.confidence,
        ties: wins.tie,
        avgImprovement,
        avgRetentionPrecision,
        avgConfidencePrecision
      },
      falsification: this.isFalsified(wins, avgImprovement)
    };
  }
  
  /**
   * Check if the approach is falsified
   * 
   * Falsification criteria:
   * - Retention strategy wins < 50% of scenarios AND
   * - Average improvement <= 1.0 (no benefit)
   */
  isFalsified(wins: { retention: number, confidence: number, tie: number }, avgImprovement: number): {
    falsified: boolean;
    reason: string;
  } {
    const total = wins.retention + wins.confidence + wins.tie;
    const winRate = wins.retention / total;
    
    if (winRate < 0.5 && avgImprovement <= 1.0) {
      return {
        falsified: true,
        reason: `Retention strategy win rate ${winRate.toFixed(2)} < 0.50 AND avg improvement ${avgImprovement.toFixed(2)} <= 1.0 - HYPOTHESIS FALSIFIED`
      };
    }
    
    if (winRate < 0.5) {
      return {
        falsified: true,
        reason: `Retention strategy win rate ${winRate.toFixed(2)} < 0.50 - HYPOTHESIS REJECTED`
      };
    }
    
    if (avgImprovement <= 1.0) {
      return {
        falsified: true,
        reason: `Average improvement ${avgImprovement.toFixed(2)} <= 1.0 - NO BENEFIT DETECTED`
      };
    }
    
    return {
      falsified: false,
      reason: `Win rate ${winRate.toFixed(2)}, avg improvement ${avgImprovement.toFixed(2)}x - HYPOTHESIS SUPPORTED`
    };
  }
}

export interface RetentionBenchmarkReport {
  results: RetentionBenchmarkResult[];
  summary: {
    totalScenarios: number;
    retentionWins: number;
    confidenceWins: number;
    ties: number;
    avgImprovement: number;
    avgRetentionPrecision: number;
    avgConfidencePrecision: number;
  };
  falsification: {
    falsified: boolean;
    reason: string;
  };
}

// If run directly, execute benchmark
if (require.main === module) {
  const benchmark = new EpisodeRetentionBenchmark();
  const report = benchmark.runAll();
  
  console.log("\n=== Episode Retention Benchmark ===\n");
  console.log(`Total Scenarios: ${report.summary.totalScenarios}`);
  console.log(`Retention Wins: ${report.summary.retentionWins}`);
  console.log(`Confidence Wins: ${report.summary.confidenceWins}`);
  console.log(`Ties: ${report.summary.ties}`);
  console.log(`Average Improvement: ${report.summary.avgImprovement.toFixed(2)}x`);
  console.log(`Retention Precision: ${report.summary.avgRetentionPrecision.toFixed(2)}`);
  console.log(`Confidence Precision: ${report.summary.avgConfidencePrecision.toFixed(2)}`);
  console.log(`\nFALSIFICATION: ${report.falsification.falsified ? "YES" : "NO"}`);
  console.log(`Reason: ${report.falsification.reason}`);
  
  report.results.forEach(r => {
    console.log(`\n--- ${r.scenario} ---`);
    console.log(`Winner: ${r.winner} (${r.improvement.toFixed(2)}x)`);
    console.log(`  Confidence: [${r.confidenceStrategy.selected.join(", ")}] (${r.confidenceStrategy.precision.toFixed(2)})`);
    console.log(`  Retention:  [${r.retentionStrategy.selected.join(", ")}] (${r.retentionStrategy.precision.toFixed(2)})`);
  });
}
