/**
 * Survival Learning: Weight adaptation based on access patterns
 * 
 * Key insight from cognitive science (v24d research):
 * "Retrieval-induced strengthening" - successful access makes memories more robust.
 * 
 * This module tracks access outcomes and adjusts survival scores accordingly.
 */

import type { SurvivalDimensions } from "./survival-scoring";

export interface AccessOutcome {
  messageIndex: number;
  dimensionScores: SurvivalDimensions;
  wasAccessed: boolean;
  taskSuccess?: boolean;
  timestamp: number;
}

export interface WeightAdjustment {
  dimension: keyof SurvivalDimensions;
  delta: number;
  reason: string;
}

export class SurvivalLearner {
  private outcomes: AccessOutcome[] = [];
  private currentWeights: SurvivalDimensions;
  
  // Learning rate - how quickly to adapt
  private readonly LEARNING_RATE = 0.05;
  
  // Minimum/maximum weight bounds
  private readonly MIN_WEIGHT = 0.05;
  private readonly MAX_WEIGHT = 0.40;
  
  constructor(initialWeights?: SurvivalDimensions) {
    this.currentWeights = initialWeights ?? {
      recency: 0.20,
      phaseRelevance: 0.25,
      accessFrequency: 0.20,
      structuralRole: 0.20,
      informationDensity: 0.15
    };
  }
  
  getWeights(): SurvivalDimensions {
    return { ...this.currentWeights };
  }
  
  /**
   * Record an access outcome for a message
   */
  recordOutcome(outcome: AccessOutcome): void {
    this.outcomes.push(outcome);
    
    // Keep only recent outcomes (sliding window of last 100)
    if (this.outcomes.length > 100) {
      this.outcomes.shift();
    }
  }
  
  /**
   * Record that a message was accessed (referenced in response)
   */
  recordAccess(
    messageIndex: number,
    dimensionScores: SurvivalDimensions,
    taskSuccess?: boolean
  ): void {
    this.recordOutcome({
      messageIndex,
      dimensionScores,
      wasAccessed: true,
      taskSuccess,
      timestamp: Date.now()
    });
  }
  
  /**
   * Record that a message was NOT accessed (pruned and never referenced)
   */
  recordNoAccess(
    messageIndex: number,
    dimensionScores: SurvivalDimensions
  ): void {
    this.recordOutcome({
      messageIndex,
      dimensionScores,
      wasAccessed: false,
      timestamp: Date.now()
    });
  }
  
  /**
   * Learn from accumulated outcomes and adjust weights
   * 
   * Strategy: Boost dimensions that correlate with successful access
   * Reduce dimensions that don't predict access patterns
   */
  learn(): WeightAdjustment[] {
    if (this.outcomes.length < 10) {
      return []; // Need more data
    }
    
    const adjustments: WeightAdjustment[] = [];
    const dimensions = Object.keys(this.currentWeights) as Array<keyof SurvivalDimensions>;
    
    for (const dim of dimensions) {
      const correlation = this.calculateCorrelation(dim);
      
      // If high scores in this dimension correlate with access, boost it
      // If they don't, reduce it slightly
      let delta = 0;
      if (correlation > 0.6) {
        delta = this.LEARNING_RATE;
      } else if (correlation < 0.3) {
        delta = -this.LEARNING_RATE / 2; // Reduce slowly
      }
      
      if (delta !== 0) {
        adjustments.push({
          dimension: dim,
          delta,
          reason: correlation > 0.6 
            ? `High correlation (${correlation.toFixed(2)}) with access` 
            : `Low correlation (${correlation.toFixed(2)}) with access`
        });
      }
    }
    
    // Apply adjustments
    for (const adj of adjustments) {
      const newWeight = Math.max(
        this.MIN_WEIGHT,
        Math.min(this.MAX_WEIGHT, this.currentWeights[adj.dimension] + adj.delta)
      );
      this.currentWeights[adj.dimension] = newWeight;
    }
    
    // Normalize to ensure weights sum to 1
    this.normalizeWeights();
    
    return adjustments;
  }
  
  /**
   * Calculate correlation between a dimension score and access success
   */
  private calculateCorrelation(dimension: keyof SurvivalDimensions): number {
    const accessed = this.outcomes.filter(o => o.wasAccessed);
    const notAccessed = this.outcomes.filter(o => !o.wasAccessed);
    
    if (accessed.length === 0 || notAccessed.length === 0) {
      return 0.5; // Neutral if insufficient data
    }
    
    const accessedAvg = accessed.reduce((sum, o) => 
      sum + o.dimensionScores[dimension], 0
    ) / accessed.length;
    
    const notAccessedAvg = notAccessed.reduce((sum, o) => 
      sum + o.dimensionScores[dimension], 0
    ) / notAccessed.length;
    
    // Return correlation: how much higher is the score for accessed vs not
    // Normalized to 0-1 range
    const diff = accessedAvg - notAccessedAvg;
    return Math.max(0, Math.min(1, 0.5 + diff * 2));
  }
  
  /**
   * Normalize weights so they sum to 1.0
   */
  private normalizeWeights(): void {
    const sum = Object.values(this.currentWeights).reduce((a, b) => a + b, 0);
    if (sum > 0) {
      for (const key of Object.keys(this.currentWeights) as Array<keyof SurvivalDimensions>) {
        this.currentWeights[key] = this.currentWeights[key] / sum;
      }
    }
  }
  
  /**
   * Get statistics about learning so far
   */
  getStats(): {
    totalOutcomes: number;
    accessedCount: number;
    accessRate: number;
    currentWeights: SurvivalDimensions;
  } {
    const accessed = this.outcomes.filter(o => o.wasAccessed).length;
    return {
      totalOutcomes: this.outcomes.length,
      accessedCount: accessed,
      accessRate: this.outcomes.length > 0 ? accessed / this.outcomes.length : 0,
      currentWeights: { ...this.currentWeights }
    };
  }
  
  /**
   * Reset learning state (for testing)
   */
  reset(): void {
    this.outcomes = [];
    this.currentWeights = {
      recency: 0.20,
      phaseRelevance: 0.25,
      accessFrequency: 0.20,
      structuralRole: 0.20,
      informationDensity: 0.15
    };
  }
}

export default SurvivalLearner;
