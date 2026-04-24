/**
 * Graph-Confidence Selection Strategy Benchmark
 *
 * Compares four cold-start selection strategies:
 * - CONFIDENCE: Episode confidence only
 * - CONNECTIVITY: Session connectivity only
 * - COMBINED: Confidence × Connectivity
 * - RECENCY: Timestamp ordering only
 *
 * Metric: Selection Score = confidence × (1 if relevant, else 0)
 */

import { SessionGraph } from "../core/session-graph.js";
import { SessionConfidenceStore } from "../core/session-confidence-store.js";
import { GraphConfidenceIntegration } from "../core/graph-confidence-integration.js";
import type { EpisodeSummary } from "../core/episode-summarizer.js";

interface BenchmarkConfig {
  strategyCount: number;
  episodesPerStrategy: number;
  sessionsPerStrategy: number;
}

interface BenchmarkResult {
  strategy: string;
  precisionAt5: number;
  avgConfidence: number;
  avgConnectivity: number;
  selectionEfficiency: number;
}

interface TestSession {
  id: string;
  confidence: number;
  connectivity: number;
  timestamp: number;
}

/**
 * Benchmark comparing selection strategies
 */
export class GraphConfidenceBenchmark {
  private config: BenchmarkConfig;
  private baseDir: string;

  constructor(
    baseDir: string = process.env.HOME || "/home/v24d",
    config: Partial<BenchmarkConfig> = {}
  ) {
    this.baseDir = baseDir;
    this.config = {
      strategyCount: 4,
      episodesPerStrategy: 5,
      sessionsPerStrategy: 3,
      ...config,
    };
  }

  /**
   * Run full benchmark comparing all four strategies
   */
  async runBenchmark(): Promise<Map<string, BenchmarkResult>> {
    const results = new Map<string, BenchmarkResult>();
    
    // Test data: Sessions with varying confidence/connectivity profiles
    const testProfiles: TestSession[] = [
      // High confidence, high connectivity
      { id: "hh1", confidence: 0.9, connectivity: 4, timestamp: Date.now() - 10000 },
      { id: "hh2", confidence: 0.85, connectivity: 3, timestamp: Date.now() - 9000 },
      { id: "hh3", confidence: 0.8, connectivity: 3, timestamp: Date.now() - 8000 },
      
      // High confidence, low connectivity
      { id: "hl1", confidence: 0.9, connectivity: 1, timestamp: Date.now() - 7000 },
      { id: "hl2", confidence: 0.85, connectivity: 0, timestamp: Date.now() - 6000 },
      { id: "hl3", confidence: 0.8, connectivity: 1, timestamp: Date.now() - 5000 },
      
      // Low confidence, high connectivity
      { id: "lh1", confidence: 0.4, connectivity: 4, timestamp: Date.now() - 4000 },
      { id: "lh2", confidence: 0.35, connectivity: 3, timestamp: Date.now() - 3000 },
      { id: "lh3", confidence: 0.3, connectivity: 3, timestamp: Date.now() - 2000 },
      
      // Low confidence, low connectivity
      { id: "ll1", confidence: 0.4, connectivity: 1, timestamp: Date.now() - 1000 },
      { id: "ll2", confidence: 0.35, connectivity: 0, timestamp: Date.now() },
      { id: "ll3", confidence: 0.3, connectivity: 1, timestamp: Date.now() + 1000 },
    ];

    // Run each strategy
    const strategies: ("confidence" | "connectivity" | "combined" | "recency")[] = [
      "confidence",
      "connectivity",
      "combined",
      "recency",
    ];

    for (const strategy of strategies) {
      const result = await this.testStrategy(strategy, testProfiles);
      results.set(strategy, result);
    }

    return results;
  }

  /**
   * Test a specific selection strategy
   */
  private async testStrategy(
    strategy: "confidence" | "connectivity" | "combined" | "recency",
    profiles: TestSession[]
  ): Promise<BenchmarkResult> {
    // Setup
    const graph = new SessionGraph(this.baseDir);
    await graph.init();
    
    const store = new SessionConfidenceStore(this.baseDir);
    const integration = new GraphConfidenceIntegration(graph, store);

    // Create test data
    for (const profile of profiles) {
      await graph.addSession({
        id: profile.id,
        timestamp: profile.timestamp,
        summary: `Session ${profile.id}`,
        tags: ["benchmark"],
        goals: ["test"],
        completion: 1.0,
      });

      // Add connectivity edges
      for (let i = 0; i < profile.connectivity; i++) {
        await graph.linkSessions(
          profile.id,
          `conn_${i}`,
          0.8,
          i % 2 === 0 ? "thematic" : "goal"
        );
      }

      // Create episode with target confidence
      const episode: EpisodeSummary = {
        episodeId: `ep_${profile.id}`,
        topic: "Benchmark Test",
        timestamp: profile.timestamp,
        duration: 1000,
        decisions: [{ text: "Decision", importance: profile.confidence }],
        constraints: [],
        insights: [{ text: "Insight", novelty: profile.confidence }],
        concepts: ["test"],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 150,
        averageConfidence: profile.confidence,
      };

      store.recordSession(profile.id, [episode]);
    }

    // Select using strategy
    const selected = await integration.selectEpisodes(strategy, 5);

    // Calculate metrics
    const selectedIds = selected.map(s => s.episodeId);
    
    // Get profile data for selected sessions
    const selectedProfiles = profiles.filter(p => 
      selectedIds.includes(`ep_${p.id}`)
    );

    // Precision@5: How many high-confidence ( >= 0.6 ) selected
    const highConfidenceCount = selectedProfiles.filter(p => p.confidence >= 0.6).length;
    const precisionAt5 = highConfidenceCount / 5;

    // Average metrics
    const avgConfidence = selectedProfiles.length > 0
      ? selectedProfiles.reduce((sum, p) => sum + p.confidence, 0) / selectedProfiles.length
      : 0;
    
    const avgConnectivity = selectedProfiles.length > 0
      ? selectedProfiles.reduce((sum, p) => sum + p.connectivity, 0) / selectedProfiles.length
      : 0;

    // Selection efficiency: How well does strategy select optimal sessions?
    // Optimal = sessions with both high confidence and high connectivity
    const optimalSessions = profiles.filter(p => p.confidence >= 0.8 && p.connectivity >= 3);
    const selectedOptimal = selectedProfiles.filter(s => 
      s.confidence >= 0.8 && s.connectivity >= 3
    ).length;
    const selectionEfficiency = optimalSessions.length > 0
      ? selectedOptimal / Math.min(5, optimalSessions.length)
      : 0;

    return {
      strategy: strategy.toUpperCase(),
      precisionAt5,
      avgConfidence,
      avgConnectivity,
      selectionEfficiency,
    };
  }

  /**
   * Print benchmark results
   */
  printResults(results: Map<string, BenchmarkResult>): void {
    console.log("\n=== GRAPH-CONFIDENCE SELECTION BENCHMARK ===\n");
    
    console.log("Strategy        | Precision@5 | Avg Conf | Avg Conn | Efficiency");
    console.log("-".repeat(73));
    
    for (const [name, result] of results) {
      console.log(
        `${result.strategy.padEnd(15)} | ` +
        `${result.precisionAt5.toFixed(2).padStart(11)} | ` +
        `${result.avgConfidence.toFixed(2).padStart(8)} | ` +
        `${result.avgConnectivity.toFixed(1).padStart(8)} | ` +
        `${result.selectionEfficiency.toFixed(2).padStart(10)}`
      );
    }

    // Determine winner
    const entries = Array.from(results.values());
    const winner = entries.reduce((best, curr) =>
      curr.selectionEfficiency > best.selectionEfficiency ? curr : best
    );
    
    console.log("\n" + "=".repeat(73));
    console.log(`WINNER: ${winner.strategy}`);
    console.log(`Selection Efficiency: ${winner.selectionEfficiency.toFixed(2)}`);
    console.log("=".repeat(73));
  }
}

export default GraphConfidenceBenchmark;
