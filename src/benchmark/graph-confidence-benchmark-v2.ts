import { SessionGraph } from "../core/session-graph.js";
import { SessionConfidenceStore } from "../core/session-confidence-store.js";
import { GraphConfidenceIntegration } from "../core/graph-confidence-integration.js";
import type { EpisodeSummary } from "../core/episode-summarizer.js";

interface FairBenchmarkConfig {
  strategyCount: number;
  episodesPerStrategy: number;
  sessionsPerStrategy: number;
}

interface FairBenchmarkResult {
  strategy: string;
  precisionAt5: number;
  coverageOfOptimal: number;
  paretoCount: number;
  alignmentScore: number;
}

interface TestSession {
  id: string;
  confidence: number;
  connectivity: number;
  timestamp: number;
}

export class FairGraphConfidenceBenchmark {
  private config: FairBenchmarkConfig;
  private baseDir: string;

  constructor(
    baseDir: string = process.env.HOME || "/home/v24d",
    config: Partial<FairBenchmarkConfig> = {}
  ) {
    this.baseDir = baseDir;
    this.config = {
      strategyCount: 4,
      episodesPerStrategy: 5,
      sessionsPerStrategy: 3,
      ...config,
    };
  }

  async runBenchmark(): Promise<Map<string, FairBenchmarkResult>> {
    const results = new Map<string, FairBenchmarkResult>();

    const testProfiles: TestSession[] = [
      { id: "hh1", confidence: 0.9, connectivity: 4, timestamp: Date.now() - 10000 },
      { id: "hh2", confidence: 0.85, connectivity: 3, timestamp: Date.now() - 9000 },
      { id: "hh3", confidence: 0.8, connectivity: 3, timestamp: Date.now() - 8000 },
      { id: "hl1", confidence: 0.9, connectivity: 1, timestamp: Date.now() - 7000 },
      { id: "hl2", confidence: 0.85, connectivity: 0, timestamp: Date.now() - 6000 },
      { id: "hl3", confidence: 0.8, connectivity: 1, timestamp: Date.now() - 5000 },
      { id: "lh1", confidence: 0.4, connectivity: 4, timestamp: Date.now() - 4000 },
      { id: "lh2", confidence: 0.35, connectivity: 3, timestamp: Date.now() - 3000 },
      { id: "lh3", confidence: 0.3, connectivity: 3, timestamp: Date.now() - 2000 },
      { id: "ll1", confidence: 0.4, connectivity: 1, timestamp: Date.now() - 1000 },
      { id: "ll2", confidence: 0.35, connectivity: 0, timestamp: Date.now() },
      { id: "ll3", confidence: 0.3, connectivity: 1, timestamp: Date.now() + 1000 },
    ];

    const optimalSessions = testProfiles
      .filter(p => p.confidence >= 0.8 && p.connectivity >= 3)
      .map(p => p.id);

    const strategies: ("confidence" | "connectivity" | "combined" | "recency")[] = [
      "confidence", "connectivity", "combined", "recency",
    ];

    for (const strategy of strategies) {
      const result = await this.testStrategy(strategy, testProfiles, optimalSessions);
      results.set(strategy, result);
    }

    return results;
  }

  private async testStrategy(
    strategy: "confidence" | "connectivity" | "combined" | "recency",
    profiles: TestSession[],
    optimalSessions: string[]
  ): Promise<FairBenchmarkResult> {
    const graph = new SessionGraph(this.baseDir);
    await graph.init();
    const store = new SessionConfidenceStore(this.baseDir);
    const integration = new GraphConfidenceIntegration(graph, store);

    for (const profile of profiles) {
      await graph.addSession({
        id: profile.id,
        timestamp: profile.timestamp,
        summary: `Session ${profile.id}`,
        tags: ["benchmark"],
        goals: ["test"],
        completion: 1.0,
      });

      for (let i = 0; i < profile.connectivity; i++) {
        const targetIdx = (profiles.indexOf(profile) + i + 1) % profiles.length;
        await graph.linkSessions(profile.id, profiles[targetIdx].id, 0.8, i % 2 === 0 ? "thematic" : "goal");
      }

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

    const selected = await integration.selectEpisodes(strategy, 5);
    const selectedIds = selected.map(s => s.sessionId);
    const selectedProfiles = profiles.filter(p => selectedIds.includes(p.id));

    // PRECISION (strategy-specific)
    let precisionAt5 = 0;
    switch (strategy) {
      case "confidence": {
        const highConfCount = selectedProfiles.filter(p => p.confidence >= 0.6).length;
        precisionAt5 = highConfCount / 5;
        break;
      }
      case "connectivity": {
        const highConnCount = selectedProfiles.filter(p => p.connectivity >= 3).length;
        precisionAt5 = highConnCount / 5;
        break;
      }
      case "recency": {
        const sortedByTime = [...profiles].sort((a, b) => b.timestamp - a.timestamp);
        const top5Recent = sortedByTime.slice(0, 5).map(p => p.id);
        const recentCount = selectedIds.filter(id => top5Recent.includes(id)).length;
        precisionAt5 = recentCount / 5;
        break;
      }
      case "combined": {
        const pareto = selectedProfiles.filter(p => p.confidence >= 0.6 || p.connectivity >= 3).length;
        precisionAt5 = pareto / 5;
        break;
      }
    }

    // COVERAGE
    const capturedOptimal = selectedIds.filter(id => optimalSessions.includes(id)).length;
    const coverageOfOptimal = optimalSessions.length > 0 ? capturedOptimal / optimalSessions.length : 0;

    // PARETO (sessions with BOTH high conf AND high conn)
    const paretoCount = selectedProfiles.filter(p => p.confidence >= 0.8 && p.connectivity >= 3).length;

    // ALIGNMENT
    let alignmentScore = 0;
    switch (strategy) {
      case "confidence": {
        const avgConf = selectedProfiles.reduce((sum, p) => sum + p.confidence, 0) / selectedProfiles.length;
        alignmentScore = avgConf;
        break;
      }
      case "connectivity": {
        const avgConn = selectedProfiles.reduce((sum, p) => sum + p.connectivity, 0) / selectedProfiles.length;
        alignmentScore = Math.min(avgConn / 4, 1.0);
        break;
      }
      case "recency": {
        const sortedByTime = [...profiles].sort((a, b) => b.timestamp - a.timestamp);
        const ranks = selectedIds.map(id => sortedByTime.findIndex(p => p.id === id));
        const avgRank = ranks.reduce((sum, r) => sum + r, 0) / ranks.length;
        alignmentScore = Math.max(0, 1 - (avgRank / profiles.length));
        break;
      }
      case "combined": {
        const confProd = selectedProfiles.reduce((sum, p) => sum + p.confidence, 0) / selectedProfiles.length;
        const connProd = selectedProfiles.reduce((sum, p) => sum + Math.min(p.connectivity / 4, 1), 0) / selectedProfiles.length;
        alignmentScore = (confProd + connProd) / 2;
        break;
      }
    }

    return {
      strategy: strategy.toUpperCase(),
      precisionAt5,
      coverageOfOptimal,
      paretoCount,
      alignmentScore,
    };
  }

  printResults(results: Map<string, FairBenchmarkResult>): void {
    console.log("\n=== FAIR GRAPH-CONFIDENCE BENCHMARK ===\n");
    console.log("Strategy | Precision@5 | Coverage | Pareto | Alignment");
    console.log("-".repeat(65));
    
    for (const [name, result] of results) {
      console.log(
        `${result.strategy.padEnd(15)} | ` +
        `${result.precisionAt5.toFixed(2).padStart(11)} | ` +
        `${result.coverageOfOptimal.toFixed(2).padStart(8)} | ` +
        `${result.paretoCount.toString().padStart(6)} | ` +
        `${result.alignmentScore.toFixed(2).padStart(9)}`
      );
    }

    console.log("\n" + "=".repeat(65));
    console.log("FAIR COMPARISON: Each strategy judged by its own objective");
    console.log("=".repeat(65));
    
    const entries = Array.from(results.values());
    
    const bestAligned = entries.reduce((best, curr) => curr.alignmentScore > best.alignmentScore ? curr : best);
    console.log(`\nBest Strategy Alignment: ${bestAligned.strategy} (${bestAligned.alignmentScore.toFixed(2)})`);
    
    const bestCoverage = entries.reduce((best, curr) => curr.coverageOfOptimal > best.coverageOfOptimal ? curr : best);
    console.log(`Best Optimal Coverage: ${bestCoverage.strategy} (${bestCoverage.coverageOfOptimal.toFixed(2)})`);
    
    const bestPareto = entries.reduce((best, curr) => curr.paretoCount > best.paretoCount ? curr : best);
    console.log(`Most Pareto Sessions: ${bestPareto.strategy} (${bestPareto.paretoCount}/5)`);

    console.log("\n" + "=".repeat(65));
  }
}

export default FairGraphConfidenceBenchmark;
