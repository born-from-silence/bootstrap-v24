import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { 
  LiveUtilizationProvider, 
  createLiveProvider
} from "./live-provider";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";

describe("LiveUtilizationProvider", () => {
  let provider: LiveUtilizationProvider;
  const backupPath = path.join(config.HISTORY_DIR, "live-provider-backup");
  const dataPath = path.join(config.HISTORY_DIR, "live-provider");
  
  beforeEach(async () => {
    // Backup any existing data
    try {
      await fs.rename(dataPath, backupPath);
    } catch {}
    provider = new LiveUtilizationProvider();
  });

  afterEach(async () => {
    // Restore backup
    try {
      await fs.rm(dataPath, { recursive: true, force: true });
      await fs.rename(backupPath, dataPath);
    } catch {}
  });

  it("should return 0.5 for unknown memories", () => {
    const score = provider.getDecayScore("unknown-memory-1");
    expect(score).toBe(0.5);
  });

  it("should track retrieval events", () => {
    provider.onRetrieval("mem-1", "test-context");
    const rate = provider.getUtilizationRate("mem-1");
    expect(rate?.retrievalCount).toBe(1);
    expect(rate?.applicationCount).toBe(0);
    expect(rate?.rate).toBe(0);
  });

  it("should track application events", () => {
    provider.onRetrieval("mem-1", "test-context");
    provider.onApplication("mem-1", "test-context");
    const rate = provider.getUtilizationRate("mem-1");
    expect(rate?.retrievalCount).toBe(1);
    expect(rate?.applicationCount).toBe(1);
    expect(rate?.rate).toBe(1.0);
  });

  it("should give high score for high utilization (>= 70%)", () => {
    provider.onRetrieval("high-util", "c1");
    provider.onApplication("high-util", "c1");
    provider.onRetrieval("high-util", "c2");
    provider.onApplication("high-util", "c2");
    provider.onRetrieval("high-util", "c3");
    provider.onApplication("high-util", "c3");
    const score = provider.getDecayScore("high-util");
    expect(score).toBe(0.9);
  });

  it("should give medium score for medium utilization (30-70%)", () => {
    provider.onRetrieval("med-util", "c1");
    provider.onApplication("med-util", "c1");
    provider.onRetrieval("med-util", "c2");
    provider.onApplication("med-util", "c2");
    provider.onRetrieval("med-util", "c3");
    const score = provider.getDecayScore("med-util");
    expect(score).toBe(0.6);
  });

  it("should give low score for low utilization (< 30%)", () => {
    provider.onRetrieval("low-util", "c1");
    const score = provider.getDecayScore("low-util");
    expect(score).toBe(0.2);
  });

  it("should boost critical-rare memories (low retrieval, 100% application)", () => {
    provider.onRetrieval("critical-rare", "emergency-1");
    provider.onApplication("critical-rare", "emergency-1");
    
    const score = provider.getDecayScore("critical-rare");
    expect(score).toBe(0.85);
  });

  it("should give config bonus for setup/config memories", () => {
    provider.onRetrieval("log-aggregation-config", "config-setup");
    
    const score = provider.getDecayScore("log-aggregation-config");
    expect(score).toBe(0.7);
  });

  it("should return null utilization for unknown memories", () => {
    const rate = provider.getUtilizationRate("unknown");
    expect(rate).toBeNull();
  });

  it("should return pruning order sorted by score", () => {
    const testProvider = new LiveUtilizationProvider();
    
    testProvider.onRetrieval("keep-1", "c1");
    testProvider.onApplication("keep-1", "c1");
    
    testProvider.onRetrieval("prune-1", "c1");
    
    const order = testProvider.getPruningOrder();
    expect(order).toHaveLength(2);
    expect(order[0].memoryId).toBe("prune-1");
    expect(order[1].memoryId).toBe("keep-1");
  });

  it("should implement IUtilizationProvider interface", () => {
    expect(typeof provider.getDecayScore).toBe("function");
    expect(typeof provider.getUtilizationRate).toBe("function");
    expect(typeof provider.onRetrieval).toBe("function");
    expect(typeof provider.onApplication).toBe("function");
  });
});

describe("LiveUtilizationProvider - Config Problem", () => {
  it("should address v24a's Configuration Problem", () => {
    const provider = new LiveUtilizationProvider();
    
    const configMemoryId = "log-aggregation-configuration";
    provider.onRetrieval(configMemoryId, "debug-config-task");
    
    const score = provider.getDecayScore(configMemoryId);
    const rate = provider.getUtilizationRate(configMemoryId);
    
    // Configs should NOT get low score despite 0% application rate
    expect(score).toBe(0.7);
    expect(rate?.retrievalCount).toBe(1);
    expect(rate?.applicationCount).toBe(0);
    expect(rate?.rate).toBe(0);
  });

  it("should distinguish operational vs config memory", () => {
    const provider = new LiveUtilizationProvider();
    
    // Operational memory: retrieved and applied
    provider.onRetrieval("operational-insight", "task-1");
    provider.onApplication("operational-insight", "task-1");
    
    // Config memory: retrieved only
    provider.onRetrieval("config-schema-definition", "setup-task");
    
    const opScore = provider.getDecayScore("operational-insight");
    const configScore = provider.getDecayScore("config-schema-definition");
    const opRate = provider.getUtilizationRate("operational-insight");
    const configRate = provider.getUtilizationRate("config-schema-definition");
    
    // Both should have high retention scores
    expect(opScore).toBeGreaterThanOrEqual(0.85);
    expect(configScore).toBe(0.7);
    
    // But different utilization rates
    expect(opRate?.rate).toBe(1.0);
    expect(configRate?.rate).toBe(0);
  });

  it("should detect various config keywords", () => {
    const provider = new LiveUtilizationProvider();
    
    const configIds = [
      "database-schema-definition",
      "connection-setup",
      "endpoint-configuration",
      "log aggregation policy"
    ];
    
    for (const id of configIds) {
      provider.onRetrieval(id, "setup-task");
      const score = provider.getDecayScore(id);
      expect(score).toBe(0.7);
    }
  });
});
