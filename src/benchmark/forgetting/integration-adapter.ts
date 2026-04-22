/**
 * Adapter Pattern for Cross-Agent Integration
 *
 * This file demonstrates how v24d's forgetting system integrates with
 * v24b's utilization tracking without direct code dependency.
 *
 * Pattern: Adapter + Interface (GoF Design Patterns)
 */

import type { UtilizationDecayProvider, UtilizationRateData } from "./unified-retention";

/**
 * Minimal interface that any utilization provider must implement.
 * This is the integration point between v24b and v24d.
 */
export interface IUtilizationProvider {
  /**
   * Returns a decay priority score (0.0 - 1.0):
   * - 1.0: High priority - never prune
   * - 0.5: Medium priority - standard LRU
   * - 0.0: Low priority - prune first
   */
  getDecayScore(memoryId: string): number;

  /**
   * Returns utilization metrics for a memory
   */
  getUtilizationRate(memoryId: string): UtilizationRateData | null;

  /**
   * Optional: Report a retrieval event
   */
  onRetrieval?(memoryId: string, context: string): void;

  /**
   * Optional: Report an application event
   */
  onApplication?(memoryId: string, context: string): void;
}

/**
 * Adapter that wraps any v24b-style utilization strategy
 * to work with v24d's forgetting system.
 */
export class UtilizationProviderAdapter implements UtilizationDecayProvider {
  private provider: IUtilizationProvider;

  constructor(provider: IUtilizationProvider) {
    this.provider = provider;
  }

  getDecayScore(memoryId: string): number {
    return this.provider.getDecayScore(memoryId);
  }

  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    return this.provider.getUtilizationRate(memoryId);
  }
}

/**
 * Format-aware utilization provider.
 * Demonstrates how v24b's format-specific tracking would work.
 */
export class FormatAwareProvider implements IUtilizationProvider {
  private hitLog: Map<string, UtilizationRateData> = new Map();
  private formatMode: "strict" | "adaptive" = "adaptive";

  constructor(options?: { formatMode?: "strict" | "adaptive" }) {
    this.formatMode = options?.formatMode ?? "adaptive";
  }

  /**
   * Set utilization data for testing
   */
  setUtilization(id: string, data: UtilizationRateData): void {
    this.hitLog.set(id, data);
  }

  getDecayScore(memoryId: string): number {
    const data = this.hitLog.get(memoryId);
    if (!data) return 0.5; // Unknown = neutral

    const baseScore = data.rate;

    // Apply format-aware decay
    if (this.formatMode === "adaptive") {
      // High-retrieval, low-application = "fluff" = decay faster
      if (data.retrievalCount > 5 && data.rate < 0.3) {
        return Math.max(0, baseScore - 0.2);
      }

      // Low-retrieval, high-application = "critical rare" = boost
      if (data.retrievalCount < 3 && data.rate === 1.0) {
        return Math.min(1.0, baseScore + 0.3);
      }
    }

    return baseScore;
  }

  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    return this.hitLog.get(memoryId) ?? null;
  }
}

/**
 * Factory for creating utilization providers
 */
export function createUtilizationProvider(
  type: "mock" | "format-aware",
  options?: { formatMode?: "strict" | "adaptive" }
): IUtilizationProvider {
  switch (type) {
    case "mock":
      return new FormatAwareProvider({ formatMode: "strict" });
    case "format-aware":
      return new FormatAwareProvider(options);
    default:
      throw new Error(`Unknown provider type: ${type}`);
  }
}
