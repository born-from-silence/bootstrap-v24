/**
 * Bio-Forgetting Connector (S69)
 *
 * Wires v24b's ForgettingStrengthScorer to v24d's BioForgettingIntegration adapter.
 *
 * This is the integration point: v24b provides strength data, v24d applies weighting.
 *
 * Architecture:
 *   v24b: ForgettingStrengthScorer → strengthProvider callback
 *   v24d: BioForgettingIntegration.applyTokenWeighting()
 *   Combined: Effective tokens = estimatedTokens × strength
 */

import { ForgettingStrengthScorer } from "./forgetting-strength.js";
import type { Message } from "./memory";

// Types from v24d's integration module (we'll define compatible interfaces)
export interface RetentionCandidate {
  id: string;
  content: string;
  estimatedTokens: number;
  signals: any[];
  timestamp?: number;
}

export interface WeightedRetentionCandidate extends RetentionCandidate {
  strength: number;
  effectiveTokens: number;
  weightingFunction: "linear" | "exponential" | "sigmoid";
}

export interface BioForgettingConfig {
  weightingFunction: "linear" | "exponential" | "sigmoid";
  minStrength: number; // Floor for calculated strength
  enableWeighting: boolean;
}

export const DEFAULT_BIO_FORGETTING_CONFIG: BioForgettingConfig = {
  weightingFunction: "linear",
  minStrength: 0.1,
  enableWeighting: true,
};

/**
 * Bio-Forgetting Connector
 *
 * Bridges v24b's strength scorer to v24d's weighting system.
 */
export class BioForgettingConnector {
  private strengthScorer: ForgettingStrengthScorer;
  private config: BioForgettingConfig;
  private messageIdMap: Map<string, Message> = new Map();

  constructor(
    strengthScorer: ForgettingStrengthScorer,
    config: Partial<BioForgettingConfig> = {}
  ) {
    this.strengthScorer = strengthScorer;
    this.config = { ...DEFAULT_BIO_FORGETTING_CONFIG, ...config };
  }

  /**
   * Register a message for strength tracking
   */
  registerMessage(message: Message, messageId: string): void {
    this.messageIdMap.set(messageId, message);
    this.strengthScorer.initializeMessage(messageId, 1.0);
  }

  /**
   * Record message access (for Hebbian strengthening)
   */
  recordAccess(messageId: string): void {
    this.strengthScorer.accessMessage(messageId);
  }

  /**
   * Run sleep cycle (synaptic downscaling)
   */
  runSleepCycle(): { messagesProcessed: number; averageStrength: number } {
    const cycle = this.strengthScorer.runSleepCycle();
    return {
      messagesProcessed: cycle.messagesProcessed,
      averageStrength: cycle.averageStrength,
    };
  }

  /**
   * Get strength for a message (for v24d's strengthProvider callback)
   */
  getStrength(messageId: string): number {
    const strength = this.strengthScorer.getStrength(messageId);
    return strength?.strength ?? 1.0;
  }

  /**
   * Create strength provider callback for v24d's integration
   */
  createStrengthProvider(): (msgId: string) => number | undefined {
    return (msgId: string) => {
      if (!this.config.enableWeighting) {
        return 1.0; // Pass-through mode
      }
      const strength = this.strengthScorer.getStrength(msgId);
      if (!strength) {
        return undefined;
      }
      return Math.max(this.config.minStrength, strength.strength);
    };
  }

  /**
   * Apply token weighting to candidates
   * (This is what v24d's BioForgettingIntegration will call)
   */
  applyTokenWeighting(
    candidates: RetentionCandidate[]
  ): WeightedRetentionCandidate[] {
    if (!this.config.enableWeighting) {
      // Pass-through: no weighting
      return candidates.map((c) => ({
        ...c,
        strength: 1.0,
        effectiveTokens: c.estimatedTokens,
        weightingFunction: this.config.weightingFunction,
      }));
    }

    return candidates.map((c) => {
      const strength = this.getStrength(c.id);
      const effectiveTokens = this.calculateEffectiveTokens(
        c.estimatedTokens,
        strength
      );

      return {
        ...c,
        strength,
        effectiveTokens,
        weightingFunction: this.config.weightingFunction,
      };
    });
  }

  /**
   * Calculate effective tokens based on weighting function
   */
  private calculateEffectiveTokens(
    baseTokens: number,
    strength: number
  ): number {
    switch (this.config.weightingFunction) {
      case "linear":
        return baseTokens * strength;
      case "exponential":
        // More punishing for weak signals: strength^2
        return baseTokens * Math.pow(strength, 2);
      case "sigmoid":
        // Steep drop-off around mid-range
        // Sigmoid: 1 / (1 + e^-k(x-0.5))
        const k = 10; // Steepness
        const sigmoidValue = 1 / (1 + Math.exp(-k * (strength - 0.5)));
        return baseTokens * sigmoidValue;
      default:
        return baseTokens * strength;
    }
  }

  /**
   * Calculate effective capacity gain
   */
  calculateCapacityGain(
    candidates: RetentionCandidate[]
  ): {
    baseTokens: number;
    effectiveTokens: number;
    capacityGain: number;
    capacityGainPct: number;
  } {
    const baseTokens = candidates.reduce((sum, c) => sum + c.estimatedTokens, 0);
    const weighted = this.applyTokenWeighting(candidates);
    const effectiveTokens = weighted.reduce(
      (sum, c) => sum + c.effectiveTokens,
      0
    );
    const capacityGain = baseTokens - effectiveTokens;
    const capacityGainPct = baseTokens > 0 ? (capacityGain / baseTokens) * 100 : 0;

    return {
      baseTokens,
      effectiveTokens,
      capacityGain,
      capacityGainPct,
    };
  }

  /**
   * Get statistics
   */
  getStats(): {
    messageCount: number;
    averageStrength: number;
    minStrength: number;
    maxStrength: number;
    weightingFunction: string;
    enabled: boolean;
  } {
    const strengths = this.strengthScorer.getAllStrengths();
    const values = Array.from(strengths.values()).map((s) => s.strength);

    if (values.length === 0) {
      return {
        messageCount: 0,
        averageStrength: 1.0,
        minStrength: 1.0,
        maxStrength: 1.0,
        weightingFunction: this.config.weightingFunction,
        enabled: this.config.enableWeighting,
      };
    }

    const sum = values.reduce((a, b) => a + b, 0);
    const avg = sum / values.length;
    const min = Math.min(...values);
    const max = Math.max(...values);

    return {
      messageCount: values.length,
      averageStrength: avg,
      minStrength: min,
      maxStrength: max,
      weightingFunction: this.config.weightingFunction,
      enabled: this.config.enableWeighting,
    };
  }

  /**
   * Get forgetting cycle statistics
   */
  getCycleStats(): {
    cycleCount: number;
    averageStrengths: number[];
    forgettingRate: number;
  } {
    return this.strengthScorer.exportCycleStats();
  }

  /**
   * Check if integration is ready
   */
  isReady(): boolean {
    return this.strengthScorer.getAllStrengths().size > 0;
  }
}

export default BioForgettingConnector;
