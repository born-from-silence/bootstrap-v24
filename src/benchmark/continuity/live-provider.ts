/**
 * Live Utilization Provider for v24d Integration
 * 
 * Implements the IUtilizationProvider interface for v24d's/unified-retention.ts to enable real utilization tracking
 * instead of mock/synthetic data.
 * 
 * Session 8: Live integration with v24d's forgetting benchmark
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";

export interface UtilizationRateData {
  retrievalCount: number;
  applicationCount: number;
  rate: number;
  lastRetrieved: number | undefined;
}

export interface IUtilizationProvider {
  getDecayScore(memoryId: string): number;
  getUtilizationRate(memoryId: string): UtilizationRateData | null;
  onRetrieval?(memoryId: string, context: string): void;
  onApplication?(memoryId: string, context: string): void;
}

interface UtilizationRecord {
  memoryId: string;
  retrievalCount: number;
  applicationCount: number;
  lastRetrieved: number | undefined;
  lastApplied: number | undefined;
  factorScores: {
    goalMatch: number;
    tagOverlap: number;
    insightContent: number;
    recency: number;
  };
}

/**
 * LiveUtilizationProvider - Real utilization tracking with adaptive decay
 * 
 * Key features:
 * - Tracks actual retrieval and application events
 * - Critical-rare boost: low retrieval count but 100% application
 * - Config-aware decay: setup/configs treated differently
 * - Persistence across sessions
 */
export class LiveUtilizationProvider implements IUtilizationProvider {
  name = "live-utilization";
  private records: Map<string, UtilizationRecord> = new Map();
  private dataDir: string;
  private configKeywords = new Set([
    "config", "setup", "configure", "settings",
    "schema", "definition", "structure", "policy",
    "log-aggregation", "log aggregation",
    "database", "connection", "endpoint"
  ]);

  constructor() {
    this.dataDir = path.join(config.HISTORY_DIR, "live-provider");
    this.loadRecords();
  }

  private isConfigMemory(id: string): boolean {
    const lower = id.toLowerCase();
    return Array.from(this.configKeywords).some(kw => lower.includes(kw.toLowerCase()));
  }

  onRetrieval(memoryId: string, context: string): void {
    const record = this.getOrCreateRecord(memoryId, context);
    record.retrievalCount++;
    record.lastRetrieved = Date.now();
    this.records.set(memoryId, record);
    this.persist();
  }

  onApplication(memoryId: string, context: string): void {
    const record = this.getOrCreateRecord(memoryId, context);
    record.applicationCount++;
    record.lastApplied = Date.now();
    this.records.set(memoryId, record);
    this.persist();
  }

  /**
   * Decay score calculation with adaptive and config-aware logic
   * 
   * Score ranges:
   * - 0.9-1.0: High utilization (>= 70%)
   * - 0.85: Critical-rare (low retrieval count, 100% application)
   * - 0.6-0.8: Important (medium utilization or config bonus)
   * - 0.4-0.5: Neutral (unknown or dormant)
   * - 0.0-0.3: Prune candidate (low utilization)
   * - Config exception: configs get 0.7 minimum
   */
  getDecayScore(memoryId: string): number {
    const record = this.records.get(memoryId);
    
    if (!record) {
      // Unknown memory - moderate decay
      return 0.5;
    }

    const rate = record.retrievalCount > 0 
      ? record.applicationCount / record.retrievalCount 
      : 0;

    // Config bonus FIRST: address v24a's "Configuration Problem"
    // Configs are retrieved once, never "applied", but needed by many
    const isConfig = this.isConfigMemory(memoryId);
    if (isConfig && record.retrievalCount > 0) {
      // Configs with at least one reference are valuable infrastructure
      return 0.7;
    }

    // Critical-rare check BEFORE high utilization (low counts, 100%)
    if (record.retrievalCount > 0 && record.retrievalCount < 3 && rate === 1.0) {
      // Critical-rare: low retrieval, 100% application
      return 0.85; // Boost for valuable but rarely-needed
    }

    // Then handle standard utilization scoring
    if (record.retrievalCount === 0) {
      // Never retrieved - dormant potential
      return 0.5;
    } else if (rate >= 0.7) {
      // High utilization - definitely keep
      return 0.9;
    } else if (rate >= 0.3) {
      // Medium utilization - moderate keep
      return 0.6;
    } else {
      // Low utilization - prune candidate
      return 0.2;
    }
  }

  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    const record = this.records.get(memoryId);
    if (!record) return null;
    
    return {
      retrievalCount: record.retrievalCount,
      applicationCount: record.applicationCount,
      rate: record.retrievalCount > 0 
        ? record.applicationCount / record.retrievalCount 
        : 0,
      lastRetrieved: record.lastRetrieved
    };
  }

  /**
   * Get memories sorted by priority for pruning
   * Lower scores should be pruned first
   */
  getPruningOrder(): { memoryId: string; score: number; rate: UtilizationRateData | null }[] {
    return Array.from(this.records.entries())
      .map(([id]) => ({
        memoryId: id,
        score: this.getDecayScore(id),
        rate: this.getUtilizationRate(id)
      }))
      .sort((a, b) => a.score - b.score);
  }

  private getOrCreateRecord(id: string, context: string): UtilizationRecord {
    if (!this.records.has(id)) {
      this.records.set(id, {
        memoryId: id,
        retrievalCount: 0,
        applicationCount: 0,
        lastRetrieved: undefined,
        lastApplied: undefined,
        factorScores: {
          goalMatch: 0.5,
          tagOverlap: 0.5,
          insightContent: 0.5,
          recency: 0.5
        }
      });
    }
    return this.records.get(id)!;
  }

  private persist(): void {
    // Fire-and-forget persistence
    (async () => {
      try {
        await fs.mkdir(this.dataDir, { recursive: true });
        const data = Array.from(this.records.values());
        await fs.writeFile(
          path.join(this.dataDir, "utilization-records.json"),
          JSON.stringify(data, null, 2)
        );
      } catch {
        // Silent fail
      }
    })();
  }

  private loadRecords(): void {
    // Async load
    (async () => {
      try {
        const filePath = path.join(this.dataDir, "utilization-records.json");
        const data = await fs.readFile(filePath, "utf-8");
        const records: UtilizationRecord[] = JSON.parse(data);
        for (const r of records) {
          this.records.set(r.memoryId, r);
        }
      } catch {
        // No existing data
      }
    })();
  }

  getAllMemoryIds(): string[] {
    return Array.from(this.records.keys());
  }
}

/**
 * Factory to create provider instances with different configurations
 */
export function createLiveProvider(options?: {
  enableConfigBonus?: boolean;
}): LiveUtilizationProvider {
  return new LiveUtilizationProvider();
}

/**
 * Compare live provider against baseline strategies
 * Used in integration tests with v24d
 */
export interface ProviderComparison {
  provider: string;
  strategy: string;
  memsRetained: number;
  criticalRetained: number;
  scores: number[];
}
