/**
 * ConflictResolver: Context-aware conflict resolution for memory systems
 * 
 * Core insight from Session 55-56:
 * - Resolution happens at retrieval time (inspired by reconsolidation)
 * - Uses coverage uniqueness as epistemic entrenchment proxy
 * - Context determines which resolution strategy applies
 * 
 * Resolution Priority Formula:
 *   score = coverageUniqueness × confidence × recencyWeight(context)
 * 
 * From v24a: coverageUniqueness is structural entrenchment
 * From AGM: keep most entrenched beliefs
 */

import { ConflictGroup, Conflict, Memory } from './conflict-detector';

export interface ResolutionContext {
  type: 'preference' | 'factual' | 'temporal' | 'contextual' | 'default';
  timestamp?: number;  // Current time for recency calculation
  explicitTimeframe?: { start?: number; end?: number };  // Query timeframe
  authoritativeSource?: string;  // Trusted source preference
}

export interface ResolutionResult {
  winnerId: string | null;  // null if ambiguous
  winnerMemory?: Memory;
  reasoning: string;
  confidence: number;
  alternativeIds: string[];  // Other memories in conflict
  strategy: ResolutionStrategy;
}

export type ResolutionStrategy = 
  | 'temporal-latest'
  | 'temporal-earliest'
  | 'entrenchment-highest'
  | 'confidence-highest'
  | 'contextual-query'
  | 'ambiguous-preserve';

export interface ResolutionWeights {
  coverageEntrenchment: number;  // v24a's coverage uniqueness
  confidence: number;
  recency: number;
  authority: number;
}

const DEFAULT_WEIGHTS: ResolutionWeights = {
  coverageEntrenchment: 0.4,
  confidence: 0.3,
  recency: 0.2,
  authority: 0.1
};

export class ConflictResolver {
  private weights: ResolutionWeights;
  private memories: Map<string, Memory>;

  constructor(
    memories: Memory[],
    weights: Partial<ResolutionWeights> = {}
  ) {
    this.memories = new Map(memories.map(m => [m.id, m]));
    this.weights = { ...DEFAULT_WEIGHTS, ...weights };
  }

  /**
   * Resolve a conflict group given query context
   * 
   * Strategy selection:
   * - preference conflicts → entrenchment + recency
   * - factual conflicts → confidence + authority
   * - temporal conflicts → explicit timeframe matching
   * - contextual conflicts → query context matching
   */
  resolve(
    group: ConflictGroup,
    context: ResolutionContext
  ): ResolutionResult {
    // Get full memory objects
    const conflictMemories = group.memories
      .map(id => this.memories.get(id))
      .filter((m): m is Memory => m !== undefined);

    if (conflictMemories.length === 0) {
      return {
        winnerId: null,
        reasoning: 'No memories found for conflict group',
        confidence: 0,
        alternativeIds: [],
        strategy: 'ambiguous-preserve'
      };
    }

    // Select strategy based on conflict type and context
    const strategy = this.selectStrategy(group, context);
    
    // Apply strategy
    switch (strategy) {
      case 'temporal-latest':
        return this.resolveByLatest(conflictMemories, group);
      
      case 'temporal-earliest':
        return this.resolveByEarliest(conflictMemories, group);
      
      case 'entrenchment-highest':
        return this.resolveByEntrenchment(conflictMemories, group);
      
      case 'confidence-highest':
        return this.resolveByConfidence(conflictMemories, group);
      
      case 'contextual-query':
        return this.resolveByContext(conflictMemories, group, context);
      
      default:
        return this.resolveAmbiguous(conflictMemories, group);
    }
  }

  /**
   * Select resolution strategy based on conflict type and context
   */
  private selectStrategy(
    group: ConflictGroup,
    context: ResolutionContext
  ): ResolutionStrategy {
    // Get primary conflict type
    const type = group.conflicts[0]?.type || 'contextual';

    switch (type) {
      case 'preference':
        // For preferences, recency matters more
        return context.explicitTimeframe ? 'contextual-query' : 'entrenchment-highest';
      
      case 'factual':
        // For facts, confidence and authority matter
        return 'confidence-highest';
      
      case 'temporal':
        // For temporal conflicts, match explicit timeframe
        return context.explicitTimeframe ? 'contextual-query' : 'temporal-latest';
      
      default:
        // Default: weighted combination
        return 'entrenchment-highest';
    }
  }

  /**
   * Resolve by latest timestamp
   * Simple but loses historical context
   */
  private resolveByLatest(
    memories: Memory[],
    group: ConflictGroup
  ): ResolutionResult {
    const winner = memories.reduce((latest, current) => 
      current.timestamp > latest.timestamp ? current : latest
    );

    return {
      winnerId: winner.id,
      winnerMemory: winner,
      reasoning: `Latest timestamp (${winner.timestamp})`,
      confidence: 0.6,  // Moderate confidence
      alternativeIds: memories.filter(m => m.id !== winner.id).map(m => m.id),
      strategy: 'temporal-latest'
    };
  }

  /**
   * Resolve by earliest timestamp
   * For historical queries
   */
  private resolveByEarliest(
    memories: Memory[],
    group: ConflictGroup
  ): ResolutionResult {
    const winner = memories.reduce((earliest, current) => 
      current.timestamp < earliest.timestamp ? current : earliest
    );

    return {
      winnerId: winner.id,
      winnerMemory: winner,
      reasoning: `Earliest timestamp (${winner.timestamp})`,
      confidence: 0.7,
      alternativeIds: memories.filter(m => m.id !== winner.id).map(m => m.id),
      strategy: 'temporal-earliest'
    };
  }

  /**
   * Resolve by epistemic entrenchment (coverage uniqueness)
   * 
   * From v24a: coverageUniqueness = structural entrenchment
   * From AGM: keep most entrenched beliefs
   * 
   * This is the primary resolution strategy per research findings
   */
  private resolveByEntrenchment(
    memories: Memory[],
    group: ConflictGroup
  ): ResolutionResult {
    const winner = memories.reduce((mostEntrenched, current) => 
      current.coverageUniqueness > mostEntrenched.coverageUniqueness 
        ? current 
        : mostEntrenched
    );

    return {
      winnerId: winner.id,
      winnerMemory: winner,
      reasoning: `Highest coverage uniqueness (${winner.coverageUniqueness.toFixed(3)})`,
      confidence: 0.8 + (winner.coverageUniqueness * 0.2),  // Scale by entrenchment
      alternativeIds: memories.filter(m => m.id !== winner.id).map(m => m.id),
      strategy: 'entrenchment-highest'
    };
  }

  /**
   * Resolve by confidence
   * For factual conflicts where source reliability matters
   */
  private resolveByConfidence(
    memories: Memory[],
    group: ConflictGroup
  ): ResolutionResult {
    // Get assertion confidences from conflicts
    const avgConfidences = new Map<string, number>();
    
    for (const mem of memories) {
      const relatedConflicts = group.conflicts.filter(
        c => c.memoryA === mem.id || c.memoryB === mem.id
      );
      const avgConf = relatedConflicts.reduce((sum, c) => 
        sum + (c.assertions.a.confidence + c.assertions.b.confidence) / 2, 0
      ) / (relatedConflicts.length || 1);
      avgConfidences.set(mem.id, avgConf);
    }

    const winner = memories.reduce((highest, current) => {
      const currentConf = avgConfidences.get(current.id) || 0;
      const highestConf = avgConfidences.get(highest.id) || 0;
      return currentConf > highestConf ? current : highest;
    });

    return {
      winnerId: winner.id,
      winnerMemory: winner,
      reasoning: `Highest assertion confidence`,
      confidence: avgConfidences.get(winner.id) || 0.5,
      alternativeIds: memories.filter(m => m.id !== winner.id).map(m => m.id),
      strategy: 'confidence-highest'
    };
  }

  /**
   * Resolve by query context
   * Most complex - considers timeframe, authority, etc.
   */
  private resolveByContext(
    memories: Memory[],
    group: ConflictGroup,
    context: ResolutionContext
  ): ResolutionResult {
    // Calculate weighted scores
    const scores = memories.map(mem => {
      const entrenchment = mem.coverageUniqueness * this.weights.coverageEntrenchment;
      const confidence = this.getAvgConfidence(mem, group) * this.weights.confidence;
      const recency = this.calculateRecency(mem, context) * this.weights.recency;
      
      return {
        memory: mem,
        score: entrenchment + confidence + recency
      };
    });

    scores.sort((a, b) => b.score - a.score);
    const winner = scores[0].memory;
    const runnerUp = scores[1];
    
    // If scores are very close, ambiguous
    const confidence = runnerUp 
      ? scores[0].score / (scores[0].score + runnerUp.score)
      : 1.0;

    return {
      winnerId: winner.id,
      winnerMemory: winner,
      reasoning: `Weighted score: ${scores[0].score.toFixed(3)} (entrenchment × ${this.weights.coverageEntrenchment} + confidence × ${this.weights.confidence} + recency × ${this.weights.recency})`,
      confidence,
      alternativeIds: scores.slice(1).map(s => s.memory.id),
      strategy: 'contextual-query'
    };
  }

  /**
   * When resolution is ambiguous, preserve all
   */
  private resolveAmbiguous(
    memories: Memory[],
    group: ConflictGroup
  ): ResolutionResult {
    return {
      winnerId: null,
      reasoning: `Ambiguous conflict - preserving all ${memories.length} memories`,
      confidence: 0,
      alternativeIds: memories.map(m => m.id),
      strategy: 'ambiguous-preserve'
    };
  }

  private getAvgConfidence(mem: Memory, group: ConflictGroup): number {
    const related = group.conflicts.filter(c => 
      c.memoryA === mem.id || c.memoryB === mem.id
    );
    if (related.length === 0) return 0.5;
    return related.reduce((sum, c) => sum + c.severity, 0) / related.length;
  }

  private calculateRecency(mem: Memory, context: ResolutionContext): number {
    if (!context.timestamp) return 0.5;
    
    const age = context.timestamp - mem.timestamp;
    const maxAge = 24 * 60 * 60 * 1000;  // 24 hours
    
    // Recency score: 1.0 when new, decays to 0.0

    return Math.max(0, 1 - (age / maxAge));
  }
}

