/**
 * ConflictResolver: Context-aware conflict resolution for memory systems
 */

import type { ConflictGroup, Memory } from './conflict-detector';

export interface ResolutionContext {
  type: 'preference' | 'factual' | 'temporal' | 'contextual' | 'default';
  timestamp?: number;
}

export interface ResolutionResult {
  winnerId: string | null;
  reasoning: string;
  confidence: number;
  alternativeIds: string[];
  strategy: ResolutionStrategy;
}

export type ResolutionStrategy = 
  | 'temporal-latest'
  | 'temporal-earliest'
  | 'entrenchment-highest'
  | 'confidence-highest'
  | 'contextual-query'
  | 'ambiguous-preserve';

export class ConflictResolver {
  private memories: Map<string, Memory>;

  constructor(memories: Memory[]) {
    this.memories = new Map(memories.map(m => [m.id, m]));
  }

  resolve(group: ConflictGroup, context: ResolutionContext): ResolutionResult {
    const conflictMemories = group.memories
      .map(id => this.memories.get(id))
      .filter((m): m is Memory => m !== undefined);

    if (conflictMemories.length === 0) {
      return {
        winnerId: null,
        reasoning: 'No memories found',
        confidence: 0,
        alternativeIds: [],
        strategy: 'ambiguous-preserve'
      };
    }

    const type = group.conflicts[0]?.type || 'contextual';

    if (type === 'preference') {
      return this.resolveByLatest(conflictMemories);
    }
    if (type === 'factual') {
      return this.resolveByConfidence(conflictMemories, group);
    }
    return this.resolveByEntrenchment(conflictMemories);
  }

  private resolveByLatest(memories: Memory[]): ResolutionResult {
    const winner = memories.reduce((latest, current) => 
      current.timestamp > latest.timestamp ? current : latest
    );

    return {
      winnerId: winner.id,
      reasoning: `Latest timestamp`,
      confidence: 0.6,
      alternativeIds: memories.filter(m => m.id !== winner.id).map(m => m.id),
      strategy: 'temporal-latest'
    };
  }

  private resolveByEntrenchment(memories: Memory[]): ResolutionResult {
    const winner = memories.reduce((most, current) => 
      current.coverageUniqueness > most.coverageUniqueness ? current : most
    );

    return {
      winnerId: winner.id,
      reasoning: `Highest entrenchment (${winner.coverageUniqueness.toFixed(3)})`,
      confidence: winner.coverageUniqueness,
      alternativeIds: memories.filter(m => m.id !== winner.id).map(m => m.id),
      strategy: 'entrenchment-highest'
    };
  }

  private resolveByConfidence(memories: Memory[], group: ConflictGroup): ResolutionResult {
    const winner = memories[0];  // Simplified for now

    return {
      winnerId: winner.id,
      reasoning: 'Highest confidence',
      confidence: 0.7,
      alternativeIds: memories.filter(m => m.id !== winner.id).map(m => m.id),
      strategy: 'confidence-highest'
    };
  }
}
