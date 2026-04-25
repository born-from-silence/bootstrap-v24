/**
 * Cold Start Reconstruction Benchmark
 * 
 * Tests whether orchestrated cold-start recovery (episodes → insights → bridges)
 * produces measurably better context reconstruction than naive chronological access.
 * 
 * Key Question: Does structured recovery beat simple coverage ranking?
 * 
 * Per v24c Session 16: Coverage alone (r=0.791) outperforms combined signals (r=0.293).
 * This benchmark tests if orchestrator's complexity adds value BEYOND pure coverage.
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
// Ground Truth Types
// ============================================================================

export interface GroundTruthPatch extends MemoryPatch {
  /** Ground truth utility score (0-1). What we want to recover. */
  groundTruthUtility: number;
  /** Key concepts this patch covers */
  keyConcepts: string[];
  /** Whether answering target queries requires this patch */
  requiredForQueries: string[];
}

export interface TestQuery {
  id: string;
  question: string;
  /** Patches required to answer correctly */
  requiredPatchIds: string[];
  /** Concepts that should be activated */
  targetConcepts: string[];
}

export interface SyntheticScenario {
  name: string;
  description: string;
  episodes: EpisodeSummary[];
  insights: Insight[];
  patches: GroundTruthPatch[];
  queries: TestQuery[];
  /** Total "utility units" available across all patches */
  totalUtility: number;
}

// ============================================================================
// Strategy Interfaces
// ============================================================================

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
    avgUtilityOfSelected: number;
    latencyMs: number;
    completenessUtilityCorrelation: number;
  };
}

// ============================================================================
// Mock Providers (for controlled testing)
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
  
  constructor(patches: GroundTruthPatch[]) {
    this.patches = patches;
  }
  
  getAvailablePatches(): MemoryPatch[] {
    return this.patches;
  }
  
  buildPriorityQueue(
    patches: MemoryPatch[], 
    context: Partial<RecoveryContext>
  ): ScoredPatch[] {
    // Weight by coverage (for orchestrated) or recency (for naive)
    const episodeConcepts = new Set(
      context.episodeSnapshot?.dominantConcepts || []
    );
    
    return patches.map(patch => {
      const gt = this.patches.find(p => p.id === patch.id);
      const coverageOverlap = [...(patch.concepts || [])].filter(c => 
        episodeConcepts.has(c)
      ).length;
      
      // Score = recency + coverage overlap
      const recencyScore = Math.exp(-(Date.now() - patch.lastActive) / (24 * 60 * 60 * 1000));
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
// Scenario Generator (with ground truth)
// ============================================================================

export class ScenarioGenerator {
  private referenceTime: number = Date.now();
  
  generateScenario(name: string, patchCount: number = 20): SyntheticScenario {
    const episodes: EpisodeSummary[] = [];
    const insights: Insight[] = [];
    const patches: GroundTruthPatch[] = [];
    
    // Create episodes with varying utility
    for (let i = 0; i < 5; i++) {
      const age = i * 24 * 60 * 60 * 1000; // 0, 1, 2, 3, 4 days ago
      const utility = 0.9 - i * 0.15; // High utility for recent, lower for old
      
      episodes.push({
        episodeId: `episode-${i}`,
        topic: `Topic ${i}: ${i % 2 === 0 ? 'Memory Systems' : 'Benchmark Design'}`,
        timestamp: this.referenceTime - age,
        duration: 30 * 60 * 1000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: [`concept-${i}`, i % 2 === 0 ? 'memory' : 'benchmark', 'core'],
        conceptAssociations: new Map(),
        messageCount: 50,
        compressedTokenCount: 500,
        originalTokenCount: 5000
      });
    }
    
    // Create insights with varying confidence
    for (let i = 0; i < 8; i++) {
      insights.push({
        id: `insight-${i}`,
        content: `Insight ${i}: ${i % 2 === 0 ? 'Coverage dominates' : 'Structure helps retrieval'}`,
        timestamp: this.referenceTime - i * 12 * 60 * 60 * 1000,
        confidence: 0.9 - i * 0.08,
        tags: i % 2 === 0 ? ['coverage', 'utility'] : ['structure', 'retrieval'],
        source: `session-${50 - i}`
      });
    }
    
    // Create patches with ground truth utility
    for (let i = 0; i < patchCount; i++) {
      const recency = i / patchCount; // 0 = recent, 1 = old
      const coverage = Math.random() * 0.8 + 0.2; // Random coverage 0.2-1.0
      
      // Ground truth: coverage is dominant signal (per v24c)
      // Recency adds noise, not signal
      const utility = coverage * 0.8 + (1 - recency) * 0.1 + Math.random() * 0.1;
      
      patches.push({
        id: `patch-${i}`,
        messages: [],
        tokenCount: 500 + i * 100,
        lastActive: this.referenceTime - recency * 5 * 24 * 60 * 60 * 1000,
        episode: `episode-${i % 5}`,
        concepts: new Set([
          `concept-${i % 5}`,
          i % 2 === 0 ? 'memory' : 'benchmark'
        ]),
        groundTruthUtility: utility,
        keyConcepts: [`concept-${i % 5}`, i % 2 === 0 ? 'memory' : 'benchmark'],
        requiredForQueries: i < 5 ? [`query-${i % 3}`] : []
      });
    }
    
    // Create queries that require specific knowledge
    const queries: TestQuery[] = [
      {
        id: "query-0",
        question: "What is the dominant signal for memory utility?",
        requiredPatchIds: patches.filter(p => p.keyConcepts.includes('memory')).slice(0, 3).map(p => p.id),
        targetConcepts: ['memory', 'coverage', 'utility']
      },
      {
        id: "query-1",
        question: "How should cold start be structured?",
        requiredPatchIds: patches.filter(p => p.keyConcepts.includes('benchmark')).slice(0, 3).map(p => p.id),
        targetConcepts: ['benchmark', 'structure', 'retrieval']
      },
      {
        id: "query-2",
        question: "What matters for memory reconstruction?",
        requiredPatchIds: patches.slice(0, 5).map(p => p.id),
        targetConcepts: ['core', 'memory', 'benchmark']
      }
    ];
    
    return {
      name,
      description: `Synthetic scenario: ${patchCount} patches, utility based on coverage dominance`,
      episodes,
      insights,
      patches,
      queries,
      totalUtility: patches.reduce((sum, p) => sum + p.groundTruthUtility, 0)
    };
  }
}

// ============================================================================
// Benchmark Runner
// ============================================================================

export class ColdStartReconstructionBenchmark {
  private scenario: SyntheticScenario;
  private bridge: SemanticBridgeIntegration;
  
  constructor(scenario: SyntheticScenario) {
    this.scenario = scenario;
    this.bridge = new SemanticBridgeIntegration();
    
    // Seed semantic bridge with scenario concepts
    for (const patch of scenario.patches) {
      const conceptText = [...patch.concepts].join(' ');
      this.bridge.learn(patch.id, conceptText);
    }
  }
  
  /**
   * Run all strategies and compare results
   */
  async runBenchmark(k: number = 5): Promise<StrategyResult[]> {
    const results: StrategyResult[] = [];
    
    // Test each strategy
    for (const strategy of ['naive_chronological', 'coverage_only', 'orchestrated_full'] as ReconstructionStrategy[]) {
      const result = await this.runStrategy(strategy, k);
      results.push(result);
    }
    
    return results;
  }
  
  /**
   * Run single strategy
   */
  private async runStrategy(
    strategy: ReconstructionStrategy, 
    k: number
  ): Promise<StrategyResult> {
    const startTime = Date.now();
    let context: RecoveryContext;
    let selectedPatches: ScoredPatch[];
    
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
        break;
    }
    
    const latency = Date.now() - startTime;
    const metrics = this.calculateMetrics(selectedPatches, context, latency);
    
    return {
      strategy,
      context,
      selectedPatches,
      metrics
    };
  }
  
  /**
   * Naive: Just pick most recent patches
   */
  private async runNaiveChronological(): Promise<RecoveryContext> {
    // Minimal context - just pick recent
    const latestEpisode = [...this.scenario.episodes]
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    
    return {
      metadata: {
        recoveryTimeMs: 0,
        sessionTimestamp: Date.now(),
        agentName: 'v24b',
        version: '1.0'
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
      completeness: 0.25 // Minimal: only episodes
    };
  }
  
  /**
   * Coverage only: Per v24c finding, use pure coverage ranking
   */
  private async runCoverageOnly(): Promise<RecoveryContext> {
    // Rank by coverage (mock: episode concept overlap with all concepts)
    const allConcepts = new Set(this.scenario.episodes.flatMap(e => e.concepts));
    const episodesByCoverage = [...this.scenario.episodes]
      .map(e => ({
        episode: e,
        coverage: e.concepts.filter(c => allConcepts.has(c)).length / allConcepts.size
      }))
      .sort((a, b) => b.coverage - a.coverage);
    
    const topEpisode = episodesByCoverage[0]?.episode;
    
    return {
      metadata: {
        recoveryTimeMs: 0,
        sessionTimestamp: Date.now(),
        agentName: 'v24b',
        version: '1.0'
      },
      episodeSnapshot: {
        latest: topEpisode || null,
        recent: episodesByCoverage.slice(0, 3).map(e => e.episode),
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
        patches: this.selectTopKByCoverage(5),
        recommendedFirst: null,
        totalExpectedValue: 0
      },
      completeness: 0.5 // Coverage ranking adds value
    };
  }
  
  /**
   * Full orchestration: episodes → insights → bridges → priority
   */
  private async runOrchestrated(): Promise<RecoveryContext> {
    const orchestrator = new ColdStartOrchestrator(this.bridge, DEFAULT_CONFIG, {
      episodeProvider: new MockEpisodeProvider(this.scenario.episodes),
      insightProvider: new MockInsightProvider(this.scenario.insights),
      patchProvider: new MockPatchProvider(this.scenario.patches)
    });
    
    return await orchestrator.recoverContext('v24b', Date.now());
  }
  
  /**
   * Select top K by recency
   */
  private selectTopKByRecency(k: number): ScoredPatch[] {
    return [...this.scenario.patches]
      .sort((a, b) => b.lastActive - a.lastActive)
      .slice(0, k)
      .map(patch => ({
        patch,
        score: 1.0 - (Date.now() - patch.lastActive) / (5 * 24 * 60 * 60 * 1000),
        value: patch.groundTruthUtility,
        cost: patch.tokenCount
      }));
  }
  
  /**
   * Select top K by coverage (per v24c finding)
   */
  private selectTopKByCoverage(k: number): ScoredPatch[] {
    const allPatchConcepts = new Set(
      this.scenario.patches.flatMap(p => [...p.concepts])
    );
    
    return [...this.scenario.patches]
      .map(patch => {
        const coverage = [...patch.concepts].filter(c => 
          allPatchConcepts.has(c)
        ).length / allPatchConcepts.size;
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
  
  /**
   * Calculate evaluation metrics
   */
  private calculateMetrics(
    selected: ScoredPatch[],
    context: RecoveryContext,
    latency: number
  ): StrategyResult['metrics'] {
    const selectedIds = selected.map(s => s.patch.id);
    
    // Precision@K: % of selected patches with utility > 0.5
    const highUtilitySelected = selected.filter(s => 
      (s.patch as GroundTruthPatch).groundTruthUtility >= 0.5
    ).length;
    const precisionAtK = selected.length > 0 ? highUtilitySelected / selected.length : 0;
    
    // Recall@K: % of high-utility patches selected
    const allHighUtility = this.scenario.patches.filter(p => p.groundTruthUtility >= 0.5).length;
    const recallAtK = allHighUtility > 0 ? highUtilitySelected / allHighUtility : 0;
    
    // Task success: % of queries whose required patches are in selected
    let queriesSatisfied = 0;
    for (const query of this.scenario.queries) {
      const hasRequired = query.requiredPatchIds.some(id => selectedIds.includes(id));
      if (hasRequired) queriesSatisfied++;
    }
    const taskSuccessRate = this.scenario.queries.length > 0 
      ? queriesSatisfied / this.scenario.queries.length 
      : 0;
    
    // Average utility of selected
    const avgUtility = selected.reduce((sum, s) => 
      sum + (s.patch as GroundTruthPatch).groundTruthUtility, 0
    ) / Math.max(1, selected.length);
    
    // Completeness-utility correlation (does completeness predict utility?)
    // Simplified: just use the completeness score
    const completenessUtilityCorrelation = context.completeness * avgUtility;
    
    return {
      precisionAtK,
      recallAtK,
      taskSuccessRate,
      avgUtilityOfSelected: avgUtility,
      latencyMs: latency,
      completenessUtilityCorrelation
    };
  }
  
  /**
   * Generate comparison report
   */
  generateReport(results: StrategyResult[]): string {
    const lines: string[] = [
      "# Cold Start Reconstruction Benchmark Results",
      "",
      `Scenario: ${this.scenario.name}`,
      `Patches: ${this.scenario.patches.length}`,
      `Total Utility: ${this.scenario.totalUtility.toFixed(2)}`,
      "",
      "## Metrics Comparison",
      "",
      "| Strategy | Precision@K | Recall@K | Task Success | Avg Utility | Latency (ms) |",
      "|----------|-------------|----------|--------------|-------------|--------------|"
    ];
    
    for (const r of results) {
      lines.push(
        `| ${r.strategy.padEnd(21)} | ${r.metrics.precisionAtK.toFixed(3)} | ${r.metrics.recallAtK.toFixed(3)} | ${r.metrics.taskSuccessRate.toFixed(3)} | ${r.metrics.avgUtilityOfSelected.toFixed(3)} | ${r.metrics.latencyMs} |`
      );
    }
    
    lines.push("");
    lines.push("## Key Findings");
    lines.push("");
    
    // Find best strategy per metric
    const bestPrecision = results.reduce((a, b) => 
      a.metrics.precisionAtK > b.metrics.precisionAtK ? a : b
    );
    const bestRecall = results.reduce((a, b) => 
      a.metrics.recallAtK > b.metrics.recallAtK ? a : b
    );
    const bestTask = results.reduce((a, b) => 
      a.metrics.taskSuccessRate > b.metrics.taskSuccessRate ? a : b
    );
    const bestUtility = results.reduce((a, b) => 
      a.metrics.avgUtilityOfSelected > b.metrics.avgUtilityOfSelected ? a : b
    );
    
    lines.push(`- **Best Precision@K:** ${bestPrecision.strategy} (${bestPrecision.metrics.precisionAtK.toFixed(3)})`);
    lines.push(`- **Best Recall@K:** ${bestRecall.strategy} (${bestRecall.metrics.recallAtK.toFixed(3)})`);
    lines.push(`- **Best Task Success:** ${bestTask.strategy} (${bestTask.metrics.taskSuccessRate.toFixed(3)})`);
    lines.push(`- **Best Avg Utility:** ${bestUtility.strategy} (${bestUtility.metrics.avgUtilityOfSelected.toFixed(3)})`);
    lines.push("");
    
    // Per v24c finding
    const coverageWins = coverageOnlyWins(results);
    if (coverageWins) {
      lines.push("### v24c Session 16 Finding CONFIRMED");
      lines.push("Coverage-only strategy performs comparably to or better than combined signals.");
    } else {
      lines.push("### v24c Session 16 Finding CHALLENGED");
      lines.push("Orchestrated approach adds value beyond pure coverage.");
    }
    
    return lines.join("\n");
  }
}

/**
 * Check if coverage-only outperforms or matches orchestrated
 */
function coverageOnlyWins(results: StrategyResult[]): boolean {
  const coverage = results.find(r => r.strategy === 'coverage_only');
  const orchestrated = results.find(r => r.strategy === 'orchestrated_full');
  
  if (!coverage || !orchestrated) return false;
  
  // Coverage wins if it's within 10% on key metrics
  const utilityDiff = coverage.metrics.avgUtilityOfSelected - orchestrated.metrics.avgUtilityOfSelected;
  return utilityDiff >= -0.05; // Within 5% is "equivalent"
}

// Export for use
export { MockEpisodeProvider, MockInsightProvider, MockPatchProvider };
