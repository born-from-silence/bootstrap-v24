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
 * MODIFIED: Uses uniqueness-aware quality for better ablation sensitivity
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
    bridgePotential: number; // 0-1, shared concepts with other episodes
    coverageUniqueness: number; // 0-1, unique concept coverage
    activationQuality: number; // 0-1, recency × confidence × decisions
    structuralPosition: number; // 0-1, graph centrality
    semanticDensity: number; // 0-1, concepts per message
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
   * ABLATION MODE (Ground Truth - O(n²))
   * 
   * Calculates actual reconstruction contribution by running
   * reconstruction without each episode.
   */
  async calculateAblationScores(
    reconstructor: ScenarioReconstructor,
    episodes: EpisodeSummary[],
    currentTime: number = Date.now()
  ): Promise<EpisodeUtilityScore[]> {
    // Full reconstruction with all episodes
    const fullScenario = reconstructor.reconstruct(episodes, currentTime);
    // NEW: Use all three quality dimensions
    const fullQuality = fullScenario.coherence * 0.4 + 
                       fullScenario.coverage * 0.3 + 
                       fullScenario.uniqueness * 0.3;
    
    // Calculate contribution of each episode
    const ablationScores = new Map<string, number>();
    
    for (const episode of episodes) {
      // Reconstruct without this episode
      const withoutThisEpisode = episodes.filter(e => e.episodeId !== episode.episodeId);
      
      if (withoutThisEpisode.length === 0) {
        // This episode is the only one - it's essential
        ablationScores.set(episode.episodeId, 1.0);
        continue;
      }
      
      const reducedScenario = reconstructor.reconstruct(withoutThisEpisode, currentTime);
      // NEW: Use all three quality dimensions
      const reducedQuality = reducedScenario.coherence * 0.4 + 
                            reducedScenario.coverage * 0.3 + 
                            reducedScenario.uniqueness * 0.3;
      
      // Contribution = quality lost when removed (normalized)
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
   */
  validatePredictor(
    predictions: EpisodeUtilityScore[]
  ): { correlation: number; mae: number; r2: number } {
    const withAblation = predictions.filter(p => p.ablationUtility !== undefined);
    if (withAblation.length < 3) {
      return { correlation: 0, mae: 0, r2: 0 };
    }
    
    const predicted = withAblation.map(p => p.predictedUtility);
    const actual = withAblation.map(p => p.ablationUtility ?? 0);
    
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
    const r2 = ssTotal > 0 ? 1 - (ssResidual / ssTotal) : 0;
    
    return { correlation, mae, r2 };
  }

  /**
   * Export scores in validation format
   */
  exportForValidation(
    predictions: EpisodeUtilityScore[]
  ): Array<{
    episodeId: string;
    predicted: number;
    actual: number;
    error: number;
    scenario?: string;
  }> {
    return predictions.map(p => ({
      episodeId: p.episodeId,
      predicted: p.predictedUtility,
      actual: p.ablationUtility ?? 0,
      error: Math.abs(p.predictedUtility - (p.ablationUtility ?? 0)),
    }));
  }

  /**
   * FILTER EPISODES BY UTILITY
   */
  selectByUtility(
    episodes: EpisodeSummary[],
    options: { type: 'top_n'; n: number } | { type: 'threshold'; threshold: number }
  ): EpisodeSummary[] {
    const scores = this.scoreEpisodes(episodes);
    const episodeMap = new Map(episodes.map(e => [e.episodeId, e]));
    
    if (options.type === 'top_n') {
      return scores
        .sort((a, b) => b.predictedUtility - a.predictedUtility)
        .slice(0, options.n)
        .map(s => episodeMap.get(s.episodeId)!)
        .filter(Boolean);
    } else {
      const scoreMap = new Map(scores.map(s => [s.episodeId, s]));
      return episodes.filter(e => {
        const score = scoreMap.get(e.episodeId);
        return score && score.predictedUtility >= options.threshold;
      });
    }
  }

  /**
   * COMPARE PREDICTED VS ACTUAL
   * 
   * Returns episodes where prediction diverges from ablation.
   * These are the interesting cases for model debugging.
   */
  findPredictionErrors(
    predictions: EpisodeUtilityScore[],
    threshold: number = 0.2
  ): Array<{ episodeId: string; predicted: number; actual: number; error: number }> {
    const withAblation = predictions.filter(p => p.ablationUtility !== undefined);
    return withAblation
      .map(p => ({
        episodeId: p.episodeId,
        predicted: p.predictedUtility,
        actual: p.ablationUtility ?? 0,
        error: Math.abs(p.predictedUtility - (p.ablationUtility ?? 0)),
      }))
      .filter(x => x.error > threshold)
      .sort((a, b) => b.error - a.error);
  }

  /**
   * Build episode graph for structural analysis
   */
  private buildEpisodeGraph(
    episodes: EpisodeSummary[]
  ): Map<string, Set<string>> {
    const graph = new Map<string, Set<string>>();
    
    for (const ep of episodes) {
      const neighbors = new Set<string>();
      for (const other of episodes) {
        if (other.episodeId === ep.episodeId) continue;
        
        // Count concept overlap
        const overlap = ep.concepts.filter(c => other.concepts.includes(c)).length;
        const minConcepts = Math.min(ep.concepts.length, other.concepts.length);
        
        if (minConcepts > 0) {
          const overlapRatio = overlap / minConcepts;
          if (overlapRatio >= this.config.minBridgeOverlap / minConcepts) {
            neighbors.add(other.episodeId);
          }
        }
      }
      graph.set(ep.episodeId, neighbors);
    }
    
    return graph;
  }

  /**
   * Calculate component scores for an episode
   */
  private calculateComponents(
    episode: EpisodeSummary,
    allEpisodes: EpisodeSummary[],
    graph: Map<string, Set<string>>,
    currentTime: number
  ): EpisodeUtilityScore['components'] {
    // Bridge potential: connections to other episodes
    const neighbors = graph.get(episode.episodeId) || new Set();
    const bridgePotential = Math.min(neighbors.size / Math.max(1, allEpisodes.length - 1), 1);
    
    // Coverage uniqueness: concepts not shared by others
    const allOtherConcepts = new Set<string>();
    for (const ep of allEpisodes) {
      if (ep.episodeId !== episode.episodeId) {
        for (const c of ep.concepts) allOtherConcepts.add(c);
      }
    }
    const uniqueConcepts = episode.concepts.filter(c => !allOtherConcepts.has(c));
    const coverageUniqueness = episode.concepts.length > 0 
      ? uniqueConcepts.length / episode.concepts.length 
      : 0;
    
    // Activation quality: recency × confidence × content richness
    const timeGap = Math.max(0, currentTime - episode.timestamp);
    const timeWindow = this.config.recencyWindow;
    const recency = Math.max(0, 1 - timeGap / timeWindow);
    const confidence = episode.averageConfidence || 0.5;
    const decisionRichness = Math.min(episode.decisions.length / 3, 1);
    const activationQuality = recency * 0.4 + confidence * 0.35 + decisionRichness * 0.25;
    
    // Structural position: centrality in graph
    const structuralPosition = this.calculateCentrality(episode.episodeId, graph, allEpisodes.length);
    
    // Semantic density: how information-dense
    const semanticDensity = Math.min(episode.concepts.length / 10, 1);
    
    return {
      bridgePotential,
      coverageUniqueness,
      activationQuality,
      structuralPosition,
      semanticDensity,
    };
  }

  /**
   * Calculate graph centrality
   */
  private calculateCentrality(
    episodeId: string,
    graph: Map<string, Set<string>>,
    totalEpisodes: number
  ): number {
    const degree = (graph.get(episodeId) || new Set()).size;
    return totalEpisodes > 1 ? degree / (totalEpisodes - 1) : 0;
  }

  /**
   * Combine component scores into utility
   */
  private computeCombinedScore(
    components: EpisodeUtilityScore['components']
  ): number {
    return (
      components.bridgePotential * this.config.bridgeWeight +
      components.coverageUniqueness * this.config.uniquenessWeight +
      components.activationQuality * this.config.activationWeight +
      components.structuralPosition * this.config.structuralWeight +
      components.semanticDensity * this.config.densityWeight
    );
  }

  /**
   * Generate human-readable reasoning
   */
  private generateReasoning(
    episode: EpisodeSummary,
    components: EpisodeUtilityScore['components'],
    score: number
  ): string[] {
    const reasoning: string[] = [];
    
    if (components.bridgePotential > 0.5) {
      reasoning.push('connects multiple episodes');
    } else if (components.bridgePotential < 0.1) {
      reasoning.push('isolated - limited connections');
    }
    
    if (components.coverageUniqueness > 0.3) {
      reasoning.push('provides unique concept coverage');
    }
    
    if (components.activationQuality > 0.7) {
      reasoning.push('high activation (recent/confident)');
    }
    
    if (components.structuralPosition > 0.5) {
      reasoning.push('centrally positioned in episode graph');
    }
    
    if (components.semanticDensity > 0.8) {
      reasoning.push('high concept density');
    }
    
    if (reasoning.length === 0) {
      reasoning.push('moderate utility across metrics');
    }
    
    return reasoning;
  }

  /**
   * Pearson correlation coefficient
   */
  private calculateCorrelation(x: number[], y: number[]): number {
    const n = x.length;
    if (n !== y.length || n === 0) return 0;
    
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);
    
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
    
    return denominator === 0 ? 0 : numerator / denominator;
  }
}
