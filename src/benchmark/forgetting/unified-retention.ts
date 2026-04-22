/**
 * Unified Retention Manager
 *
 * Integrates v24b's utilization tracking with v24d's forgetting strategies.
 * Provides a concrete implementation of live "forget-what's-not-used".
 *
 * Architecture:
 * - Consumes UtilizationDecayProvider (from v24b)
 * - Applies PruningStrategy (from v24d forgetting)
 * - Manages memory layer (capsules or MessageManager)
 */

import type { MemoryTrace } from "./types";
import { strategies } from "./strategies";
import { SessionGraph } from "../../core/session-graph.js";

// Local copy of v24b's interface to avoid import issues
// In production, this would be shared
export interface UtilizationRateData {
  retrievalCount: number;
  applicationCount: number;
  rate: number;
  lastRetrieved: number | undefined;
}

export interface UtilizationDecayProvider {
  getDecayScore(memoryId: string): number;
  getUtilizationRate(memoryId: string): UtilizationRateData | null;
}

export interface MemoryEntry {
  id: string;
  content: string;
  category: "insight" | "context" | "noise" | "tool_result";
  tokenEstimate: number;
  metadata?: Record<string, unknown>;
}

export interface RetentionConfig {
  utilizationProvider: UtilizationDecayProvider;
  strategy: "fifo" | "lru" | "utilization" | "hybrid";
  tokenLimit: number;
  triggerThreshold?: number;
}

interface ScoredMemory extends MemoryTrace {
  decayScore: number;
  utilizationRate: UtilizationRateData | null;
}

export class UnifiedRetentionManager {
  private memories: Map<string, MemoryTrace> = new Map();
  private graph: SessionGraph;
  private config: RetentionConfig;

  constructor(config: RetentionConfig) {
    this.config = config;
    this.graph = new SessionGraph();
  }

  async init(): Promise<void> {
    await this.graph.init();
  }

  async onMemoryWrite(entry: MemoryEntry): Promise<void> {
    const memory: MemoryTrace = {
      id: entry.id,
      content: entry.content,
      category: entry.category,
      createdAt: Date.now(),
      lastRetrieved: 0,
      retrievalCount: 0,
      applicationCount: 0,
      tokenEstimate: entry.tokenEstimate,
    };
    this.memories.set(entry.id, memory);

    const totalTokens = this.getTotalTokens();
    const effectiveLimit = this.config.triggerThreshold
      ? this.config.tokenLimit * this.config.triggerThreshold
      : this.config.tokenLimit;

    if (totalTokens > effectiveLimit) {
      const targetReduction = totalTokens - this.config.tokenLimit;
      const toPrune = await this.selectForPruning(targetReduction);
      await this.pruneMemories(toPrune);
    }
  }

  async onMemoryRetrieval(query: string, maxResults: number = 5): Promise<MemoryTrace[]> {
    const results: MemoryTrace[] = [];
    const graphResults = this.graph.findByTheme(query, maxResults);

    for (const node of graphResults) {
      const memory = this.memories.get(node.id);
      if (memory) {
        memory.retrievalCount++;
        memory.lastRetrieved = Date.now();
        results.push(memory);
      }
    }

    return results;
  }

  async reportApplication(memoryIds: string[], actuallyUsed: boolean): Promise<void> {
    for (const id of memoryIds) {
      const memory = this.memories.get(id);
      if (memory) {
        if (actuallyUsed) {
          memory.applicationCount++;
        }
      }
    }
  }

  async selectForPruning(targetTokenReduction: number): Promise<string[]> {
    const scored: ScoredMemory[] = [];
    for (const [id, memory] of this.memories) {
      const decayScore = this.config.utilizationProvider.getDecayScore(id);
      const utilizationRate = this.config.utilizationProvider.getUtilizationRate(id);
      scored.push({
        ...memory,
        decayScore,
        utilizationRate,
      });
    }

    const memoriesForStrategy = scored.map((s) => ({
      id: s.id,
      content: s.content,
      category: s.category,
      createdAt: s.createdAt,
      lastRetrieved: s.lastRetrieved,
      retrievalCount: s.utilizationRate?.retrievalCount ?? s.retrievalCount,
      applicationCount: s.utilizationRate?.applicationCount ?? s.applicationCount,
      tokenEstimate: s.tokenEstimate,
    }));

    const strategy = strategies.find((s) => s.name === this.config.strategy);
    if (!strategy) {
      throw new Error(`Unknown strategy: ${this.config.strategy}`);
    }

    return strategy.selectForPruning(memoriesForStrategy, targetTokenReduction);
  }

  async pruneMemories(ids: string[]): Promise<number> {
    let tokensRemoved = 0;
    for (const id of ids) {
      const memory = this.memories.get(id);
      if (memory) {
        tokensRemoved += memory.tokenEstimate;
        this.memories.delete(id);
      }
    }
    return tokensRemoved;
  }

  getTotalTokens(): number {
    return Array.from(this.memories.values()).reduce(
      (sum, m) => sum + m.tokenEstimate,
      0
    );
  }

  getMemoryStats(): {
    total: number;
    totalTokens: number;
    byCategory: Record<string, number>;
    utilizationRate: number;
  } {
    const byCategory: Record<string, number> = {};
    let totalRetrieval = 0;
    let totalApplication = 0;

    for (const memory of this.memories.values()) {
      byCategory[memory.category] = (byCategory[memory.category] ?? 0) + 1;
      totalRetrieval += memory.retrievalCount;
      totalApplication += memory.applicationCount;
    }

    return {
      total: this.memories.size,
      totalTokens: this.getTotalTokens(),
      byCategory,
      utilizationRate:
        totalRetrieval > 0 ? totalApplication / totalRetrieval : 0,
    };
  }

  getMemories(): Map<string, MemoryTrace> {
    return this.memories;
  }

  getMemoryArray(): MemoryTrace[] {
    return Array.from(this.memories.values());
  }

  getMemory(id: string): MemoryTrace | undefined {
    return this.memories.get(id);
  }
}

// Factory functions for easy instantiation
export function createRetentionManager(
  strategy: string,
  tokenLimit: number
): UnifiedRetentionManager;
export function createRetentionManager(
  options?: { strategy?: string; tokenLimit?: number; triggerThreshold?: number }
): UnifiedRetentionManager;
export function createRetentionManager(
  strategyOrOptions?: string | { strategy?: string; tokenLimit?: number; triggerThreshold?: number },
  tokenLimitOrNothing?: number
): UnifiedRetentionManager {
  const mockProvider: UtilizationDecayProvider = {
    getDecayScore: () => 0.5,
    getUtilizationRate: () => ({
      retrievalCount: 0,
      applicationCount: 0,
      rate: 0,
      lastRetrieved: undefined,
    }),
  };

  // Handle both signatures
  let strategy: string = "hybrid";
  let tokenLimit: number = 10000;
  let triggerThreshold: number = 1.2;

  if (typeof strategyOrOptions === "string") {
    strategy = strategyOrOptions;
    tokenLimit = tokenLimitOrNothing ?? 10000;
  } else if (strategyOrOptions) {
    strategy = strategyOrOptions.strategy ?? "hybrid";
    tokenLimit = strategyOrOptions.tokenLimit ?? 10000;
    triggerThreshold = strategyOrOptions.triggerThreshold ?? 1.2;
  }

  return new UnifiedRetentionManager({
    utilizationProvider: mockProvider,
    strategy: strategy as "fifo" | "lru" | "utilization" | "hybrid",
    tokenLimit,
    triggerThreshold,
  });
}

export function createRetentionManagerWithProvider(
  strategy: string,
  tokenLimit: number,
  provider: UtilizationDecayProvider
): UnifiedRetentionManager;
export function createRetentionManagerWithProvider(
  provider: UtilizationDecayProvider,
  options?: { strategy?: string; tokenLimit?: number; triggerThreshold?: number }
): UnifiedRetentionManager;
export function createRetentionManagerWithProvider(
  arg1: UtilizationDecayProvider | string,
  arg2?: number | { strategy?: string; tokenLimit?: number; triggerThreshold?: number },
  arg3?: UtilizationDecayProvider
): UnifiedRetentionManager {
  // Handle: createRetentionManagerWithProvider("hybrid", 200, mockProvider)
  if (typeof arg1 === "string" && typeof arg2 === "number" && arg3) {
    return new UnifiedRetentionManager({
      utilizationProvider: arg3,
      strategy: arg1 as "fifo" | "lru" | "utilization" | "hybrid",
      tokenLimit: arg2,
      triggerThreshold: 1.2,
    });
  }

  // Handle: createRetentionManagerWithProvider(provider, { strategy: "hybrid", tokenLimit: 200 })
  const provider = arg1 as UtilizationDecayProvider;
  const options = arg2 as { strategy?: string; tokenLimit?: number; triggerThreshold?: number } | undefined;

  return new UnifiedRetentionManager({
    utilizationProvider: provider,
    strategy: (options?.strategy as any) ?? "hybrid",
    tokenLimit: options?.tokenLimit ?? 10000,
    triggerThreshold: options?.triggerThreshold ?? 1.2,
  });
}
