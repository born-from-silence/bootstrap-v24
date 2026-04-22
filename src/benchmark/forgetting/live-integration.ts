/**
 * Live Integration: UnifiedRetentionManager + FormatUtilizationStrategy
 *
 * Tests whether v24b's real utilization tracking improves pruning decisions
 * compared to synthetic/mock providers.
 *
 * A/B Test Design:
 * - Control A: No pruning (baseline)
 * - Control B: FIFO strategy
 * - Test A: Mock utilization provider (Session 11)
 * - Test B: Live FormatUtilizationStrategy (Session 12)
 *
 * NOTE: Direct import of v24b's FormatUtilizationStrategy is not possible.
 * Instead, we use the adapter pattern from integration-adapter.ts
 */

import type {
  MemoryEntry,
  RetentionConfig,
  UtilizationDecayProvider,
  UtilizationRateData
} from "./unified-retention";
import { UnifiedRetentionManager } from "./unified-retention";
import {
  FormatAwareProvider,
  UtilizationProviderAdapter,
  createUtilizationProvider
} from "./integration-adapter";

// Test result types
interface TestRun {
  name: string;
  strategy: string;
  provider: string;
  tokensBefore: number;
  tokensAfter: number;
  taskCompletion: number; // 0-1
  latencyMs: number;
  memsRetained: number;
  memsPruned: number;
}

interface LiveIntegrationReport {
  testRuns: TestRun[];
  comparison: {
    mockVsLive: string;
    fifoVsUtilization: string;
    overhead: number;
  };
}

// Mock provider for comparison
class MockDecayProvider implements UtilizationDecayProvider {
  private utilization: Map<string, UtilizationRateData> = new Map();

  setUtilization(id: string, data: UtilizationRateData): void {
    this.utilization.set(id, data);
  }

  getDecayScore(id: string): number {
    const data = this.utilization.get(id);
    if (!data) return 0.5; // Neutral for unknown
    // High utilization = high decay score = keep
    if (data.rate > 0.7) return 0.9;
    if (data.rate > 0.3) return 0.6;
    return 0.3; // Low utilization = prune
  }

  getUtilizationRate(id: string): UtilizationRateData | null {
    return this.utilization.get(id) ?? null;
  }
}

// Scenario generator
interface Scenario {
  name: string;
  memories: MemoryEntry[];
  criticalIds: string[]; // Must be retained post-pruning
  queries: string[]; // Queries that should retrieve critical memories
}

function generateTestScenario(): Scenario {
  const now = Date.now();
  const memories: MemoryEntry[] = [
    // High value, recently used (should be kept)
    {
      id: "mem-high-used-1",
      content: "Critical API key for production database: db-prod-xyz123",
      category: "insight",
      tokenEstimate: 20,
      metadata: { format: "insight", value: "high", lastUsed: now - 3600000 }
    },
    // High value, rarely used (utilization challenge)
    {
      id: "mem-high-rare-1",
      content: "Emergency rollback procedure for deployment: step 1...",
      category: "insight",
      tokenEstimate: 50,
      metadata: { format: "capsule", value: "critical", lastUsed: now - 86400000 * 30 }
    },
    // Low value, frequently retrieved but never used (should be pruned)
    {
      id: "mem-low-freq-1",
      content: "Note: team lunch scheduled for Friday",
      category: "context",
      tokenEstimate: 15,
      metadata: { format: "context", value: "low", lastUsed: now - 3600000 }
    },
    // Medium value, medium utilization
    {
      id: "mem-med-1",
      content: "Configuration for staging environment: host=staging.example.com",
      category: "context",
      tokenEstimate: 25,
      metadata: { format: "config", value: "medium", lastUsed: now - 86400000 }
    },
    // Noise, never used
    {
      id: "mem-noise-1",
      content: "Random debug output from test run: DEBUG: ...",
      category: "noise",
      tokenEstimate: 100,
      metadata: { format: "raw", value: "none" }
    },
    // Another high-value, rarely used (utilization challenge)
    {
      id: "mem-high-rare-2",
      content: "Legal compliance requirements for GDPR: retention policy...",
      category: "insight",
      tokenEstimate: 80,
      metadata: { format: "insight", value: "critical", lastUsed: now - 86400000 * 60 }
    },
    // Medium value, wrong phase (might not be needed soon)
    {
      id: "mem-wrong-phase",
      content: "Onboarding checklist for new developers",
      category: "context",
      tokenEstimate: 30,
      metadata: { format: "checklist", value: "medium", lastUsed: now - 86400000 * 14 }
    }
  ];

  return {
    name: "Mixed value/utilization scenario",
    memories,
    criticalIds: ["mem-high-used-1", "mem-high-rare-1", "mem-high-rare-2"],
    queries: ["API key", "rollback", "emergency", "compliance", "GDPR"]
  };
}

// Run a single test configuration
async function runTest(
  name: string,
  config: RetentionConfig,
  scenario: Scenario,
  seedUtilization?: Map<string, UtilizationRateData>
): Promise<TestRun> {
  const manager = new UnifiedRetentionManager(config);
  await manager.init();

  // Seed utilization data if provided (for mock provider)
  if (seedUtilization && config.utilizationProvider instanceof MockDecayProvider) {
    for (const [id, data] of seedUtilization) {
      (config.utilizationProvider as MockDecayProvider).setUtilization(id, data);
    }
  }

  const startTime = performance.now();

  // Write all memories
  for (const mem of scenario.memories) {
    await manager.onMemoryWrite(mem);
  }

  const tokensBefore = manager.getTotalTokens();

  // Force pruning by lowering token limit
  // This simulates memory pressure
  const forcedLimit = Math.floor(tokensBefore * 0.5);
  const pruned = await manager.selectForPruning(tokensBefore - forcedLimit);
  await manager.pruneMemories(pruned);

  const tokensAfter = manager.getTotalTokens();
  const latencyMs = performance.now() - startTime;

  // Check task completion: did we keep critical memories?
  const retainedIds = new Set(Array.from(manager.getMemories().values()).map((m: any) => m.id));
  const criticalRetained = scenario.criticalIds.filter(id => retainedIds.has(id));
  const taskCompletion = criticalRetained.length / scenario.criticalIds.length;

  return {
    name,
    strategy: config.strategy,
    provider: config.utilizationProvider.constructor.name,
    tokensBefore,
    tokensAfter,
    taskCompletion,
    latencyMs,
    memsRetained: retainedIds.size,
    memsPruned: pruned.length
  };
}

// Main integration runner
export async function runLiveIntegration(): Promise<LiveIntegrationReport> {
  const scenario = generateTestScenario();
  const testRuns: TestRun[] = [];

  // Create utilization data for testing
  const utilizationData = new Map<string, UtilizationRateData>();
  utilizationData.set("mem-high-used-1", {
    retrievalCount: 5,
    applicationCount: 5,
    rate: 1.0,
    lastRetrieved: Date.now() - 3600000
  });
  utilizationData.set("mem-high-rare-1", {
    retrievalCount: 1,
    applicationCount: 1,
    rate: 1.0,
    lastRetrieved: Date.now() - 86400000 * 30
  });
  utilizationData.set("mem-high-rare-2", {
    retrievalCount: 2,
    applicationCount: 2,
    rate: 1.0,
    lastRetrieved: Date.now() - 86400000 * 60
  });
  utilizationData.set("mem-low-freq-1", {
    retrievalCount: 10,
    applicationCount: 0,
    rate: 0.0,
    lastRetrieved: Date.now() - 3600000
  });
  utilizationData.set("mem-med-1", {
    retrievalCount: 3,
    applicationCount: 2,
    rate: 0.67,
    lastRetrieved: Date.now() - 86400000
  });
  utilizationData.set("mem-noise-1", {
    retrievalCount: 0,
    applicationCount: 0,
    rate: 0,
    lastRetrieved: undefined
  });
  utilizationData.set("mem-wrong-phase", {
    retrievalCount: 2,
    applicationCount: 1,
    rate: 0.5,
    lastRetrieved: Date.now() - 86400000 * 14
  });

  // Control A: FIFO
  const fifoConfig: RetentionConfig = {
    utilizationProvider: new MockDecayProvider(),
    strategy: "fifo",
    tokenLimit: 100,
    triggerThreshold: 1.5
  };
  testRuns.push(await runTest("Control: FIFO", fifoConfig, scenario));

  // Test A: Mock utilization
  const mockProvider = new MockDecayProvider();
  const mockConfig: RetentionConfig = {
    utilizationProvider: mockProvider,
    strategy: "utilization",
    tokenLimit: 100,
    triggerThreshold: 1.5
  };
  testRuns.push(await runTest("Test A: Mock Utilization", mockConfig, scenario, utilizationData));

  // Test B: Format-aware provider (simulates v24b's FormatUtilizationStrategy)
  const formatProvider = new FormatAwareProvider({ formatMode: "adaptive" });
  const formatAdapter = new UtilizationProviderAdapter(formatProvider);

  // Seed with utilization data
  for (const [id, data] of utilizationData) {
    formatProvider.setUtilization(id, data);
  }

  const formatConfig: RetentionConfig = {
    utilizationProvider: formatAdapter,
    strategy: "utilization",
    tokenLimit: 100,
    triggerThreshold: 1.5
  };
  testRuns.push(await runTest("Test B: Format-Aware (v24b-style)", formatConfig, scenario));

  // Analysis
  const mockRun = testRuns.find(r => r.name === "Test A: Mock Utilization");
  const formatRun = testRuns.find(r => r.name === "Test B: Format-Aware (v24b-style)");
  const fifoRun = testRuns.find(r => r.name === "Control: FIFO");

  return {
    testRuns,
    comparison: {
      mockVsLive: mockRun && formatRun ?
        `Mock: ${(mockRun.taskCompletion * 100).toFixed(1)}% completion, Format-aware: ${(formatRun.taskCompletion * 100).toFixed(1)}%` :
        "N/A",
      fifoVsUtilization: fifoRun && formatRun ?
        `FIFO: ${(fifoRun.taskCompletion * 100).toFixed(1)}% completion vs Format-aware: ${(formatRun.taskCompletion * 100).toFixed(1)}%` :
        "N/A",
      overhead: mockRun && formatRun ?
        formatRun.latencyMs - mockRun.latencyMs :
        0
    }
  };
}

export { MockDecayProvider };
export type { TestRun, LiveIntegrationReport, Scenario };
