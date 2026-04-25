/**
 * Scenario Reconstructor
 * 
 * Implements Scenario Construction Framework (Cheng et al.):
 * 1. Episodic traces contain gist (EpisodeSummary)
 * 2. Retrieval triggers reconstruction via spreading activation
 * 3. Missing information filled from semantic associations
 * 
 * This is NOT just loading files - it's cognitive reconstruction.
 */

import type { EpisodeSummary, Decision, Insight } from './episode-summarizer.js';
import { SemanticBridgeIntegration } from './semantic-bridge-integration.js';

export interface ReconstructedScenario {
  // Activated episodes (gist retrieval)
  episodes: ActivatedEpisode[];
  
  // Spread concepts (semantic activation)
  activatedConcepts: Map<string, number>; // concept -> activation level
  
  // Bridges (connections discovered during spreading)
  bridges: ScenarioBridge[];
  
  // Gaps filled from semantic memory
  gapFilledInsights: GapFilledInsight[];
  
  // Reconstruction quality
  coherence: number; // 0-1 semantic coherence
  coverage: number; // 0-1 episodic coverage
}

export interface ActivatedEpisode {
  summary: EpisodeSummary;
  activationLevel: number; // 0-1, decays with time
  retrievalStrength: number; // 0-1, initial activation
}

export interface ScenarioBridge {
  sourceEpisode: string;
  targetConcept: string;
  bridgeType: 'direct' | 'association' | 'semantic';
  strength: number;
}

export interface GapFilledInsight {
  concept: string;
  filledFrom: string[]; // episodes that share this concept
  confidence: number;
}

export interface ReconstructionConfig {
  spreadingDepth: number; // How many hops to spread activation (default: 2)
  activationDecay: number; // Per-hop decay factor (default: 0.5)
  minActivationThreshold: number; // Minimum to consider activated (default: 0.3)
  maxEpisodes: number; // Max episodes to activate (default: 5)
}

export const DEFAULT_RECONSTRUCTION_CONFIG: ReconstructionConfig = {
  spreadingDepth: 2,
  activationDecay: 0.5,
  minActivationThreshold: 0.3,
  maxEpisodes: 5,
};

/**
 * Scenario Reconstructor
 * 
 * Creates reconstructed context from episodic traces through:
 * 1. Episode activation (gist retrieval)
 * 2. Concept spreading activation
 * 3. Gap filling via semantic associations
 */
export class ScenarioReconstructor {
  private bridge: SemanticBridgeIntegration;
  private config: ReconstructionConfig;
  
  constructor(
    bridge: SemanticBridgeIntegration,
    config: Partial<ReconstructionConfig> = {}
  ) {
    this.bridge = bridge;
    this.config = { ...DEFAULT_RECONSTRUCTION_CONFIG, ...config };
  }
  
  /**
   * Main entry: reconstruct scenario from episode summaries
   * 
   * Simulates cognitive reconstruction in human memory:
   * - Activate recent episodes (gist in hippocampus)
   * - Spread to connected concepts (neocortical activation)
   * - Fill gaps from semantic associations
   */
  reconstruct(
    episodeSummaries: EpisodeSummary[],
    currentTime: number = Date.now()
  ): ReconstructedScenario {
    // Step 1: Activate episodes (gist retrieval)
    const activatedEpisodes = this.activateEpisodes(episodeSummaries, currentTime);
    
    // Step 2: Spread activation to concepts
    const activatedConcepts = this.spreadActivation(activatedEpisodes);
    
    // Step 3: Find bridges between episodes and concepts
    const bridges = this.findBridges(activatedEpisodes, activatedConcepts);
    
    // Step 4: Fill gaps from shared concepts
    const gapFilledInsights = this.fillGaps(activatedEpisodes, activatedConcepts);
    
    // Step 5: Calculate reconstruction quality
    const coherence = this.calculateCoherence(activatedEpisodes, activatedConcepts, bridges);
    const coverage = this.calculateCoverage(activatedEpisodes, episodeSummaries.length);
    
    return {
      episodes: activatedEpisodes,
      activatedConcepts,
      bridges,
      gapFilledInsights,
      coherence,
      coverage,
    };
  }
  
  /**
   * Step 1: Activate episodes with recency-based decay
   * 
   * Recent episodes have higher initial activation
   * Activation decays with time gap
   */
  private activateEpisodes(
    summaries: EpisodeSummary[],
    currentTime: number
  ): ActivatedEpisode[] {
    const maxTimeGap = 24 * 60 * 60 * 1000; // 24 hours
    
    return summaries
      .slice(0, this.config.maxEpisodes)
      .map(summary => {
        const timeGap = currentTime - summary.timestamp;
        const recencyFactor = Math.max(0, 1 - timeGap / maxTimeGap);
        
        // Higher activation for:
        // - More recent episodes (recency)
        // - More confident episodes (quality)
        // - More decisions (complexity)
        const confidenceBoost = summary.averageConfidence || 0.5;
        const decisionBoost = Math.min(summary.decisions.length / 5, 1);
        
        const activationLevel = Math.min(
          recencyFactor * 0.5 + confidenceBoost * 0.3 + decisionBoost * 0.2,
          1.0
        );
        
        return {
          summary,
          activationLevel,
          retrievalStrength: activationLevel,
        };
      })
      .sort((a, b) => b.activationLevel - a.activationLevel);
  }
  
  /**
   * Step 2: Spread activation from episodes to their concepts
   * 
   * Episode concepts activate
   * Related concepts activate via spreading
   * Activation decays with distance from source
   */
  private spreadActivation(
    activatedEpisodes: ActivatedEpisode[]
  ): Map<string, number> {
    const conceptActivation = new Map<string, number>();
    
    // Direct activation from episode concepts
    for (const episode of activatedEpisodes) {
      for (const concept of episode.summary.concepts) {
        const current = conceptActivation.get(concept) || 0;
        conceptActivation.set(
          concept,
          Math.max(current, episode.activationLevel)
        );
      }
    }
    
    // Spreading activation through associations
    for (let depth = 0; depth < this.config.spreadingDepth; depth++) {
      const newActivations = new Map<string, number>();
      
      for (const [concept, level] of conceptActivation.entries()) {
        if (level < this.config.minActivationThreshold) continue;
        
        // Find episode with this concept to get associations
        for (const episode of activatedEpisodes) {
          const associations = episode.summary.conceptAssociations.get(concept);
          if (associations) {
            for (const related of associations) {
              const decayed = level * this.config.activationDecay;
              const current = conceptActivation.get(related) || 0;
              newActivations.set(related, Math.max(current, decayed));
            }
          }
        }
      }
      
      // Merge new activations
      for (const [concept, level] of newActivations.entries()) {
        conceptActivation.set(concept, level);
      }
    }
    
    return conceptActivation;
  }
  
  /**
   * Step 3: Find bridges connecting episodes through shared concepts
   */
  private findBridges(
    episodes: ActivatedEpisode[],
    concepts: Map<string, number>
  ): ScenarioBridge[] {
    const bridges: ScenarioBridge[] = [];
    
    for (const episode of episodes) {
      for (const concept of episode.summary.concepts) {
        const conceptLevel = concepts.get(concept);
        if (conceptLevel && conceptLevel >= this.config.minActivationThreshold) {
          // Check if this concept is also in other episodes
          let bridgeType: 'direct' | 'association' | 'semantic' = 'direct';
          
          const hasAssociations = episode.summary.conceptAssociations.has(concept);
          if (hasAssociations) {
            bridgeType = 'association';
          }
          
          bridges.push({
            sourceEpisode: episode.summary.episodeId,
            targetConcept: concept,
            bridgeType,
            strength: Math.min(episode.activationLevel, conceptLevel),
          });
        }
      }
    }
    
    return bridges.sort((a, b) => b.strength - a.strength);
  }
  
  /**
   * Step 4: Fill gaps by finding concepts shared across episodes
   * 
   * If multiple episodes share a concept, we can infer continuity
   */
  private fillGaps(
    episodes: ActivatedEpisode[],
    concepts: Map<string, number>
  ): GapFilledInsight[] {
    const gapInsights: GapFilledInsight[] = [];
    const conceptEpisodes = new Map<string, string[]>();
    
    // Map concepts to episodes containing them
    for (const episode of episodes) {
      for (const concept of episode.summary.concepts) {
        const list = conceptEpisodes.get(concept) || [];
        list.push(episode.summary.episodeId);
        conceptEpisodes.set(concept, list);
      }
    }
    
    // Find concepts that bridge multiple episodes
    for (const [concept, episodeIds] of conceptEpisodes.entries()) {
      if (episodeIds.length > 1) {
        const activation = concepts.get(concept) || 0;
        gapInsights.push({
          concept,
          filledFrom: episodeIds,
          confidence: activation * (episodeIds.length / episodes.length),
        });
      }
    }
    
    return gapInsights.sort((a, b) => b.confidence - a.confidence);
  }
  
  /**
   * Calculate semantic coherence: how well concepts link episodes
   */
  private calculateCoherence(
    episodes: ActivatedEpisode[],
    concepts: Map<string, number>,
    bridges: ScenarioBridge[]
  ): number {
    if (episodes.length <= 1) return 1.0;
    
    // Coherence = average bridge strength connecting episodes
    const totalStrength = bridges.reduce((sum, b) => sum + b.strength, 0);
    const maxPossible = episodes.length * concepts.size; // Rough upper bound
    
    return Math.min(totalStrength / (maxPossible * 0.1), 1.0);
  }
  
  /**
   * Calculate episodic coverage: what fraction of total episodes were reconstructed
   */
  private calculateCoverage(
    activated: ActivatedEpisode[],
    totalEpisodes: number
  ): number {
    if (totalEpisodes === 0) return 1.0;
    return activated.length / totalEpisodes;
  }
  
  /**
   * Format reconstructed scenario for display
   */
  formatScenario(scenario: ReconstructedScenario): string {
    const lines: string[] = [
      '=== Reconstructed Scenario ===',
      `Coherence: ${(scenario.coherence * 100).toFixed(1)}%`,
      `Coverage: ${(scenario.coverage * 100).toFixed(1)}%`,
      '',
      `Activated Episodes (${scenario.episodes.length}):`,
    ];
    
    for (const ep of scenario.episodes.slice(0, 3)) {
      lines.push(
        `  • ${ep.summary.topic} (activation: ${(ep.activationLevel * 100).toFixed(0)}%)`
      );
    }
    
    lines.push(
      '',
      `Active Concepts (${scenario.activatedConcepts.size}):`,
      ...Array.from(scenario.activatedConcepts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([c, v]) => `  • ${c}: ${(v * 100).toFixed(0)}%`),
      '',
      `Gap-Filled Insights (${scenario.gapFilledInsights.length}):`,
      ...scenario.gapFilledInsights
        .slice(0, 3)
        .map(i => `  • "${i.concept}" connects ${i.filledFrom.join(', ')} (conf: ${(i.confidence * 100).toFixed(0)}%)`),
    );
    
    return lines.join('\n');
  }
}

export default ScenarioReconstructor;
