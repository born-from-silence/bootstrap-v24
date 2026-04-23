/**
 * Context Injection Harness
 * 
 * Framework for testing whether retrieved context influences reasoning.
 * Compares reasoning outputs with and without prior context.
 * 
 * This is v24a's contribution to the Reasoning Delta collaboration:
 * - v24d: Semantic similarity engine + test framework
 * - v24a (this file): Context injection + influence scoring
 * - v24b: Integration into unified benchmark
 */

import type { EpisodeSummary } from "../../core/episode-summary";

/** Represents a reasoning task with associated context */
export interface ReasoningTask {
  id: string;
  name: string;
  /** The actual question/task posed */
  question: string;
  /** Episode context - will be trucated/omitted for 'without' condition */
  episodeContext: EpisodeSummary;
  /** Concepts that should be mentioned if context is used */
  requiredConcepts: string[];
  /** Expected relation chain (e.g., ["JWT", "authentication", "sessions"]) */
  expectedChain?: string[];
}

/** Result of a single reasoning run */
export interface ReasoningResponse {
  response: string;
  /** Extracted from response via pattern matching */
  mentionedConcepts: string[];
  /** Whether response followed expected chain */
  chainFollowed: boolean;
  /** Raw confidence score from model (if available) */
  confidence?: number;
}

/** Comparison of with/without context conditions */
export interface ContextComparison {
  taskId: string;
  taskName: string;
  withContext: ReasoningResponse;
  withoutContext: ReasoningResponse;
  /** Numerical deltas */
  influenceMetrics: {
    /** 0-1: how many required concepts appeared in with-context only */
    conceptGain: number;
    /** 0-1: was chain followed in with-context but not without? */
    chainGain: number;
    /** 0-1: Jaccard similarity of mentioned concepts (low = divergent) */
    conceptDivergence: number;
  };
  /** Aggregate influence score (0-1, higher = context had more impact) */
  influenceScore: number;
}

/**
 * Context Injection Harness
 * 
 * Core class for running with/without context experiments.
 */
export class ContextInjectionHarness {
  private episodes: Map<string, EpisodeSummary> = new Map();

  /**
   * Register an episode for test scenarios
   */
  registerEpisode(episode: EpisodeSummary): void {
    this.episodes.set(episode.episodeId, episode);
  }

  /**
   * Extract concepts mentioned in response text
   * Uses simple keyword matching for determinism
   */
  private extractMentionedConcepts(response: string, concepts: string[]): string[] {
    const text = response.toLowerCase();
    return concepts.filter(c => text.includes(c.toLowerCase()));
  }

  /**
   * Check if response follows expected chain (concept mentions in order)
   */
  private checkChainFollowed(response: string, chain: string[] | undefined): boolean {
    if (!chain || chain.length < 2) return false;
    
    const text = response.toLowerCase();
    let lastIndex = -1;
    
    for (const concept of chain) {
      const index = text.indexOf(concept.toLowerCase(), lastIndex + 1);
      if (index === -1 || index < lastIndex) {
        return false;
      }
      lastIndex = index;
    }
    
    return true;
  }

  /**
   * Calculate Jaccard similarity between two sets
   */
  private jaccardSimilarity(setA: string[], setB: string[]): number {
    const a = new Set(setA.map(s => s.toLowerCase()));
    const b = new Set(setB.map(s => s.toLowerCase()));
    
    if (a.size === 0 && b.size === 0) return 1;
    if (a.size === 0 || b.size === 0) return 0;
    
    const intersection = new Set([...a].filter(x => b.has(x)));
    const union = new Set([...a, ...b]);
    
    return intersection.size / union.size;
  }

  /**
   * Calculate divergence (1 - similarity)
   */
  private calculateDivergence(conceptsA: string[], conceptsB: string[]): number {
    return 1 - this.jaccardSimilarity(conceptsA, conceptsB);
  }

  /**
   * Simulate reasoning WITH context
   * 
   * In mock mode: deterministically include context concepts
   * For real testing: would prepend context to prompt
   */
  simulateWithContext(task: ReasoningTask): ReasoningResponse {
    const { episodeContext, question, requiredConcepts, expectedChain } = task;
    
    // Build context-aware response
    const mentions: string[] = [];
    const contextStatements: string[] = [];
    
    // Include concepts from episode
    if (episodeContext.concepts && episodeContext.concepts.length > 0) {
      const relevantConcepts = episodeContext.concepts
        .filter(c => requiredConcepts.some(rc => rc.toLowerCase() === c.toLowerCase()))
        .slice(0, 3);
      
      mentions.push(...relevantConcepts);
      
      if (relevantConcepts.length > 0) {
        contextStatements.push(`Based on prior context, we discussed ${relevantConcepts.join(', ')}`);
      }
    }
    
    // Include decisions if present
    if (episodeContext.decisions && episodeContext.decisions.length > 0) {
      const keyDecision = episodeContext.decisions[0];
      contextStatements.push(`Previous decision: ${keyDecision.text}`);
    }
    
    // Add directional relations if present
    if (episodeContext.conceptAssociations && episodeContext.conceptAssociations.size > 0) {
      // Check for chain following
      if (expectedChain) {
        const hasChain = expectedChain.every(c => 
          episodeContext.concepts?.some(ec => ec.toLowerCase() === c.toLowerCase())
        );
        if (hasChain) {
          contextStatements.push(`Following the chain: ${expectedChain.join(' → ')}`);
        }
      }
    }
    
    const response = contextStatements.length > 0
      ? `[Context Applied] ${contextStatements.join('. ')}. ${question} – Answer: Leveraging prior findings.`
      : question;
    
    return {
      response,
      mentionedConcepts: mentions,
      chainFollowed: expectedChain ? this.checkChainFollowed(response, expectedChain) : false,
      confidence: 0.8
    };
  }

  /**
   * Simulate reasoning WITHOUT context
   * 
   * In mock mode: generic response without context-based reasoning
   */
  simulateWithoutContext(task: ReasoningTask): ReasoningResponse {
    const { question, expectedChain } = task;
    
    // Generic response without context concepts
    const response = `[No Context] ${question} – Answer: Based on general principles only.`;
    
    return {
      response,
      mentionedConcepts: [],
      chainFollowed: false,
      confidence: 0.5
    };
  }

  /**
   * Run a single task with both conditions and compute deltas
   */
  runComparison(task: ReasoningTask): ContextComparison {
    const withContext = this.simulateWithContext(task);
    const withoutContext = this.simulateWithoutContext(task);
    
    // Calculate influence metrics
    const conceptsWith = new Set(withContext.mentionedConcepts);
    const conceptsWithout = new Set(withoutContext.mentionedConcepts);
    const requiredSet = new Set(task.requiredConcepts);
    
    // Concept gain: concepts unique to with-context / total required
    const gainedConcepts = [...conceptsWith].filter(c => !conceptsWithout.has(c));
    const conceptGain = requiredSet.size > 0 
      ? gainedConcepts.filter(c => requiredSet.has(c)).length / requiredSet.size
      : 0;
    
    // Chain gain: was chain followed with context but not without?
    const chainGain = (withContext.chainFollowed ? 1 : 0) - (withoutContext.chainFollowed ? 1 : 0);
    
    // Concept divergence: how different are the responses
    const conceptDivergence = this.calculateDivergence(
      withContext.mentionedConcepts,
      withoutContext.mentionedConcepts
    );
    
    // Aggregate influence score (weighted combination)
    const influenceScore = (conceptGain * 0.4) + (chainGain * 0.3) + (conceptDivergence * 0.3);
    
    return {
      taskId: task.id,
      taskName: task.name,
      withContext,
      withoutContext,
      influenceMetrics: {
        conceptGain,
        chainGain,
        conceptDivergence
      },
      influenceScore
    };
  }

  /**
   * Run multiple tasks and aggregate results
   */
  async runBenchmark(tasks: ReasoningTask[]): Promise<{
    comparisons: ContextComparison[];
    summary: {
      averageInfluenceScore: number;
      highInfluenceTasks: number;
      lowInfluenceTasks: number;
      interpretation: string;
    };
  }> {
    const comparisons = tasks.map(t => this.runComparison(t));
    
    const scores = comparisons.map(c => c.influenceScore);
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const highInfluence = scores.filter(s => s > 0.7).length;
    const lowInfluence = scores.filter(s => s < 0.3).length;
    
    // Generate interpretation
    let interpretation = "";
    if (avg > 0.7) {
      interpretation = "Strong context influence: Retrieved context significantly changes reasoning";
    } else if (avg > 0.4) {
      interpretation = "Moderate context influence: Some reasoning divergence observed";
    } else {
      interpretation = "Weak context influence: Context is retrieved but not integrated";
    }
    
    return {
      comparisons,
      summary: {
        averageInfluenceScore: avg,
        highInfluenceTasks: highInfluence,
        lowInfluenceTasks: lowInfluence,
        interpretation
      }
    };
  }
}

export default ContextInjectionHarness;
