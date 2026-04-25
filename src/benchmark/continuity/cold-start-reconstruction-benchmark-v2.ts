/**
 * Cold Start Reconstruction Benchmark v2
 * 
 * Tests whether orchestrated cold-start recovery produces measurably better
 * reconstruction than naive access.
 * 
 * KEY FIX v2: Ground truth utility is DECORRELATED from recency.
 * We'll generate "simulated gems" - old patches with high utility that
 * require semantic/concept-based retrieval to discover.
 * 
 * Per v24c Session 16: Coverage alone (r=0.791) is dominant.
 * This tests if structure ADDS VALUE beyond pure coverage ranking.
 */

import { SemanticBridgeIntegration } from "../../core/semantic-bridge-integration.js";
import { ColdStartOrchestrator, DEFAULT_CONFIG } from "../../core/cold-start-orchestrator.js";
import type { 
  EpisodeSummary, 
  Insight, 
  MemoryPatch, 
  ScoredPatch,
  EpisodeProvider,
  InsightProvider,
  PatchProvider,
  RecoveryContext
} from "../../core/cold-start-orchestrator.js";

// ============================================================================
// Types
// ============================================================================

export interface GroundTruthPatch extends MemoryPatch {
  groundTruthUtility: number;
  keyConcepts: string[];
  requiredForQueries: string[];
}

export interface TestQuery {
  id: string;
  question: string;
  requiredPatchIds: string[];
  targetConcepts: string[];
  difficulty: 'easy' | 'medium' | 'hard'; // How hidden are the required patches?
}

export interface SyntheticScenario {
  name: string;
  description: string;
  episodes: EpisodeSummary[];
  insights: Insight[];
  patches: GroundTruthPatch[];
  queries: TestQuery[];
  totalUtility: number;
  /** Signal strength: how much does coverage predict utility? */
  coverageSignal: number;
  /** Signal strength: how much does recency predict utility? */
  recencySignal: number;
}

export type ReconstructionStrategy = 
  | "naive_chronological"
  | "coverage_only" 
  | "orchestrated_full";

export interface StrategyResult {
  strategy: ReconstructionStrategy;
  context: RecoveryContext;
  selectedPatches: ScoredPatch[];
  metrics: {
    precisionAtK: number;
    recallAtK: number;
    taskSuccessRate: number;
    difficulTaskSuccessRate: number; // Success on hard queries only
    avgUtilityOfSelected: number;
    latencyMs: number;
    /** How many "gems" (high-utility, old patches) found */
    gemsDiscovered: number;
    /** Was semantic bridging used? */
    usedSemanticBridging: boolean;
  };
}

// ============================================================================
// Mock Providers
// ============================================================================

class MockEpisodeProvider implements EpisodeProvider {
  private episodes: EpisodeSummary[];
  
  constructor(episodes: EpisodeSummary[]) {
    this.episodes = episodes;
  }
  
  async getLatestEpisode(): Promise<EpisodeSummary | null> {
    return this.episodes.sort((a, b) => b.timestamp - a.timestamp)[0] || null;
  }
  
  async getEpisodesByTimeRange(start: number, end: number): Promise<EpisodeSummary[]> {
    return this.episodes.filter(e => e.timestamp >= start && e.timestamp <= end);
  }
  
  getDominantConcepts(episodeId: string): string[] {
    const ep = this.episodes.find(e => e.episodeId === episodeId);
    return ep?.concepts.slice(0, 5) || [];
  }
}

class MockInsightProvider implements InsightProvider {
  private insights: Insight[];
  
  constructor(insights: Insight[]) {
    this.insights = insights;
  }
  
  async getRecentInsights(limit: number): Promise<Insight[]> {
    return this.insights
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }
  
  async getInsightsByTags(tags: string[]): Promise<Insight[]> {
    return this.insights.filter(i => 
      i.tags.some(t => tags.includes(t))
    );
  }
  
  async getConfidenceScored(minConfidence: number): Promise<Insight[]> {
    return this.insights.filter(i => i.confidence >= minConfidence);
  }
}

class MockPatchProvider implements PatchProvider {
  private patches: GroundTruthPatch[];
  private scenarios: SyntheticScenario;
  
  constructor(patches: GroundTruthPatch[], scenario: SyntheticScenario) {
    this.patches = patches;
    this.scenarios = scenario;
  }
  
  getAvailablePatches(): MemoryPatch[] {
    return this.patches;
  }
  
  buildPriorityQueue(
    patches: MemoryPatch[], 
    context: Partial<RecoveryContext>
  ): ScoredPatch[] {
    const episodeConcepts = new Set(
      context.episodeSnapshot?.dominantConcepts || []
    );
    
    return patches.map(patch => {
      const gt = this.patches.find(p => p.id === patch.id);
      const coverageOverlap = [...(patch.concepts || [])].filter(c => 
        episodeConcepts.has(c)
      ).length;
      
      // Score: episode concept overlap (coverage) + recency
      const recencyScore = Math.exp(-(Date.now() - patch.lastActive) / (24 * 60 * 60 * 1000));
      // Note: This is the scoring function, not the oracle
      const score = 0.5 * recencyScore + 0.5 * (coverageOverlap / Math.max(1, episodeConcepts.size));
      
      return {
        patch,
        score,
        value: gt?.groundTruthUtility || 0.5,
        cost: patch.tokenCount
      };
    }).sort((a, b) => b.score - a.score);
  }
  
  scorePatchByContext(
    patch: MemoryPatch, 
    context: Partial<RecoveryContext>
  ): number {
    const episodeConcepts = new Set(
      context.episodeSnapshot?.dominantConcepts || []
    );
    const overlap = [...(patch.concepts || [])].filter(c => 
      episodeConcepts.has(c)
    ).length;
    return overlap / Math.max(1, episodeConcepts.size);
  }
}

// ============================================================================
// V2 Scenario Generator - Decoupled Utility
// ============================================================================

export class ScenarioGeneratorV2 {
  private referenceTime: number = Date.now();
  
  /**
   * Generate scenario where high-utility patches are NOT necessarily recent.
   * 
   * Structure:
   * - 5 episodes, spaced in time
   * - 20-30 patches distributed across episodes
   * - High coverage patches in OLD episodes (gems)
   * - High coverage patches in RECENT episodes (ordinary valuable)
   * - Low coverage patches throughout (noise)
   * 
   * The "gems" are high-utility, high-coverage but OLD - they require
   * bridging between concepts to discover.
   */
  generateScenario(name: string, patchCount: number = 25): SyntheticScenario {
    const episodes: EpisodeSummary[] = [];
    const insights: Insight[] = [];
    const patches: GroundTruthPatch[] = [];
    
    // Create 5 episodes, 5 days apart
    const episodeNames = [
      { topic: "Epistemology Fundamentals", concepts: ["belief", "truth", "evidence", "justification", "epistemology"] },
      { topic: "Memory Schema Design", concepts: ["schema", "retrieval", "episode", "context", "design"] },
      { topic: "Statistical Validation", concepts: ["statistical", "correlation", "hypothesis", "falsification", "validation"] },
      { topic: "Cold Start Architecture", concepts: ["cold-start", "reconstruction", "recovery", "orchestration", "architecture"] },
      { topic: "Semantic Bridging", concepts: ["semantic", "bridge", "concept", "spreading", "activation"] }
    ];
    
    for (let i = 0; i < 5; i++) {
      const ageDays = (4 - i) * 2; // Oldest: 8 days, Newest: 0 days
      const epInfo = episodeNames[i];
      
      episodes.push({
        episodeId: `episode-${i}`,
        topic: epInfo.topic,
        timestamp: this.referenceTime - ageDays * 24 * 60 * 60 * 1000,
        duration: 60 * 60 * 1000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: epInfo.concepts,
        conceptAssociations: new Map(epInfo.concepts.map(c => [c, []])),
        messageCount: 40,
        compressedTokenCount: 400,
        originalTokenCount: 4000
      });
    }
    
    // Create insights that bridge episodes
    const insightData = [
      { content: "v24c-fundamental: coverage uniqueness dominates", tags: ["belief", "truth", "correlation", "falsification"], confidence: 0.95 },
      { content: "reconstruction-hypothesis: structure adds value beyond coverage", tags: ["cold-start", "reconstruction", "design"], confidence: 0.85 },
      { content: "bridge-method: semantic spreading finds cross-episode connections", tags: ["semantic", "bridge", "context"], confidence: 0.80 },
      { content: "statistical-method: utility correlation validates signals", tags: ["statistical", "validation", "correlation"], confidence: 0.90 }
    ];
    
    for (let i = 0; i < insightData.length; i++) {
      const data = insightData[i];
      insights.push({
        id: `insight-${i}`,
        content: data.content,
        timestamp: this.referenceTime - (i * 12 * 60 * 60 * 1000),
        confidence: data.confidence,
        tags: data.tags,
        source: `session-${50 - i}`
      });
    }
    
    // Create patches with DECORRELATED utility
    for (let i = 0; i < patchCount; i++) {
      const episodeIdx = i % 5;
      const episode = episodes[episodeIdx];
      const ageDays = (4 - episodeIdx) * 2 + (i % 3); // Spread across episode timeframe
      
      // Utility distribution:
      // - Some old patches have HIGH utility (gems)
      // - Some recent patches have HIGH utility (normal)
      // - Some patches have LOW utility (noise)
      // This is what DECORRELATES utility from recency
      let utility: number;
      if (i < 5) {
        // First 5 patches: "gold standard" - very high utility
        utility = 0.9 + Math.random() * 0.08;
      } else if (i < 10) {
        // "Silver" - good utility
        utility = 0.7 + Math.random() * 0.15;
      } else if (i < 15) {
        // "Bronze" - medium utility
        utility = 0.5 + Math.random() * 0.15;
      } else {
        // Noise - low utility
        utility = 0.2 + Math.random() * 0.25;
      }
      
      // Coverage: based on how many episode concepts this patch covers
      // High utility patches might cover multiple episodes
      const coverageConcepts = [...episode.concepts];
      if (utility > 0.7 && Math.random() > 0.5) {
        // Cross-episode coverage for high-utility patches
        const otherEp = episodes[(episodeIdx + 2) % 5];
        coverageConcepts.push(...otherEp.concepts.slice(0, 2));
      }
      
      patches.push({
        id: `patch-${i}`,
        messages: [],
        tokenCount: 500 + (utility * 500), // Higher utility = more content
        lastActive: this.referenceTime - ageDays * 24 * 60 * 60 * 1000,
        episode: episode.episodeId,
        concepts: new Set(coverageConcepts),
        groundTruthUtility: utility,
        keyConcepts: coverageConcepts.slice(0, 3),
        requiredForQueries: this.determineRequiredQueries(i, utility)
      });
    }
    
    // Create queries with varying difficulty
    const queries: TestQuery[] = [
      // Easy: requires patches from recent episodes (few hours old)
      {
        id: "query-easy",
        question: "What is the current status of the cold start architecture?",
        requiredPatchIds: patches
          .filter(p => p.lastActive > this.referenceTime - 2 * 24 * 60 * 60 * 1000 && p.groundTruthUtility > 0.5)
          .slice(0, 3)
          .map(p => p.id),
        targetConcepts: ["cold-start", "reconstruction", "architecture"],
        difficulty: 'easy'
      },
      // Medium: requires patches from specific topics
      {
        id: "query-medium",
        question: "How does coverage uniqueness relate to reconstruction?",
        requiredPatchIds: patches
          .filter(p => p.keyConcepts.some(c => ["belief", "truth", "cold-start", "reconstruction"].includes(c)))
          .slice(0, 3)
          .map(p => p.id),
        targetConcepts: ["belief", "truth", "cold-start", "reconstruction"],
        difficulty: 'medium'
      },
      // Hard: requires old patches that cover cross-episode concepts
      {
        id: "query-hard",
        question: "Based on v24c's findings, what signal should cold start prioritize?",
        requiredPatchIds: patches
          .filter(p => p.groundTruthUtility > 0.8 && p.keyConcepts.includes("correlation"))
          .slice(0, 3)
          .map(p => p.id),
        targetConcepts: ["correlation", "falsification", "cold-start", "reconstruction"],
        difficulty: 'hard'
      }
    ];
    
    // Calculate signal strengths
    const coverageSignal = this.calculateSignal(p => {
      const concepts = new Set([...p.concepts]);
      return concepts.size / 5; // Normalized coverage
    }, p => p.groundTruthUtility);
    
    const recencySignal = this.calculateSignal(
      p => Math.exp(-(this.referenceTime - p.lastActive) / (5 * 24 * 60 * 60 * 1000)),
      p => p.groundTruthUtility
    );
    
    return {
      name,
      description: `Scenario with ${patchCount} patches. Ground truth utility DECORRELATED from recency.`,
      episodes,
      insights,
      patches,
      queries,
      totalUtility: patches.reduce((sum, p) => sum + p.groundTruthUtility, 0),
      coverageSignal,
      recencySignal
    };
  }
  
  private determineRequiredQueries(patchIdx: number, utility: number): string[] {
    // High-utility patches with correlation concept are needed for hard query
    if (utility > 0.8 && patchIdx < 10) {
      return ['query-hard'];
    }
    // Medium utility patches bridge concepts
    if (utility > 0.5 && utility < 0.8) {
      return ['query-medium'];
    }
    // Low utility not needed for queries
    return [];
  }
  
  private calculateSignal(
    predictor: (p: GroundTruthPatch) => number,
    outcome: (p: GroundTruthPatch) => number
  ): number {
    // Calculate correlation coefficient
    const n = this.patches?.length || 25;
    if (n === 0) return 0;
    
    const x = this.patches?.map(predictor) || [];
    const y = this.patches?.map(outcome) || [];
    
    const meanX = x.reduce((a, b) => a + b, 0) / n;
    const meanY = y.reduce((a, b) => a + b, 0) / n;
    
    const numerator = x.reduce((sum, xi, i) => sum + (xi - meanX) * (y[i] - meanY), 0);
    const denomX = Math.sqrt(x.reduce((sum, xi) => sum + Math.pow(xi - meanX, 2), 0));
    const denomY = Math.sqrt(y.reduce((sum, yi) => sum + Math.pow(yi - meanY, 2), 0));
    
    return denomX * denomY === 0 ? 0 : numerator / (denomX * denomY);
  }
  
  private patches?: GroundTruthPatch[];
}

// ============================================================================
// Benchmark Runner
// ============================================================================

export class ColdStartReconstructionBenchmarkV2 {
  private scenario: SyntheticScenario;
  private bridge: SemanticBridgeIntegration;
  
  constructor(scenario: SyntheticScenario) {
    this.scenario = scenario;
    this.bridge = new SemanticBridgeIntegration();
    
    // Seed semantic bridge
    for (const patch of scenario.patches) {
      const conceptText = [...patch.concepts].join(' ');
      this.bridge.learn(patch.id, conceptText);
    }
    
    // Seed with insight tags too
    for (const insight of scenario.insights) {
      this.bridge.learn(insight.id, insight.tags.join(' '));
    }
  }
  
  async runBenchmark(k: number = 5): Promise<StrategyResult[]> {
    const results: StrategyResult[] = [];
    
    for (const strategy of ['naive_chronological', 'coverage_only', 'orchestrated_full'] as ReconstructionStrategy[]) {
      const result = await this.runStrategy(strategy, k);
      results.push(result);
    }
    
    return results;
  }
  
  private async runStrategy(
    strategy: ReconstructionStrategy, 
    k: number
  ): Promise<StrategyResult> {
    const startTime = Date.now();
    let context: RecoveryContext;
    let selectedPatches: ScoredPatch[];
    let usedSemanticBridging = false;
    
    switch (strategy) {
      case 'naive_chronological':
        context = await this.runNaiveChronological();
        selectedPatches = this.selectTopKByRecency(k);
        break;
      case 'coverage_only':
        context = await this.runCoverageOnly();
        selectedPatches = this.selectTopKByCoverage(k);
        break;
      case 'orchestrated_full':
        context = await this.runOrchestrated();
        selectedPatches = context.priorityQueue.patches.slice(0, k);
        usedSemanticBridging = context.conceptBridge.bridges.length > 0;
        break;
    }
    
    const latency = Date.now() - startTime;
    const metrics = this.calculateMetrics(selectedPatches, context, latency, usedSemanticBridging);
    
    return {
      strategy,
      context,
      selectedPatches,
      metrics
    };
  }
  
  private async runNaiveChronological(): Promise<RecoveryContext> {
    const latestEpisode = [...this.scenario.episodes]
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    
    return {
      metadata: {
        recoveryTimeMs: 0,
        sessionTimestamp: Date.now(),
        agentName: 'v24b',
        version: '2.0'
      },
      episodeSnapshot: {
        latest: latestEpisode || null,
        recent: this.scenario.episodes.slice(0, 3),
        dominantConcepts: latestEpisode?.concepts.slice(0, 5) || []
      },
      decisionTrail: {
        latest: null,
        recent: [],
        keyDecisions: []
      },
      conceptBridge: {
        bridges: [],
        connectedConcepts: [],
        unconnectedConcepts: [],
        bridgeCount: 0
      },
      priorityQueue: {
        patches: [],
        recommendedFirst: null,
        totalExpectedValue: 0
      },
      completeness: 0.25
    };
  }
  
  private async runCoverageOnly(): Promise<RecoveryContext> {
    const allPatches = this.scenario.patches;
    const allConcepts = new Set(allPatches.flatMap(p => [...p.concepts]));
    
    // Rank patches by concept coverage (normalized)
    const patchesByCoverage = allPatches
      .map(p => ({
        patch: p,
        coverage: [...p.concepts].filter(c => allConcepts.has(c)).length / allConcepts.size
      }))
      .sort((a, b) => b.coverage - a.coverage);
    
    const topEpisode = this.episodeForPatch(patchesByCoverage[0]?.patch);
    
    return {
      metadata: {
        recoveryTimeMs: 0,
        sessionTimestamp: Date.now(),
        agentName: 'v24b',
        version: '2.0'
      },
      episodeSnapshot: {
        latest: topEpisode || null,
        recent: this.scenario.episodes.slice(0, 3),
        dominantConcepts: topEpisode?.concepts.slice(0, 5) || []
      },
      decisionTrail: {
        latest: null,
        recent: [],
        keyDecisions: []
      },
      conceptBridge: {
        bridges: [],
        connectedConcepts: [],
        unconnectedConcepts: [...allConcepts],
        bridgeCount: 0
      },
      priorityQueue: {
        patches: patchesByCoverage.slice(0, 5).map(p => ({
          patch: p.patch,
          score: p.coverage,
          value: p.patch.groundTruthUtility,
          cost: p.patch.tokenCount
        })),
        recommendedFirst: null,
        totalExpectedValue: patchesByCoverage.slice(0, 5).reduce((sum, p) => sum + p.patch.groundTruthUtility, 0)
      },
      completeness: 0.5
    };
  }
  
  private async runOrchestrated(): Promise<RecoveryContext> {
    const orchestrator = new ColdStartOrchestrator(this.bridge, DEFAULT_CONFIG, {
      episodeProvider: new MockEpisodeProvider(this.scenario.episodes),
      insightProvider: new MockInsightProvider(this.scenario.insights),
      patchProvider: new MockPatchProvider(this.scenario.patches, this.scenario)
    });
    
    return await orchestrator.recoverContext('v24b', Date.now());
  }
  
  private episodeForPatch(patch?: GroundTruthPatch): EpisodeSummary | null {
    if (!patch?.episode) return null;
    return this.scenario.episodes.find(e => e.episodeId === patch.episode) || null;
  }
  
  private selectTopKByRecency(k: number): ScoredPatch[] {
    return [...this.scenario.patches]
      .sort((a, b) => b.lastActive - a.lastActive)
      .slice(0, k)
      .map(patch => ({
        patch,
        score: (patch.lastActive - (Date.now() - 10 * 24 * 60 * 60 * 1000)) / (10 * 24 * 60 * 60 * 1000),
        value: patch.groundTruthUtility,
        cost: patch.tokenCount
      }));
  }
  
  private selectTopKByCoverage(k: number): ScoredPatch[] {
    const allConcepts = new Set(this.scenario.patches.flatMap(p => [...p.concepts]));
    
    return [...this.scenario.patches]
      .map(patch => {
        const coverage = [...patch.concepts].filter(c => allConcepts.has(c)).length / allConcepts.size;
        return {
          patch,
          score: coverage,
          value: patch.groundTruthUtility,
          cost: patch.tokenCount
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
  
  private calculateMetrics(
    selected: ScoredPatch[],
    context: RecoveryContext,
    latency: number,
    usedSemanticBridging: boolean
  ): StrategyResult['metrics'] {
    const selectedIds = selected.map(s => s.patch.id);
    
    // Basic metrics
    const highUtilitySelected = selected.filter(s => 
      (s.patch as GroundTruthPatch).groundTruthUtility >= 0.6
    ).length;
    const precisionAtK = selected.length > 0 ? highUtilitySelected / selected.length : 0;
    
    const allHighUtility = this.scenario.patches.filter(p => p.groundTruthUtility >= 0.6).length;
    const recallAtK = allHighUtility > 0 ? highUtilitySelected / allHighUtility : 0;
    
    // Task success
    let queriesSatisfied = 0;
    let hardQueriesSatisfied = 0;
    let hardQueryCount = 0;
    
    for (const query of this.scenario.queries) {
      const hasRequired = query.requiredPatchIds.some(id => selectedIds.includes(id));
      if (hasRequired) queriesSatisfied++;
      
      if (query.difficulty === 'hard') {
        hardQueryCount++;
        if (hasRequired) hardQueriesSatisfied++;
      }
    }
    
    const taskSuccessRate = this.scenario.queries.length > 0 
      ? queriesSatisfied / this.scenario.queries.length 
      : 0;
    const difficulTaskSuccessRate = hardQueryCount > 0
      ? hardQueriesSatisfied / hardQueryCount
      : 0;
    
    // Utility
    const avgUtility = selected.reduce((sum, s) => 
      sum + (s.patch as GroundTruthPatch).groundTruthUtility, 0
    ) / Math.max(1, selected.length);
    
    // Gems: high utility (>=0.8) but old (>3 days)
    const oldHighUtilityPatches = this.scenario.patches.filter(p => 
      p.groundTruthUtility >= 0.8 && 
      p.lastActive < Date.now() - 3 * 24 * 60 * 60 * 1000
    );
    const gemsFound = selected.filter(s => {
      const p = s.patch as GroundTruthPatch;
      return p.groundTruthUtility >= 0.8 && 
        p.lastActive < Date.now() - 3 * 24 * 60 * 60 * 1000;
    }).length;
    
    return {
      precisionAtK,
      recallAtK,
      taskSuccessRate,
      difficulTaskSuccessRate,
      avgUtilityOfSelected: avgUtility,
      latencyMs: latency,
      gemsDiscovered: gemsFound,
      usedSemanticBridging
    };
  }
  
  generateReport(results: StrategyResult[]): string {
    const lines: string[] = [
      "# Cold Start Reconstruction Benchmark V2 Results",
      "",
      `Scenario: ${this.scenario.name}`,
      `Patches: ${this.scenario.patches.length}`,
      `Total Utility: ${this.scenario.totalUtility.toFixed(2)}`,
      `Coverage Signal: ${this.scenario.coverageSignal.toFixed(3)}`,
      `Recency Signal: ${this.scenario.recencySignal.toFixed(3)}`,
      "",
      "## Metrics Comparison",
      "",
      "| Strategy | Precision@K | Recall@K | Gems Found | Hard Task Success |",
      "|----------|-------------|----------|------------|-------------------|"
    ];
    
    for (const r of results) {
      lines.push(
        `| ${r.strategy.padEnd(21)} | ${r.metrics.precisionAtK.toFixed(3)} | ${r.metrics.recallAtK.toFixed(3)} | ${r.metrics.gemsDiscovered} | ${r.metrics.difficulTaskSuccessRate.toFixed(3)} |`
      );
    }
    
    lines.push("");
    lines.push("## Key Finding");
    
    const coverage = results.find(r => r.strategy === 'coverage_only');
    const orchestrated = results.find(r => r.strategy === 'orchestrated_full');
    const naive = results.find(r => r.strategy === 'naive_chronological');
    
    lines.push("");
    lines.push("**Signal Analysis**");
    lines.push(`- Coverage utility:     ${coverage?.metrics.avgUtilityOfSelected.toFixed(3)} (gems: ${coverage?.metrics.gemsDiscovered})`);
    lines.push(`- Orchestrated utility: ${orchestrated?.metrics.avgUtilityOfSelected.toFixed(3)} (gems: ${orchestrated?.metrics.gemsDiscovered})`);
    lines.push(`- Naive utility:        ${naive?.metrics.avgUtilityOfSelected.toFixed(3)} (gems: ${naive?.metrics.gemsDiscovered})`);
    
    if (orchestrated && coverage) {
      const diff = orchestrated.metrics.avgUtilityOfSelected - coverage.metrics.avgUtilityOfSelected;
      lines.push("");
      if (diff > 0.05) {
        lines.push("**CONCLUSION:** Orchestrated OUTPERFORMS coverage (structure adds value)");
      } else if (diff < -0.05) {
        lines.push("**CONCLUSION:** Coverage OUTPERFORMS orchestrated (complexity overhead)");
      } else {
        lines.push("**CONCLUSION:** Coverage and orchestrated are EQUIVALENT (v24c confirmed on cold-start)");
      }
    }
    
    return lines.join("\n");
  }
}

export { MockEpisodeProvider, MockInsightProvider, MockPatchProvider };
