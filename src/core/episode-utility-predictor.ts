/**
 * Episode Reconstruction Utility Predictor
 * 
 * Predicts which episodes will contribute most to scenario reconstruction
 * before running the expensive spreading activation process.
 * 
 * Two modes of operation:
 * 1. PREDICTIVE: Fast heuristic-based scoring using structural properties
 * 2. ABLATION: Ground truth via O(n) reconstruction runs
 * 
 * This answers v24d's question: Which selection signals predict reconstruction utility?
 */

import type { EpisodeSummary, Decision, Insight } from './episode-summarizer.js';
import type { ReconstructedScenario } from './scenario-reconstructor.js';
import { ScenarioReconstructor } from './scenario-reconstructor.js';
import { SemanticBridgeIntegration } from './semantic-bridge-integration.js';

export interface EpisodeUtilityScore {
  episodeId: string;
  /** Predicted utility score (0-1, higher = more valuable for reconstruction) */
  predictedUtility: number;
  /** Ground truth ablation score (if computed) */
  ablationUtility?: number;
  /** Component scores that feed into prediction */
  components: {
    bridgePotential: number;      // 0-1, shared concepts with other episodes
    coverageUniqueness: number;  // 0-1, unique concept coverage
    activationQuality: number;   // 0-1, recency × confidence × decisions
    structuralPosition: number;  // 0-1, graph centrality
    semanticDensity: number;     // 0-1, concepts per message
  };
  /** What makes this episode special */
  reasoning: string[];
}

export interface UtilityPredictionConfig {
  /** Weight for bridge potential in combined score */
  bridgeWeight: number;
  /** Weight for coverage uniqueness */
  uniquenessWeight: number;
  /** Weight for activation quality */
  activationWeight: number;
  /** Weight for structural position */
  structuralWeight: number;
  /** Weight for semantic density */
  densityWeight: number;
  /** Time window for recency calculation (ms) */
  recencyWindow: number;
  /** Minimum concept overlap to count as a bridge */
  minBridgeOverlap: number;
}

export const DEFAULT_UTILITY_CONFIG: UtilityPredictionConfig = {
  bridgeWeight: 0.35,
  uniquenessWeight: 0.25,
  activationWeight: 0.25,
  structuralWeight: 0.10,
  densityWeight: 0.05,
  recencyWindow: 24 * 60 * 60 * 1000, // 24 hours
  minBridgeOverlap: 1,
};

/**
 * Episode Utility Predictor
 * 
 * Predicts how much each episode contributes to reconstruction quality.
 * Used by selection strategies to choose which episodes to retain.
 */
export class EpisodeUtilityPredictor {
  private config: UtilityPredictionConfig;
  private semanticBridge: SemanticBridgeIntegration;

  constructor(
    semanticBridge: SemanticBridgeIntegration,
    config: Partial<UtilityPredictionConfig> = {}
  ) {
    this.semanticBridge = semanticBridge;
    this.config = { ...DEFAULT_UTILITY_CONFIG, ...config };
  }

  /**
   * PREDICTIVE MODE (Fast)
   * 
   * Heuristic-based utility prediction using structural properties.
   * O(n) per episode, no full reconstruction needed.
   */
  scoreEpisodes(
    episodes: EpisodeSummary[],
    currentTime: number = Date.now()
  ): EpisodeUtilityScore[] {
    const graph = this.buildEpisodeGraph(episodes);
    
    return episodes.map(episode => {
      const components = this.calculateComponents(episode, episodes, graph, currentTime);
      const predictedUtility = this.computeCombinedScore(components);
      const reasoning = this.generateReasoning(episode, components, predictedUtility);

      return {
        episodeId: episode.episodeId,
        predictedUtility,
        components,
        reasoning,
      };
    });
  }

  /**
   * ABLATION MODE (Ground Truth)
   * 
   * Execute O(n) reconstructions to get exact contribution of each episode.
   * Use this to validate the predictive scorer on small episode sets.
   */
  async calculateAblationScores(
    reconstructor: ScenarioReconstructor,
    episodes: EpisodeSummary[],
    currentTime: number = Date.now()
  ): Promise<EpisodeUtilityScore[]> {
    // Full reconstruction with all episodes
    const fullScenario = reconstructor.reconstruct(episodes, currentTime);
    const fullQuality = fullScenario.coherence * 0.5 + fullScenario.coverage * 0.5;

    // Calculate contribution of each episode
    const ablationScores: Map<string, number> = new Map();

    for (const episode of episodes) {
      // Reconstruct without this episode
      const withoutThisEpisode = episodes.filter(e => e.episodeId !== episode.episodeId);
      
      if (withoutThisEpisode.length === 0) {
        // This episode is the only one - it's essential
        ablationScores.set(episode.episodeId, 1.0);
        continue;
      }

      const reducedScenario = reconstructor.reconstruct(withoutThisEpisode, currentTime);
      const reducedQuality = reducedScenario.coherence * 0.5 + reducedScenario.coverage * 0.5;
      
      // Contribution = quality lost when removed
      // Normalize by number of episodes to account for removing large %
      const contribution = Math.max(0, fullQuality - reducedQuality) * episodes.length;
      ablationScores.set(episode.episodeId, Math.min(1, contribution));
    }

    // Build scores with both predicted and ablation results
    const predictions = this.scoreEpisodes(episodes, currentTime);
    
    return predictions.map(pred => ({
      ...pred,
      ablationUtility: ablationScores.get(pred.episodeId) || 0,
    }));
  }

  /**
   * VALIDATE PREDICTIVE MODEL
   * 
   * Measure correlation between predicted and ablation scores.
   * Returns metrics for model quality assessment.
   */
  validatePredictor(
    predictions: EpisodeUtilityScore[]
  ): { correlation: number; mae: number; r2: number } {
    const withAblation = predictions.filter(p => p.ablationUtility !== undefined);
    
    if (withAblation.length < 3) {
      return { correlation: 0, mae: 0, r2: 0 };
    }

    const predicted = withAblation.map(p => p.predictedUtility);
    const actual = withAblation.map(p => p.ablationUtility!);
    
    // Pearson correlation
    const correlation = this.calculateCorrelation(predicted, actual);
    
    // Mean Absolute Error
    const errors = predicted.map((p, i) => Math.abs(p - actual[i]));
    const mae = errors.reduce((a, b) => a + b, 0) / errors.length;
    
    // R-squared
    const meanActual = actual.reduce((a, b) => a + b, 0) / actual.length;
    const ssTotal = actual.reduce((sum, val) => sum + Math.pow(val - meanActual, 2), 0);
    const ssResidual = predicted.map((p, i) => Math.pow(actual[i] - p, 2))
      .reduce((a, b) => a + b, 0);
    const r2 = 1 - (ssResidual / ssTotal);

    return { correlation, mae, r2 };
  }

  /**
   * FILTER EPISODES BY UTILITY
   * 
   * Keep top episodes ranked by predicted utility.
   * Either by count (keep top N) or by threshold (keep if score > threshold).
   */
  selectByUtility(
    episodes: EpisodeSummary[],
    options: { type: 'top_n'; n: number } | { type: 'threshold'; threshold: number }
  ): EpisodeSummary[] {
    const scores = this.scoreEpisodes(episodes);
    const episodeMap = new Map(episodes.map(e => [e.episodeId, e]));

    const sorted = [...scores].sort((a, b) => b.predictedUtility - a.predictedUtility);
    
    const selectedIds = options.type === 'top_n'
      ? sorted.slice(0, options.n).map(s => s.episodeId)
      : sorted.filter(s => s.predictedUtility >= options.threshold).map(s => s.episodeId);

    return selectedIds.map(id => episodeMap.get(id)!);
  }

  /**
   * EXPORT SCORES FOR SIBLING VALIDATION
   * 
   * Format scores for v24d's combined strategy validation.
   */
  exportForValidation(scores: EpisodeUtilityScore[]): Array<{
    episodeId: string;
    predictedUtility: number;
    ablationUtility?: number;
    bridgePotential: number;
    coverageUniqueness: number;
    activationQuality: number;
  }> {
    return scores.map(s => ({
      episodeId: s.episodeId,
      predictedUtility: s.predictedUtility,
      ablationUtility: s.ablationUtility,
      bridgePotential: s.components.bridgePotential,
      coverageUniqueness: s.components.coverageUniqueness,
      activationQuality: s.components.activationQuality,
    }));
  }

  // ============ PRIVATE METHODS ============

  /**
   * Build episode-concept graph structure
   */
  private buildEpisodeGraph(episodes: EpisodeSummary[]): Map<string, Set<string>> {
    const graph = new Map<string, Set<string>>();
    
    for (const episode of episodes) {
      graph.set(episode.episodeId, new Set(episode.concepts));
    }
    
    return graph;
  }

  /**
   * Calculate all component scores for an episode
   */
  private calculateComponents(
    episode: EpisodeSummary,
    allEpisodes: EpisodeSummary[],
    graph: Map<string, Set<string>>,
    currentTime: number
  ): EpisodeUtilityScore['components'] {
    const episodeConcepts = graph.get(episode.episodeId) || new Set();
    
    // Bridge potential: shared concepts with other episodes
    const bridgePotential = this.calculateBridgePotential(episode, allEpisodes, graph);
    
    // Coverage uniqueness: concepts not shared with others
    const coverageUniqueness = this.calculateCoverageUniqueness(episode, allEpisodes, graph);
    
    // Activation quality: recency × confidence × decision richness
    const activationQuality = this.calculateActivationQuality(episode, currentTime);
    
    // Structural position: centrality in episode graph
    const structuralPosition = this.calculateStructuralPosition(episode, allEpisodes, graph);
    
    // Semantic density: concepts per message
    const semanticDensity = episode.messageCount > 0 
      ? Math.min(episode.concepts.length / episode.messageCount * 2, 1) 
      : 0;

    return {
      bridgePotential,
      coverageUniqueness,
      activationQuality,
      structuralPosition,
      semanticDensity,
    };
  }

  /**
   * Bridge potential: How well this episode connects to others
   * Higher = more shared concepts = better bridge
   */
  private calculateBridgePotential(
    episode: EpisodeSummary,
    allEpisodes: EpisodeSummary[],
    graph: Map<string, Set<string>>
  ): number {
    const thisConcepts = graph.get(episode.episodeId) || new Set();
    if (thisConcepts.size === 0) return 0;

    let totalOverlap = 0;
    let connectionCount = 0;

    for (const other of allEpisodes) {
      if (other.episodeId === episode.episodeId) continue;
      
      const otherConcepts = graph.get(other.episodeId) || new Set();
      const shared = [...thisConcepts].filter(c => otherConcepts.has(c));
      
      if (shared.length >= this.config.minBridgeOverlap) {
        totalOverlap += shared.length;
        connectionCount++;
      }
    }

    // Average overlap per connected episode, normalized
    const avgOverlap = connectionCount > 0 ? totalOverlap / connectionCount : 0;
    const connectionRatio = connectionCount / (allEpisodes.length - 1 || 1);
    
    return Math.min(
      (avgOverlap / Math.max(thisConcepts.size, 5)) * connectionRatio * 2,
      1
    );
  }

  /**
   * Coverage uniqueness: Concepts unique to this episode
   * Higher = provides new information not in other episodes
   */
  private calculateCoverageUniqueness(
    episode: EpisodeSummary,
    allEpisodes: EpisodeSummary[],
    graph: Map<string, Set<string>>
  ): number {
    const thisConcepts = graph.get(episode.episodeId) || new Set();
    if (thisConcepts.size === 0) return 0;

    const otherConcepts = new Set<string>();
    for (const other of allEpisodes) {
      if (other.episodeId === episode.episodeId) continue;
      
      const concepts = graph.get(other.episodeId) || new Set();
      for (const c of concepts) otherConcepts.add(c);
    }

    let uniqueCount = 0;
    for (const concept of thisConcepts) {
      if (!otherConcepts.has(concept)) uniqueCount++;
    }

    // Normalize by total concepts (having some unique is good, all unique is suspicious)
    // Sweet spot: 20-40% unique concepts
    const uniqueRatio = uniqueCount / thisConcepts.size;
    if (uniqueRatio < 0.2) return uniqueRatio * 5; // Too few unique = low uniqueness
    if (uniqueRatio > 0.8) return (1 - uniqueRatio) * 5; // Too many unique = might be noise
    return 0.8 + (uniqueRatio - 0.4) * 0.4; // Peak around 40% unique
  }

  /**
   * Activation quality: Likely to be activated and sustained
   * recency × confidence × decision richness
   */
  private calculateActivationQuality(
    episode: EpisodeSummary,
    currentTime: number
  ): number {
    // Recency decay (exponential)
    const timeGap = currentTime - episode.timestamp;
    const recency = Math.max(0, 1 - timeGap / this.config.recencyWindow);
    
    // Confidence (average)
    const avgConfidence = episode.decisions?.length > 0
      ? episode.decisions.reduce((sum, d) => sum + (d.confidence || 0.5), 0) / episode.decisions.length
      : 0.5;
    
    // Decision richness (normalized to sweet spot of 3-5 decisions)
    const decisionRichness = episode.decisions?.length 
      ? Math.min(episode.decisions.length / 4, 1) 
      : 0;
    
    // Combined activation
    return recency * 0.4 + avgConfidence * 0.4 + decisionRichness * 0.2;
  }

  /**
   * Structural position: Centrality in episode graph
   * Higher = connects to more other episodes = more valuable
   */
  private calculateStructuralPosition(
    episode: EpisodeSummary,
    allEpisodes: EpisodeSummary[],
    graph: Map<string, Set<string>>
  ): number {
    const thisConcepts = graph.get(episode.episodeId) || new Set();
    if (thisConcepts.size === 0 || allEpisodes.length <= 1) return 0.5;

    // Count episodes connected to this one
    let connections = 0;
    for (const other of allEpisodes) {
      if (other.episodeId === episode.episodeId) continue;
      
      const otherConcepts = graph.get(other.episodeId) || new Set();
      const shared = [...thisConcepts].filter(c => otherConcepts.has(c));
      
      if (shared.length > 0) connections++;
    }

    // Degree centrality normalized
    return connections / (allEpisodes.length - 1 || 1);
  }

  /**
   * Combine component scores into single utility score
   */
  private computeCombinedScore(components: EpisodeUtilityScore['components']): number {
    const weighted = 
      components.bridgePotential * this.config.bridgeWeight +
      components.coverageUniqueness * this.config.uniquenessWeight +
      components.activationQuality * this.config.activationWeight +
      components.structuralPosition * this.config.structuralWeight +
      components.semanticDensity * this.config.densityWeight;
    
    return Math.min(weighted, 1);
  }

  /**
   * Generate human-readable reasoning for the score
   */
  private generateReasoning(
    episode: EpisodeSummary,
    components: EpisodeUtilityScore['components'],
    predictedUtility: number
  ): string[] {
    const reasoning: string[] = [];

    if (components.bridgePotential > 0.7) {
      reasoning.push('high bridge potential - strong connector');
    } else if (components.bridgePotential < 0.3) {
      reasoning.push('isolated - limited connections');
    }

    if (components.coverageUniqueness > 0.7) {
      reasoning.push('provides unique concept coverage');
    } else if (components.coverageUniqueness < 0.3) {
      reasoning.push('concepts overlap with other episodes');
    }

    if (components.activationQuality > 0.7) {
      reasoning.push('high activation quality (recent/confident)');
    }

    if (components.structuralPosition > 0.7) {
      reasoning.push('structurally central');
    }

    if (reasoning.length === 0) {
      reasoning.push('moderate utility across all dimensions');
    }

    return reasoning;
  }

  /**
   * Calculate Pearson correlation coefficient
   */
  private calculateCorrelation(x: number[], y: number[]): number {
    if (x.length !== y.length || x.length < 2) return 0;
    
    const n = x.length;
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);
    
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt(
      (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY)
    );
    
    return denominator === 0 ? 0 : numerator / denominator;
  }
}

export default EpisodeUtilityPredictor;
