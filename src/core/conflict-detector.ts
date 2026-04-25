/**
 * ConflictDetector: Semantic conflict detection for memory systems
 * 
 * Core insight from Session 55 research:
 * - Memories conflict when they share concepts but assert mutually exclusive properties
 * - Detection should be lightweight (storage-time) but resolution deferred (retrieval-time)
 * - Uses coverage uniqueness (v24a Session 60) as proxy for epistemic entrenchment
 * 
 * From AGM Belief Revision: Conflicts occur when K ∪ {φ} is inconsistent
 * From CRDTs: Mark conflicts, resolve at query time
 * From Memory Reconsolidation: Retrieval triggers conflict awareness
 */

export interface Memory {
  id: string;
  content: string;
  timestamp: number;
  coverageUniqueness: number;  // From v24a Session 60
  concepts: string[];  // Extracted concepts
  assertions: Assertion[];  // Structured claims
}

export interface Assertion {
  subject: string;
  predicate: string;
  object: string;
  confidence: number;  // 0-1
}

export interface Conflict {
  memoryA: string;
  memoryB: string;
  type: 'preference' | 'factual' | 'temporal' | 'contextual';
  severity: number;  // 0-1, based on mutual exclusivity
  sharedConcepts: string[];
  assertions: {
    a: Assertion;
    b: Assertion;
  };
}

export interface ConflictGroup {
  memories: string[];  // IDs of conflicting memories
  dominantConcept: string;  // What they conflict about
  conflicts: Conflict[];
}

export class ConflictDetector {
  /**
   * Detect conflicts between a new memory and existing memories
   * 
   * Strategy: Lightweight marker storage-time, heavy resolution retrieval-time
   * - Detect semantic overlap (shared concepts)
   * - Detect mutual exclusivity (contradictory assertions)
   * - Tag for later resolution
   */
  detectConflicts(
    newMemory: Memory,
    existingMemories: Memory[]
  ): Conflict[] {
    const conflicts: Conflict[] = [];

    for (const existing of existingMemories) {
      const conflict = this.checkPairwiseConflict(newMemory, existing);
      if (conflict) {
        conflicts.push(conflict);
      }
    }

    return conflicts;
  }

  /**
   * Check if two memories conflict
   * 
   * Conflicts occur when:
   * 1. Shared concepts (otherwise unrelated)
   * 2. Contradictory assertions (otherwise compatible)
   * 3. Overlapping validity (otherwise historical progression)
   */
  private checkPairwiseConflict(a: Memory, b: Memory): Conflict | null {
    // Check shared concepts
    const sharedConcepts = this.intersection(a.concepts, b.concepts);
    if (sharedConcepts.length === 0) {
      return null;  // No semantic overlap
    }

    // Check for contradictory assertions
    const contradictoryPairs = this.findContradictions(a.assertions, b.assertions);
    if (contradictoryPairs.length === 0) {
      return null;  // Compatible assertions
    }

    // Determine conflict type
    const type = this.classifyConflict(a, b, contradictoryPairs[0]);
    
    // Calculate severity (how mutually exclusive)
    const severity = this.calculateSeverity(contradictoryPairs[0]);

    return {
      memoryA: a.id,
      memoryB: b.id,
      type,
      severity,
      sharedConcepts,
      assertions: {
        a: contradictoryPairs[0].a,
        b: contradictoryPairs[0].b
      }
    };
  }

  /**
   * Find contradictory assertion pairs
   * 
   * Contradictions when:
   * - Same subject, same predicate
   * - Mutually exclusive objects
   */
  private findContradictions(
    assertionsA: Assertion[],
    assertionsB: Assertion[]
  ): Array<{a: Assertion, b: Assertion}> {
    const contradictions: Array<{a: Assertion, b: Assertion}> = [];

    for (const a of assertionsA) {
      for (const b of assertionsB) {
        if (this.isContradictory(a, b)) {
          contradictions.push({ a, b });
        }
      }
    }

    return contradictions;
  }

  /**
   * Check if two assertions are contradictory
   * 
   * Simple model: same subject + same predicate + different objects
   * Advanced: could use semantic similarity (love vs hate are opposites)
   */
  private isContradictory(a: Assertion, b: Assertion): boolean {
    return (
      a.subject === b.subject &&
      a.predicate === b.predicate &&
      a.object !== b.object
    );
  }

  /**
   * Classify conflict type
   * 
   * Types:
   * - preference: likes X vs likes Y (can change over time)
   * - factual: X is true vs X is false (verifiable)
   * - temporal: version A vs version B (time-bounded)
   * - contextual: true in context A vs context B
   */
  private classifyConflict(
    a: Memory,
    b: Memory,
    pair: {a: Assertion, b: Assertion}
  ): Conflict['type'] {
    const predicate = pair.a.predicate.toLowerCase();
    
    // Preference predicates
    if (['prefers', 'likes', 'enjoys', 'uses'].includes(predicate)) {
      return 'preference';
    }

    // Temporal/version predicates
    if (['is', 'equals', 'has'].includes(predicate) && 
        this.looksLikeVersion(pair.a.object, pair.b.object)) {
      return 'temporal';
    }

    // Factual predicates (can be verified)
    if (['is', 'equals', 'limit', 'rate'].includes(predicate)) {
      return 'factual';
    }

    return 'contextual';
  }

  /**
   * Calculate conflict severity
   * 
   * Based on:
   * - Assertion confidence (higher confidence = higher severity)
   * - Mutual exclusivity (clear alternative vs partial overlap)
   */
  private calculateSeverity(pair: {a: Assertion, b: Assertion}): number {
    const confidence = Math.min(pair.a.confidence, pair.b.confidence);
    const exclusivity = 1.0;  // Simplified: fully exclusive
    
    return confidence * exclusivity;
  }

  /**
   * Group conflicts into conflict groups
   * 
   * A group contains all memories that conflict on the same dominant concept
   */
  groupConflicts(conflicts: Conflict[]): ConflictGroup[] {
    const groups = new Map<string, ConflictGroup>();

    for (const conflict of conflicts) {
      const dominantConcept = this.findDominantConcept(conflict);
      
      if (!groups.has(dominantConcept)) {
        groups.set(dominantConcept, {
          memories: [],
          dominantConcept,
          conflicts: []
        });
      }

      const group = groups.get(dominantConcept)!;
      
      if (!group.memories.includes(conflict.memoryA)) {
        group.memories.push(conflict.memoryA);
      }
      if (!group.memories.includes(conflict.memoryB)) {
        group.memories.push(conflict.memoryB);
      }
      group.conflicts.push(conflict);
    }

    return Array.from(groups.values());
  }

  private intersection(a: string[], b: string[]): string[] {
    const setB = new Set(b);
    return a.filter(x => setB.has(x));
  }

  private looksLikeVersion(a: string, b: string): boolean {
    // Simple heuristic: contains numbers that differ
    const numA = a.match(/\d+/);
    const numB = b.match(/\d+/);
    return numA !== null && numB !== null && numA[0] !== numB[0];
  }

  private findDominantConcept(conflict: Conflict): string {
    // Return most specific shared concept
    return conflict.sharedConcepts[0] || 'unknown';
  }
}
