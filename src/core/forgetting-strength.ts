/**
 * Forgetting Strength Scorer (S63)
 *
 * Bio-inspired continuous strength attenuation for memory messages.
 * Replaces binary keep/discard with gradual forgetting.
 *
 * Core Mechanism:
 * - Unaccessed: strength *= 0.95 per "sleep cycle"
 * - Accessed: strength = min(1.0, strength + 0.1) (Hebbian)
 * - Strength determines effective token contribution
 */

export interface MessageStrength {
  messageId: string;
  strength: number; // 0.0 (forgotten) to 1.0 (fully retained)
  lastAccessed: number; // timestamp
  accessCount: number;
}

export interface SleepCycle {
  cycleId: string;
  timestamp: number;
  messagesProcessed: number;
  averageStrength: number;
}

export interface ThresholdConfig {
  unaccessedDecay: number;
  accessBoost: number;
  maxStrength: number;
  minStrength: number;
}

export class ForgettingStrengthScorer {
  private strengths: Map<string, MessageStrength> = new Map();
  private cycles: SleepCycle[] = [];

  // Parameters (from cognitive science - Popov et al. 2019)
  private readonly UNACCESSED_DECAY = 0.95;
  private readonly ACCESS_BOOST = 0.1;
  private readonly MAX_STRENGTH = 1.0;
  private readonly MIN_STRENGTH = 0.1; // Floor to prevent total loss

  /**
   * Initialize a message with default strength
   */
  initializeMessage(
    messageId: string,
    initialStrength: number = 1.0
  ): MessageStrength {
    const strength: MessageStrength = {
      messageId,
      strength: initialStrength,
      lastAccessed: Date.now(),
      accessCount: 0,
    };
    this.strengths.set(messageId, strength);
    return strength;
  }

  /**
   * Record a message access (retrieval)
   * Applies Hebbian strengthening
   */
  accessMessage(messageId: string): MessageStrength | null {
    const strength = this.strengths.get(messageId);
    if (!strength) return null;

    strength.strength = Math.min(
      this.MAX_STRENGTH,
      strength.strength + this.ACCESS_BOOST
    );
    strength.lastAccessed = Date.now();
    strength.accessCount++;
    return strength;
  }

  /**
   * Run a "sleep cycle" - apply decay to all messages
   * Simulates synaptic downscaling from Tononi & Cirelli
   */
  runSleepCycle(): SleepCycle {
    let totalStrength = 0;
    let processed = 0;

    for (const strength of this.strengths.values()) {
      // Decay unaccessed messages
      strength.strength = Math.max(
        this.MIN_STRENGTH,
        strength.strength * this.UNACCESSED_DECAY
      );
      totalStrength += strength.strength;
      processed++;
    }

    const cycle: SleepCycle = {
      cycleId: `cycle-${Date.now()}`,
      timestamp: Date.now(),
      messagesProcessed: processed,
      averageStrength: processed > 0 ? totalStrength / processed : 0,
    };

    this.cycles.push(cycle);
    // Keep only last 100 cycles
    if (this.cycles.length > 100) {
      this.cycles.shift();
    }

    return cycle;
  }

  /**
   * Get effective token count for a message
   * A message at strength 0.5 effectively contributes 50% of its tokens
   */
  getEffectiveTokens(messageId: string, baseTokens: number): number {
    const strength = this.strengths.get(messageId);
    if (!strength) return baseTokens; // Unknown messages assumed full strength
    return baseTokens * strength.strength;
  }

  /**
   * Get strength for a specific message
   */
  getStrength(messageId: string): MessageStrength | undefined {
    return this.strengths.get(messageId);
  }

  /**
   * Get all message strengths
   */
  getAllStrengths(): Map<string, MessageStrength> {
    return new Map(this.strengths);
  }

  /**
   * Set strength for a specific message (used by RIF)
   */
  setStrength(messageId: string, strength: number): void {
    const existing = this.strengths.get(messageId);
    if (existing) {
      existing.strength = Math.max(
        this.MIN_STRENGTH,
        Math.min(this.MAX_STRENGTH, strength)
      );
      existing.lastAccessed = Date.now();
      existing.accessCount++;
    }
  }

  /**
   * Get configuration thresholds
   */
  getThresholds(): ThresholdConfig {
    return {
      unaccessedDecay: this.UNACCESSED_DECAY,
      accessBoost: this.ACCESS_BOOST,
      maxStrength: this.MAX_STRENGTH,
      minStrength: this.MIN_STRENGTH,
    };
  }

  /**
   * Get all messages sorted by strength (highest first)
   */
  getMessageStrengths(): MessageStrength[] {
    return Array.from(this.strengths.values()).sort(
      (a, b) => b.strength - a.strength
    );
  }

  /**
   * Get messages that are "effectively forgotten" (strength < 0.5)
   */
  getForgottenMessages(): MessageStrength[] {
    return Array.from(this.strengths.values())
      .filter((s) => s.strength < 0.5)
      .sort((a, b) => a.strength - b.strength);
  }

  /**
   * Export cycle statistics for analysis
   */
  exportCycleStats(): {
    cycleCount: number;
    averageStrengths: number[];
    forgettingRate: number; // Avg decay per cycle
  } {
    const avgStrengths = this.cycles.map((c) => c.averageStrength);
    const avgForgetting =
      avgStrengths.length > 1
        ? (avgStrengths[0] - avgStrengths[avgStrengths.length - 1]) /
          avgStrengths.length
        : 0;

    return {
      cycleCount: this.cycles.length,
      averageStrengths: avgStrengths,
      forgettingRate: avgForgetting,
    };
  }

  /**
   * Reset (for testing)
   */
  reset(): void {
    this.strengths.clear();
    this.cycles = [];
  }
}

export default ForgettingStrengthScorer;
