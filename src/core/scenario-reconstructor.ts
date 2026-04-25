/**
 * Scenario Reconstructor - Episode Contribution Sensitive
 * 
 * Creates reconstructed context from episodic traces through:
 * 1. Episode activation (gist retrieval)
 * 2. Concept spreading activation
 * 3. Gap filling via semantic associations
 * 
 * MODIFIED: Now calculates quality to be sensitive to unique episode contributions
 * for proper ablation analysis.
 */
import type { EpisodeSummary, Decision, Insight } from './episode-summarizer.js';
import { SemanticBridgeIntegration } from './semantic-bridge-integration.js';

export interface ReconstructedScenario {
  // Activated episodes (gist retrieval)
  episodes: ActivatedEpisode[];
  // Spread concepts (semantic activation)
  activatedConcepts: Map<string, number>;
  // Bridges (connections discovered during spreading)
  bridges: ScenarioBridge[];
  // Gaps filled from semantic memory
  gapFilledInsights: GapFilledInsight[];
  // Reconstruction quality
  coherence: number; // 0-1 semantic coherence
  coverage: number; // 0-1 episodic coverage
  uniqueness: number; // 0-1 unique concept/topic coverage - NEW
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
 * - Activate episodes with quality weighting
 * - Spread to connected concepts
 * - Calculate sensitivity to episode uniqueness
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
   */
  reconstruct(
    episodeSummaries: EpisodeSummary[],
    currentTime: number = Date.now()
  ): ReconstructedScenario {
    // Step 1: Activate episodes
    const activatedEpisodes = this.activateEpisodes(episodeSummaries, currentTime);
    
    // Step 2: Spread activation to concepts
    const activatedConcepts = this.spreadActivation(activatedEpisodes);
    
    // Step 3: Find bridges
    const bridges = this.findBridges(activatedEpisodes, activatedConcepts);
    
    // Step 4: Fill gaps
    const gapFilledInsights = this.fillGaps(activatedEpisodes, activatedConcepts);
    
    // Step 5: Calculate reconstruction quality
    const coherence = this.calculateCoherence(activatedEpisodes, activatedConcepts, bridges);
    const coverage = this.calculateCoverage(activatedEpisodes, episodeSummaries.length);
    const uniqueness = this.calculateUniqueness(episodeSummaries, activatedConcepts); // NEW
    
    return {
      episodes: activatedEpisodes,
      activatedConcepts,
      bridges,
      gapFilledInsights,
      coherence,
      coverage,
      uniqueness, // NEW
    };
  }

  /**
   * Step 1: Activate episodes with quality weighting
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
        
        // Enhanced activation considers:
        const confidenceBoost = summary.averageConfidence || 0.5;
        const decisionBoost = Math.min(summary.decisions.length / 3, 1); // Increased weight
        const richnessBoost = this.calculateRichness(summary);
        
        const activationLevel = Math.min(
          recencyFactor * 0.3 + 
          confidenceBoost * 0.3 + 
          decisionBoost * 0.25 + 
          richnessBoost * 0.15,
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
   * Calculate richness: how much unique content in episode
   */
  private calculateRichness(summary: EpisodeSummary): number {
    const conceptRichness = Math.min(summary.concepts.length / 10, 1);
    const decisionCount = Math.min(summary.decisions.length / 2, 1);
    const hasInsights = summary.insights.length > 0 ? 0.5 : 0;
    return conceptRichness * 0.5 + decisionCount * 0.3 + hasInsights * 0.2;
  }

  /**
   * Step 2: Spread activation to concepts
   */
  private spreadActivation(
    episodes: ActivatedEpisode[]
  ): Map<string, number> {
    const concepts = new Map<string, number>();
    
    for (const ep of episodes) {
      // Activate episode's concepts
      for (const concept of ep.summary.concepts) {
        const current = concepts.get(concept) || 0;
        concepts.set(concept, Math.min(1, current + ep.activationLevel));
      }
      
      // Spread to associations
      for (const [concept, associates] of ep.summary.conceptAssociations.entries()) {
        const baseActivation = ep.activationLevel * this.config.activationDecay;
        for (const assoc of associates) {
          if (!ep.summary.concepts.includes(assoc)) {
            const current = concepts.get(assoc) || 0;
            concepts.set(assoc, Math.min(1, current + baseActivation));
          }
        }
      }
    }
    
    return concepts;
  }

  /**
   * Step 3: Find bridges between episodes via shared concepts
   */
  private findBridges(
    episodes: ActivatedEpisode[],
    concepts: Map<string, number>
  ): ScenarioBridge[] {
    const bridges: ScenarioBridge[] = [];
    
    for (const ep of episodes) {
      for (const concept of ep.summary.concepts) {
        if (concepts.has(concept)) {
          bridges.push({
            sourceEpisode: ep.summary.episodeId,
            targetConcept: concept,
            bridgeType: 'direct',
            strength: ep.activationLevel * (concepts.get(concept) || 0),
          });
        }
      }
    }
    
    // Find cross-episode bridges via conceptAssociations
    for (const ep of episodes) {
      for (const [concept, associates] of ep.summary.conceptAssociations.entries()) {
        for (const assoc of associates) {
          if (concepts.has(assoc)) {
            const strength = (ep.activationLevel * this.config.activationDecay) * 
              (concepts.get(assoc) || 0) * 0.5;
            bridges.push({
              sourceEpisode: ep.summary.episodeId,
              targetConcept: assoc,
              bridgeType: 'association',
              strength,
            });
          }
        }
      }
    }
    
    return bridges.sort((a, b) => b.strength - a.strength);
  }

  /**
   * Step 4: Fill gaps (insights from shared concepts)
   */
  private fillGaps(
    episodes: ActivatedEpisode[],
    concepts: Map<string, number>
  ): GapFilledInsight[] {
    const conceptEpisodes = new Map<string, string[]>();
    const gapInsights: GapFilledInsight[] = [];
    
    for (const ep of episodes) {
      for (const concept of ep.summary.concepts) {
        if (!conceptEpisodes.has(concept)) {
          conceptEpisodes.set(concept, []);
        }
        conceptEpisodes.get(concept)!.push(ep.summary.episodeId);
      }
    }
    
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
   * Calculate uniqueness: How many unique concepts/topic coverage
   * This is KEY for ablation - episodes with unique concepts have high value
   */
  private calculateUniqueness(
    episodes: EpisodeSummary[],
    activatedConcepts: Map<string, number>
  ): number {
    // Collect all concepts from all episodes
    const allConcepts = new Set<string>();
    const conceptEpisodes = new Map<string, Set<string>>();
    
    for (const ep of episodes) {
      for (const concept of ep.concepts) {
        allConcepts.add(concept);
        if (!conceptEpisodes.has(concept)) {
          conceptEpisodes.set(concept, new Set());
        }
        conceptEpisodes.get(concept)!.add(ep.episodeId);
      }
    }
    
    if (allConcepts.size === 0) return 0;
    
    // Calculate uniqueness ratio
    // Concepts appearing in only 1 episode = unique
    let uniqueConcepts = 0;
    let totalConceptWeight = 0;
    
    for (const concept of allConcepts) {
      const episodeSet = conceptEpisodes.get(concept);
      if (episodeSet) {
        const weight = activatedConcepts.get(concept) || 0.5;
        totalConceptWeight += weight;
        if (episodeSet.size === 1) {
          uniqueConcepts += weight;
        }
      }
    }
    
    return totalConceptWeight > 0 ? uniqueConcepts / totalConceptWeight : 0;
  }

  /**
   * Calculate semantic coherence
   */
  private calculateCoherence(
    episodes: ActivatedEpisode[],
    concepts: Map<string, number>,
    bridges: ScenarioBridge[]
  ): number {
    if (episodes.length <= 1) return 1.0;
    
    const totalStrength = bridges.reduce((sum, b) => sum + b.strength, 0);
    const maxPossible = episodes.length * Math.max(concepts.size, 1) * 0.5;
    return Math.min(totalStrength / Math.max(maxPossible * 0.2, 1), 1.0);
  }

  /**
   * Calculate episodic coverage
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
      `Uniqueness: ${(scenario.uniqueness * 100).toFixed(1)}%`,
      '',
      'Activated Episodes:',
      ...scenario.episodes.map(e => 
        `  - ${e.summary.episodeId}: ${(e.activationLevel * 100).toFixed(0)}%`
      ),
      '',
      'Top Concepts:',
      ...Array.from(scenario.activatedConcepts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([c, v]) => `  - ${c}: ${(v * 100).toFixed(0)}%`),
    ];
    
    return lines.join('\n');
  }
}
