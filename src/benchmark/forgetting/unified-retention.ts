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
import { SessionGraph } from "../../core/session-graph";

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

    const memoriesForStrategy = scored.map(s => ({
      id: s.id,
      content: s.content,
      category: s.category,
      createdAt: s.createdAt,
      lastRetrieved: s.lastRetrieved,
      retrievalCount: s.utilizationRate?.retrievalCount ?? s.retrievalCount,
      applicationCount: s.utilizationRate?.applicationCount ?? s.applicationCount,
      tokenEstimate: s.tokenEstimate,
    }));

    const strategy = strategies.find(s => s.name === this.config.strategy);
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
        this.memories.delete(id);
        tokensRemoved += memory.tokenEstimate;
      }
    }
    return tokensRemoved;
  }

  getTotalTokens(): number {
    return Array.from(this.memories.values())
      .reduce((sum, m) => sum + m.tokenEstimate, 0);
  }

  getMemoryStats(): {
    total: number;
    totalTokens: number;
    byCategory: Record<string, number>;
    avgUtilization: number;
    lowUtilizationCount: number;
  } {
    const all = Array.from(this.memories.values());
    const withRetrieval = all.filter(m => m.retrievalCount > 0);

    const byCategory: Record<string, number> = {};
    for (const m of all) {
      byCategory[m.category] = (byCategory[m.category] ?? 0) + 1;
    }

    return {
      total: all.length,
      totalTokens: this.getTotalTokens(),
      byCategory,
      avgUtilization: withRetrieval.length > 0
        ? withRetrieval.reduce((sum, m) => sum + (m.applicationCount / m.retrievalCount), 0) / withRetrieval.length
        : 0,
      lowUtilizationCount: withRetrieval.filter(
        m => m.retrievalCount > 3 && m.applicationCount / m.retrievalCount < 0.3
      ).length,
    };
  }

  getMemories(): Map<string, MemoryTrace> {
    return this.memories;
  }

  clear(): void {
    this.memories.clear();
  }
}

/**
 * Factory with fallback provider
 */
export function createRetentionManager(
  strategy: "fifo" | "lru" | "utilization" | "hybrid",
  tokenLimit: number = 1000
): UnifiedRetentionManager {
  return new UnifiedRetentionManager({
    strategy,
    tokenLimit,
    utilizationProvider: {
      getDecayScore: () => 0.5,
      getUtilizationRate: () => null,
    },
  });
}

/**
 * Create with custom provider (for integration tests)
 */
export function createRetentionManagerWithProvider(
  strategy: "fifo" | "lru" | "utilization" | "hybrid",
  tokenLimit: number,
  provider: UtilizationDecayProvider
): UnifiedRetentionManager {
  return new UnifiedRetentionManager({
    strategy,
    tokenLimit,
    utilizationProvider: provider,
  });
}
