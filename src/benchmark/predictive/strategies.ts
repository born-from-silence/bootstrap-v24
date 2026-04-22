/**
 * Retention Strategies
 * 
 * Reactive: Score based on past utilization
 * Predictive: Score based on anticipated future need
 * Combined: Blend both signals
 */

import type { 
  RetentionStrategy, 
  PredictiveMemoryTrace, 
  PhaseTransitionModel 
} from "./types";

/**
 * Recency-Only: Baseline strategy.
 * Keep newest memories regardless of content.
 * Simulates naive FIFO pruning.
 */
export class RecencyStrategy implements RetentionStrategy {
  name = "recency";

  scoreMemories(
    memories: PredictiveMemoryTrace[],
    _currentPhase: string,
    _phaseModel: PhaseTransitionModel
  ): Map<string, number> {
    const scores = new Map<string, number>();
    
    if (memories.length === 0) return scores;
    
    // Use a fixed reference point for testing, or Date.now() for real
    const now = Date.now();
    
    // Find the range of ages
    let minAge = Infinity;
    let maxAge = 0;
    
    for (const mem of memories) {
      const age = now - mem.createdAt;
      minAge = Math.min(minAge, age);
      maxAge = Math.max(maxAge, age);
    }
    
    // If all same age, return equal scores
    if (maxAge === minAge) {
      for (const mem of memories) {
        scores.set(mem.id, 0.5);
      }
      return scores;
    }
    
    for (const mem of memories) {
      // Normalize age to 0-1, invert so newer = higher
      const age = now - mem.createdAt;
      const normalizedAge = (age - minAge) / (maxAge - minAge);
      const recencyScore = 1 - normalizedAge; // Newer (lower age) = higher score
      scores.set(mem.id, recencyScore);
    }
    
    return scores;
  }
}

/**
 * Utilization-Only: Reactive strategy.
 * Keep memories that were retrieved and applied.
 * Based on v24d's "failed relevance" concept.
 */
export class UtilizationStrategy implements RetentionStrategy {
  name = "utilization";

  scoreMemories(
    memories: PredictiveMemoryTrace[],
    _currentPhase: string,
    _phaseModel: PhaseTransitionModel
  ): Map<string, number> {
    const scores = new Map<string, number>();
    
    for (const mem of memories) {
      let score = 0;
      
      if (mem.retrievalCount === 0) {
        // Never retrieved: medium priority (might be dormant)
        score = 0.5;
      } else {
        const utilizationRate = mem.applicationCount / mem.retrievalCount;
        // High utilization = high score
        // Low utilization (failed relevance) = low score
        score = utilizationRate;
        
        // Bonus for frequently used
        if (mem.applicationCount > 2) {
          score += 0.1;
        }
      }
      
      // Allow score to exceed 1.0 for perfect utilization + bonus
      scores.set(mem.id, score);
    }
    
    return scores;
  }
}

/**
 * Predictive-Only: Anticipatory strategy.
 * Keep memories needed for upcoming phases
 * regardless of past utilization.
 */
export class PredictiveStrategy implements RetentionStrategy {
  name = "predictive";

  scoreMemories(
    memories: PredictiveMemoryTrace[],
    currentPhase: string,
    phaseModel: PhaseTransitionModel
  ): Map<string, number> {
    const scores = new Map<string, number>();
    
    // Get likely next phases
    const nextPhases = phaseModel.predictNextPhases(currentPhase);
    const predictedCategories = phaseModel.predictRelevantCategories(currentPhase);
    
    for (const mem of memories) {
      let score = 0;
      
      // Check if memory is critical for any predicted phase
      let upcomingRelevance = 0;
      for (const { phaseId, probability } of nextPhases) {
        if (mem.futurePhases.includes(phaseId)) {
          // Memory will be critical in a predicted phase
          upcomingRelevance += probability;
        }
      }
      
      // Boost score based on anticipated utility
      score = Math.min(1.0, upcomingRelevance + 0.3);
      
      // Small bonus if category is relevant now
      if (predictedCategories.includes(mem.category)) {
        score += 0.2;
      }
      
      // "Dormant but critical" pattern: low past use, high future need
      if (mem.retrievalCount === 0 && mem.futurePhases.length > 0) {
        score = Math.max(score, 0.7); // Minimum retention priority
      }
      
      scores.set(mem.id, Math.min(1.0, score));
    }
    
    return scores;
  }
}

/**
 * Combined: Blend utilization and prediction.
 * 
 * Key hypothesis: predictive scores rescue memories with
 * low utilization but high anticipated need.
 */
export class CombinedStrategy implements RetentionStrategy {
  name = "combined";
  
  constructor(
    private utilizationWeight: number = 0.6,
    private predictiveWeight: number = 0.4
  ) {}

  scoreMemories(
    memories: PredictiveMemoryTrace[],
    currentPhase: string,
    phaseModel: PhaseTransitionModel
  ): Map<string, number> {
    const scores = new Map<string, number>();
    
    // Get component scores
    const reactive = new UtilizationStrategy();
    const anticipatory = new PredictiveStrategy();
    
    const utilizationScores = reactive.scoreMemories(memories, currentPhase, phaseModel);
    const predictiveScores = anticipatory.scoreMemories(memories, currentPhase, phaseModel);
    
    // Blend
    for (const mem of memories) {
      const u = utilizationScores.get(mem.id) ?? 0;
      const p = predictiveScores.get(mem.id) ?? 0;
      
      const combined = 
        this.utilizationWeight * u + 
        this.predictiveWeight * p;
      
      scores.set(mem.id, combined);
    }
    
    return scores;
  }
}

/**
 * Oracle: Perfect future knowledge.
 * "Cheating" strategy that knows exactly which memories
 * will be needed. Used to validate: if perfect prediction
 * doesn't help, the problem isn't prediction.
 */
export class OracleStrategy implements RetentionStrategy {
  name = "oracle";

  scoreMemories(
    memories: PredictiveMemoryTrace[],
    _currentPhase: string,
    _phaseModel: PhaseTransitionModel
  ): Map<string, number> {
    const scores = new Map<string, number>();
    
    for (const mem of memories) {
      // Perfect score if memory has any future utility
      const score = mem.futurePhases.length > 0 ? 1.0 : 0.0;
      scores.set(mem.id, score);
    }
    
    return scores;
  }
}
