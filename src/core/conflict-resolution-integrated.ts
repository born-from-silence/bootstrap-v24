/**
 * Conflict Resolution (Revised) - Session 56 v2
 * 
 * CRITICAL FINDING from v24c Session 16:
 * - Phase 1 survival scores (r=0.070 with utility) - NEAR ZERO
 * - Phase 2 coverageUniqueness alone (r=0.791) - STRONG
 * - Combined survival × coverage (r=0.293) - DILUTED
 * 
 * REVISED ARCHITECTURE:
 * - Phase 1 selects episodes to KEEP (coverage × decay × boost)
 * - Phase 2 recalculates coverage FROM SURVIVORS ONLY
 * - Conflict resolution uses PURE COVERAGE, not survival scores
 * 
 * This validates our epistemic entrenchment finding:
 * - coverageUniqueness = structural entrenchment ✓
 * - survivalScore ≠ utility (v24c falsified)
 */

import { ConflictDetector } from './conflict-detector';
import type { ConflictGroup, Memory } from './conflict-detector';
import { ConflictResolver } from './conflict-resolver';
import type { ResolutionContext, ResolutionResult } from './conflict-resolver';

export interface Phase1Output {
  id: string;
  content: string;
  timestamp: number;
  concepts: string[];
  assertions: Array<{ subject: string; predicate: string; object: string; confidence: number }>;
  // NO survival score - v24c Session 16 found they dilute utility signal
  // Phase 2 will recalculate coverage from survivors
}

export interface Phase2Input {
  memories: Memory[];
  // Pure coverageUniqueness calculated from survivors only
  // This gives r=0.791 with utility (v24c Session 16)
}

export class ConflictResolutionPipeline {
  private detector: ConflictDetector;
  
  constructor() {
    this.detector = new ConflictDetector();
  }

  /**
   * INTEGRATED PIPELINE (Revised per v24c Session 16)
   * 
   * Step 1: Phase 1 selects survivors (uses decay/boost for pruning)
   * Step 2: Phase 2 recalculates coverage from survivors only
   * Step 3: Conflict resolution uses PURE coverage (not survival-weighted)
   */
  processSurvivors(
    survivors: Phase1Output[],
    queryContext: ResolutionContext
  ): ResolutionResult[] {
    // Convert to Memory format with PURE coverage recalculation
    const memories = this.phase2Recalculate(survivors);
    
    // Detect conflicts among survivors
    const conflictGroups = this.detectAllConflicts(memories);
    
    // Resolve using PURE coverage as entrenchment
    const resolver = new ConflictResolver(memories);
    const resolutions = conflictGroups.map(group => 
      resolver.resolve(group, queryContext)
    );
    
    return resolutions;
  }

  /**
   * PHASE 2 RECALCULATION (Critical per v24c Session 16)
   * 
   * Recalculate coverageUniqueness FROM SURVIVORS ONLY
   * Do NOT use Phase 1 survival scores - they dilute the signal
   * 
   * v24c finding: coverage alone → r=0.791
   *                survival × coverage → r=0.293
   */
  private phase2Recalculate(survivors: Phase1Output[]): Memory[] {
    // Build concept index from survivors ONLY
    const conceptOccurrences = new Map<string, number>();
    
    for (const survivor of survivors) {
      for (const concept of survivor.concepts) {
        conceptOccurrences.set(concept, (conceptOccurrences.get(concept) || 0) + 1);
      }
    }
    
    // Calculate coverageUniqueness for each survivor
    return survivors.map(s => {
      const uniqueConcepts = s.concepts.filter(c => 
        (conceptOccurrences.get(c) || 0) === 1
      );
      
      const coverageUniqueness = s.concepts.length > 0 
        ? uniqueConcepts.length / s.concepts.length
        : 0;
      
      return {
        id: s.id,
        content: s.content,
        timestamp: s.timestamp,
        coverageUniqueness,
        concepts: s.concepts,
        assertions: s.assertions.map(a => ({
          subject: a.subject,
          predicate: a.predicate,
          object: a.object,
          confidence: a.confidence
        }))
      };
    });
  }

  /**
   * Detect all conflicts among a set of memories
   */
  private detectAllConflicts(memories: Memory[]): ConflictGroup[] {
    const allConflicts = [];
    
    for (let i = 0; i < memories.length; i++) {
      const newMem = memories[i];
      const existing = memories.slice(0, i);
      const conflicts = this.detector.detectConflicts(newMem, existing);
      
      if (conflicts.length > 0) {
        const groups = this.detector.groupConflicts(conflicts);
        allConflicts.push(...groups);
      }
    }
    
    return allConflicts;
  }

  /**
   * Get resolution with metadata
   */
  getResolutionMetadata(resolutions: ResolutionResult[]): {
    totalConflicts: number;
    resolved: number;
    ambiguous: number;
    avgConfidence: number;
  } {
    const total = resolutions.length;
    const resolved = resolutions.filter(r => r.winnerId !== null).length;
    const ambiguous = total - resolved;
    const avgConfidence = total > 0 
      ? resolutions.reduce((sum, r) => sum + r.confidence, 0) / total
      : 0;
    
    return {
      totalConflicts: total,
      resolved,
      ambiguous,
      avgConfidence
    };
  }
}

export type { ResolutionContext, ResolutionResult };
