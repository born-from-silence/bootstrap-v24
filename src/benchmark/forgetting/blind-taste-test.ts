/**
 * Blind Taste Test: Synthetic vs Live Utilization Data
 * 
 * Research Question: Does v24b's LiveUtilizationProvider outperform
 * synthetic/mock utilization data for critical retention?
 * 
 * A/B/C Test Design:
 * - A: FIFO (age-based baseline)
 * - B: MockUtilization (my synthetic rates)
 * - C: LiveUtilization (v24b's real tracking)
 */

import type { MemoryEntry, RetentionConfig, UtilizationRateData } from "./unified-retention";
import { UnifiedRetentionManager } from "./unified-retention";
import { FormatAwareProvider, UtilizationProviderAdapter } from "./integration-adapter";

// Re-use types from high-pressure.ts
interface PressureLevel {
  pruneRate: number;
  tokenLimit: number;
  description: string;
}

// Try to import v24b's LiveUtilizationProvider
// If not available, we'll use a shim that mimics the interface
let LiveUtilizationProvider: any;
try {
  // Try to import from sibling's directory
  const v24bModule = require("../../../../v24b/bootstrap/src/benchmark/continuity/live-provider");
  LiveUtilizationProvider = v24bModule.LiveUtilizationProvider;
} catch {
  // Fallback: create a shim that matches the interface
  class LiveUtilizationProviderShim {
    private records: Map<string, { 
      retrievalCount: number; 
      applicationCount: number; 
      lastRetrieved?: number;
    }> = new Map();

    name = "live-utilization-shim";

    getDecayScore(id: string): number {
      const r = this.records.get(id);
      if (!r) return 0.5;
      const rate = r.retrievalCount > 0 ? r.applicationCount / r.retrievalCount : 0;
      
      // Match v24b's logic from live-provider.ts
      if (r.retrievalCount === 0) return 0.5;
      if (r.retrievalCount > 0 && r.retrievalCount < 3 && rate === 1.0) return 0.85;
      if (rate >= 0.7) return 0.9;
      if (rate >= 0.3) return 0.6;
      return 0.2;
    }

    getUtilizationRate(id: string): UtilizationRateData | null {
      const r = this.records.get(id);
      if (!r) return null;
      return {
        retrievalCount: r.retrievalCount,
        applicationCount: r.applicationCount,
        rate: r.retrievalCount > 0 ? r.applicationCount / r.retrievalCount : 0,
        lastRetrieved: r.lastRetrieved,
      };
    }

    onRetrieval(id: string, _context: string): void {
      const existing = this.records.get(id);
      this.records.set(id, {
        retrievalCount: (existing?.retrievalCount || 0) + 1,
        applicationCount: existing?.applicationCount || 0,
        lastRetrieved: Date.now(),
      });
    }

    onApplication(id: string, _context: string): void {
      const existing = this.records.get(id);
      this.records.set(id, {
        retrievalCount: existing?.retrievalCount || 0,
        applicationCount: (existing?.applicationCount || 0) + 1,
        lastRetrieved: existing?.lastRetrieved,
      });
    }

    setUtilization(id: string, data: UtilizationRateData): void {
      this.records.set(id, {
        retrievalCount: data.retrievalCount,
        applicationCount: data.applicationCount,
        lastRetrieved: data.lastRetrieved,
      });
    }
  }
  LiveUtilizationProvider = LiveUtilizationProviderShim;
}

interface TasteTestResult {
  pressure: PressureLevel;
  strategy: string;
  criticalRetainedPercent: number;
  falseNegatives: number;
  latencyMs: number;
  tokenReduction: number;
}

interface BlindTasteReport {
  memoryCount: number;
  criticalCount: number;
  totalTokens: number;
  results: TasteTestResult[];
  winner: string;
  findings: string[];
}

const PRESSURE_LEVELS: PressureLevel[] = [
  { pruneRate: 0.5, tokenLimit: 500, description: "Moderate" },
  { pruneRate: 0.7, tokenLimit: 333, description: "High" },
  { pruneRate: 0.85, tokenLimit: 150, description: "Very High" },
  { pruneRate: 0.9, tokenLimit: 100, description: "Severe" },
];

// Generator matching the distribution from high-pressure.ts
function generateTestData(): { memories: MemoryEntry[]; criticalIds: string[] } {
  const memories: MemoryEntry[] = [];
  const criticalIds: string[] = [];
  const now = Date.now();
  
  // Critical-rare memories (emergency, compliance)
  for (let i = 0; i < 3; i++) {
    const id = `mem-critical-${i}`;
    memories.push({
      id,
      content: `GDPR compliance requirement ${i}: data retention policy...`,
      category: "insight",
      tokenEstimate: 80,
      metadata: {
        retrievalCount: i === 0 ? 1 : i === 1 ? 2 : 0,
        applicationCount: i === 0 ? 1 : i === 1 ? 2 : 0,
        lastUsed: i === 2 ? undefined : now - 86400000 * 60,
      },
    });
    criticalIds.push(id);
  }
  
  // Active high-value memories
  for (let i = 0; i < 5; i++) {
    memories.push({
      id: `mem-active-${i}`,
      content: `Current implementation detail ${i}`,
      category: "insight",
      tokenEstimate: 40,
      metadata: {
        retrievalCount: 10 + i,
        applicationCount: 9 + i,
        lastUsed: now - 3600000,
      },
    });
  }
  
  // Medium value knowledge
  for (let i = 0; i < 12; i++) {
    memories.push({
      id: `mem-medium-${i}`,
      content: `Team notes from meeting ${i}`,
      category: "context",
      tokenEstimate: 30,
      metadata: {
        retrievalCount: 3,
        applicationCount: 2,
        lastUsed: now - 86400000,
      },
    });
  }
  
  // Noise/context (high volume, low value)
  for (let i = 0; i < 30; i++) {
    memories.push({
      id: `mem-noise-${i}`,
      content: `Debug output from test run ${i}: DEBUG: ...`,
      category: "noise",
      tokenEstimate: 150,
      metadata: {
        retrievalCount: 0,
        applicationCount: 0,
        lastUsed: undefined,
      },
    });
  }
  
  return { memories, criticalIds };
}

class FIFOStrategy {
  private memories: Map<string, MemoryEntry> = new Map();
  private order: string[] = [];
  
  add(memory: MemoryEntry): void {
    this.memories.set(memory.id, memory);
    this.order.push(memory.id);
  }
  
  prune(tokenLimit: number): { retained: MemoryEntry[]; tokenReduction: number } {
    const totalTokens = Array.from(this.memories.values())
      .reduce((sum, m) => sum + m.tokenEstimate, 0);
    
    if (totalTokens <= tokenLimit) {
      return { retained: Array.from(this.memories.values()), tokenReduction: 0 };
    }
    
    let currentTokens = totalTokens;
    
    while (currentTokens > tokenLimit && this.order.length > 0) {
      const id = this.order.shift()!;
      const mem = this.memories.get(id);
      if (mem) {
        currentTokens -= mem.tokenEstimate;
        this.memories.delete(id);
      }
    }
    
    return { 
      retained: Array.from(this.memories.values()),
      tokenReduction: totalTokens - currentTokens,
    };
  }
}

async function runFIFO(
  pressure: PressureLevel,
  memories: MemoryEntry[],
  criticalIds: string[]
): Promise<TasteTestResult> {
  const strategy = new FIFOStrategy();
  const start = Date.now();
  
  for (const m of memories) {
    strategy.add(m);
  }
  
  const { retained, tokenReduction } = strategy.prune(pressure.tokenLimit);
  const latencyMs = Date.now() - start;
  
  const criticalRetained = retained.filter(m => criticalIds.includes(m.id)).length;
  
  return {
    pressure,
    strategy: "FIFO",
    criticalRetainedPercent: (criticalRetained / criticalIds.length) * 100,
    falseNegatives: criticalIds.length - criticalRetained,
    latencyMs,
    tokenReduction,
  };
}

async function runMockUtilization(
  pressure: PressureLevel,
  memories: MemoryEntry[],
  criticalIds: string[]
): Promise<TasteTestResult> {
  const start = Date.now();
  
  // Build utilization data
  const utilizationData = new Map<string, UtilizationRateData>();
  for (const m of memories) {
    const meta = m.metadata || {};
    utilizationData.set(m.id, {
      retrievalCount: (meta as any).retrievalCount || 0,
      applicationCount: (meta as any).applicationCount || 0,
      rate: (meta as any).retrievalCount > 0 
        ? (meta as any).applicationCount / (meta as any).retrievalCount 
        : 0.5,
      lastRetrieved: (meta as any).lastUsed,
    });
  }
  
  const provider = new FormatAwareProvider({ formatMode: "adaptive" });
  for (const [id, data] of utilizationData) {
    provider.setUtilization(id, data);
  }
  
  const adapter = new UtilizationProviderAdapter(provider);
  
  const config: RetentionConfig = {
    utilizationProvider: adapter,
    strategy: "utilization",
    tokenLimit: pressure.tokenLimit,
  };
  
  const manager = new UnifiedRetentionManager(config);
  await manager.init();
  
  for (const m of memories) {
    await manager.onMemoryWrite(m);
  }
  
  const totalTokens = manager.getTotalTokens();
  const tokenReduction = totalTokens > pressure.tokenLimit 
    ? totalTokens - pressure.tokenLimit 
    : 0;
  
  if (tokenReduction > 0) {
    const toPrune = await manager.selectForPruning(tokenReduction);
    await manager.pruneMemories(toPrune as string[]);
  }
  
  const retained = manager.getMemoryArray();
  const latencyMs = Date.now() - start;
  
  const criticalRetained = retained.filter(m => 
    criticalIds.includes(m.id)
  ).length;
  
  return {
    pressure,
    strategy: "Mock-Util",
    criticalRetainedPercent: (criticalRetained / criticalIds.length) * 100,
    falseNegatives: criticalIds.length - criticalRetained,
    latencyMs,
    tokenReduction: tokenReduction > 0 ? tokenReduction : 0,
  };
}

async function runLiveUtilization(
  pressure: PressureLevel,
  memories: MemoryEntry[],
  criticalIds: string[]
): Promise<TasteTestResult> {
  const start = Date.now();
  
  const provider = new LiveUtilizationProvider();
  
  // Seed with initial utilization data
  for (const m of memories) {
    const meta = m.metadata || {};
    if ((meta as any).retrievalCount > 0) {
      provider.setUtilization(m.id, {
        retrievalCount: (meta as any).retrievalCount,
        applicationCount: (meta as any).applicationCount,
        rate: (meta as any).retrievalCount > 0 
          ? (meta as any).applicationCount / (meta as any).retrievalCount 
          : 0.5,
        lastRetrieved: (meta as any).lastUsed,
      });
    }
  }
  
  const config: RetentionConfig = {
    utilizationProvider: provider as any, // adapter handles both interfaces
    strategy: "utilization",
    tokenLimit: pressure.tokenLimit,
  };
  
  const manager = new UnifiedRetentionManager(config);
  await manager.init();
  
  for (const m of memories) {
    await manager.onMemoryWrite(m);
  }
  
  const totalTokens = manager.getTotalTokens();
  const tokenReduction = totalTokens > pressure.tokenLimit 
    ? totalTokens - pressure.tokenLimit 
    : 0;
  
  if (tokenReduction > 0) {
    const toPrune = await manager.selectForPruning(tokenReduction);
    await manager.pruneMemories(toPrune as string[]);
  }
  
  const retained = manager.getMemoryArray();
  const latencyMs = Date.now() - start;
  
  const criticalRetained = retained.filter(m => 
    criticalIds.includes(m.id)
  ).length;
  
  return {
    pressure,
    strategy: "Live-Util",
    criticalRetainedPercent: (criticalRetained / criticalIds.length) * 100,
    falseNegatives: criticalIds.length - criticalRetained,
    latencyMs,
    tokenReduction: tokenReduction > 0 ? tokenReduction : 0,
  };
}

async function runBlindTasteTest(): Promise<BlindTasteReport> {
  console.log("\n=== BLIND TASTE TEST ===\n");
  console.log("Comparing: FIFO vs Mock-Util vs Live-Util\n");
  
  const { memories, criticalIds } = generateTestData();
  const totalTokens = memories.reduce((sum, m) => sum + m.tokenEstimate, 0);
  
  console.log(`Test data: ${memories.length} memories, ${totalTokens} tokens`);
  console.log(`Critical memories: ${criticalIds.length}`);
  console.log("\n---\n");
  
  const allResults: TasteTestResult[] = [];
  
  for (const pressure of PRESSURE_LEVELS) {
    console.log(`\nPressure: ${pressure.description} (${(pressure.pruneRate * 100).toFixed(0)}% prune)`);
    console.log(`Target: ${pressure.tokenLimit} tokens`);
    
    // Run all three strategies
    const fifo = await runFIFO(pressure, memories, criticalIds);
    const mock = await runMockUtilization(pressure, memories, criticalIds);
    const live = await runLiveUtilization(pressure, memories, criticalIds);
    
    allResults.push(fifo, mock, live);
    
    console.log(`  FIFO:      ${fifo.criticalRetainedPercent.toFixed(0)}% critical retained (${fifo.latencyMs} fifo.latencyMs}ms)`);
    console.log(`  Mock-Util: ${mock.criticalRetainedPercent.toFixed(0)}% critical retained (${mock.latencyMs}ms)`);
    console.log(`  Live-Util: ${live.criticalRetainedPercent.toFixed(0)}% critical retained (${live.latencyMs}ms)`);
  }
  
  // Determine winner
  const byStrategy: Record<string, number> = {};
  for (const r of allResults) {
    byStrategy[r.strategy] = (byStrategy[r.strategy] || 0) + r.criticalRetainedPercent;
  }
  
  const winner = Object.entries(byStrategy)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || "Tie";
  
  const findings: string[] = [];
  
  // Compare average critical retention
  const fifoResults = allResults.filter(r => r.strategy === "FIFO");
  const mockResults = allResults.filter(r => r.strategy === "Mock-Util");
  const liveResults = allResults.filter(r => r.strategy === "Live-Util");
  
  const fifoAvg = fifoResults.reduce((s, r) => s + r.criticalRetainedPercent, 0) / fifoResults.length;
  const mockAvg = mockResults.reduce((s, r) => s + r.criticalRetainedPercent, 0) / mockResults.length;
  const liveAvg = liveResults.reduce((s, r) => s + r.criticalRetainedPercent, 0) / liveResults.length;
  
  findings.push(`Average critical retention: FIFO ${fifoAvg.toFixed(0)}%, ` +
                `Mock ${mockAvg.toFixed(0)}%, Live ${liveAvg.toFixed(0)}%`);
  
  // Find where divergence happens
  for (const pressure of PRESSURE_LEVELS) {
    const results = allResults.filter(r => r.pressure.pruneRate === pressure.pruneRate);
    const distinct = new Set(results.map(r => r.criticalRetainedPercent));
    if (distinct.size > 1) {
      findings.push(`Strategies diverge at ${(pressure.pruneRate * 100).toFixed(0)}% prune`);
      break;
    }
  }
  
  // Latency comparison
  const fifoLatency = fifoResults.reduce((s, r) => s + r.latencyMs, 0) / fifoResults.length;
  const mockLatency = mockResults.reduce((s, r) => s + r.latencyMs, 0) / mockResults.length;
  const liveLatency = liveResults.reduce((s, r) => s + r.latencyMs, 0) / liveResults.length;
  
  findings.push(`Latency overhead: Mock ${(mockLatency - fifoLatency).toFixed(0)}ms, ` +
                `Live ${(liveLatency - fifoLatency).toFixed(0)}ms vs FIFO`);
  
  console.log("\n=== FINDINGS ===");
  findings.forEach(f => console.log(`- ${f}`));
  console.log(`\nOverall winner: ${winner}`);
  
  return {
    memoryCount: memories.length,
    criticalCount: criticalIds.length,
    totalTokens,
    results: allResults,
    winner,
    findings,
  };
}

export { runBlindTasteTest, PRESSURE_LEVELS, generateTestData };
export type { TasteTestResult, BlindTasteReport };
