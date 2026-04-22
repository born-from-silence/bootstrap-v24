/**
 * High-Pressure Stress Test for Forgetting Strategies
 * 
 * Tests the breaking point: at what prune rate do strategies diverge?
 * 
 * Research Question: Session 12 showed FIFO and utilization both at 100% 
 * critical retention at moderate pressure. At what pressure does 
 * utilization-aware forgetting distinguish itself?
 */

import type { MemoryEntry, RetentionConfig, UtilizationRateData } from "./unified-retention";
import { UnifiedRetentionManager } from "./unified-retention";
import { FormatAwareProvider, UtilizationProviderAdapter } from "./integration-adapter";

interface PressureLevel {
  pruneRate: number;
  tokenLimit: number;
  description: string;
}

interface MemoryProfile {
  category: string;
  tokenSize: number;
  usage: "high" | "medium" | "low" | "rare" | "never";
  value: "critical" | "high" | "medium" | "low" | "noise";
  count: number;
}

interface PressureResult {
  pressureLevel: PressureLevel;
  strategy: string;
  criticalRetained: number;
  criticalTotal: number;
  criticalRetentionRate: number;
  overallRetained: number;
  overallTotal: number;
  overallRetentionRate: number;
  latencyMs: number;
  falseNegatives: number;
}

interface StressReport {
  memoryCount: number;
  totalTokens: number;
  pressureResults: PressureResult[];
  divergenceThreshold: number | null;
  findings: string[];
}

const PRESSURE_LEVELS: PressureLevel[] = [
  { pruneRate: 0.5, tokenLimit: 500, description: "Moderate (50% discard)" },
  { pruneRate: 0.7, tokenLimit: 333, description: "High (70% discard)" },
  { pruneRate: 0.85, tokenLimit: 150, description: "Very High (85% discard)" },
  { pruneRate: 0.9, tokenLimit: 100, description: "Severe (90% discard)" },
  { pruneRate: 0.95, tokenLimit: 50, description: "Extreme (95% discard)" },
];

const MEMORY_PROFILES: MemoryProfile[] = [
  { category: "critical-rare", tokenSize: 80, usage: "rare", value: "critical", count: 3 },
  { category: "active-insight", tokenSize: 40, usage: "high", value: "high", count: 6 },
  { category: "knowledge", tokenSize: 30, usage: "medium", value: "medium", count: 15 },
  { category: "context", tokenSize: 150, usage: "low", value: "low", count: 36 },
];

interface GeneratedMemories {
  memories: MemoryEntry[];
  criticalIds: string[];
}

function generateMemories(): GeneratedMemories {
  const memories: MemoryEntry[] = [];
  const criticalIds: string[] = [];
  const now = Date.now();
  
  let idCounter = 0;
  
  for (const profile of MEMORY_PROFILES) {
    for (let i = 0; i < profile.count; i++) {
      const id = `mem-${profile.category}-${idCounter++}`;
      
      const usageConfig = getUsageConfig(profile.usage, now);
      
      const memory: MemoryEntry = {
        id,
        content: `[${profile.category.toUpperCase()}] ${generateContent(profile)}`,
        category: profile.value === "critical" || profile.value === "high" 
          ? "insight" 
          : profile.value === "low" ? "noise" : "context",
        tokenEstimate: profile.tokenSize,
        metadata: {
          value: profile.value,
          usage: profile.usage,
          ...usageConfig,
        },
      };
      
      memories.push(memory);
      
      if (profile.value === "critical") {
        criticalIds.push(id);
      }
    }
  }
  
  return { memories, criticalIds };
}

interface UsageConfig {
  retrievalCount: number;
  applicationCount: number;
  lastUsed: number;
}

function getUsageConfig(usage: string, now: number): UsageConfig {
  switch (usage) {
    case "high":
      return { 
        retrievalCount: 15, 
        applicationCount: 14, 
        lastUsed: now - 3600000
      };
    case "medium":
      return { 
        retrievalCount: 5, 
        applicationCount: 4, 
        lastUsed: now - 86400000
      };
    case "low":
      return { 
        retrievalCount: 2, 
        applicationCount: 1, 
        lastUsed: now - 86400000 * 7
      };
    case "rare":
      return { 
        retrievalCount: 2, 
        applicationCount: 2, 
        lastUsed: now - 86400000 * 60
      };
    case "never":
      return { 
        retrievalCount: 0, 
        applicationCount: 0, 
        lastUsed: now - 86400000 * 30
      };
    default:
      return { retrievalCount: 0, applicationCount: 0, lastUsed: now };
  }
}

function generateContent(profile: MemoryProfile): string {
  const samples: Record<string, string[]> = {
    "critical-rare": [
      "Emergency rollback procedure: 1. Stop services...",
      "GDPR compliance audit checklist: Data retention...",
      "Database disaster recovery: Backup location...",
    ],
    "active-insight": [
      "API rate limiting strategy implemented",
      "Circuit breaker pattern added to payments",
      "New monitoring dashboard configured",
    ],
    "knowledge": [
      "Team meeting notes, action items assigned",
      "Bug ticket #1234 root cause analysis",
      "Integration test coverage at 85%",
    ],
    "context": [
      "Debug output from test runner",
      "Team discussion about lunch",
      "Temporary log file contents",
    ],
  };
  
  const list = samples[profile.category] || ["Generic memory content"];
  return list[Math.floor(Math.random() * list.length)];
}

class FIFOStrategy {
  private memories: Map<string, MemoryEntry> = new Map();
  private order: string[] = [];
  
  add(memory: MemoryEntry): void {
    this.memories.set(memory.id, memory);
    this.order.push(memory.id);
  }
  
  prune(tokenLimit: number): { retained: MemoryEntry[]; pruned: MemoryEntry[] } {
    const totalTokens = Array.from(this.memories.values())
      .reduce((sum, m) => sum + m.tokenEstimate, 0);
    
    if (totalTokens <= tokenLimit) {
      return { 
        retained: Array.from(this.memories.values()), 
        pruned: [] 
      };
    }
    
    let currentTokens = totalTokens;
    const toPrune: MemoryEntry[] = [];
    
    while (currentTokens > tokenLimit && this.order.length > 0) {
      const id = this.order.shift()!;
      const mem = this.memories.get(id);
      if (mem) {
        toPrune.push(mem);
        currentTokens -= mem.tokenEstimate;
        this.memories.delete(id);
      }
    }
    
    return {
      retained: Array.from(this.memories.values()),
      pruned: toPrune,
    };
  }
  
  getAll(): MemoryEntry[] {
    return Array.from(this.memories.values());
  }
}

async function runPressureLevel(
  level: PressureLevel,
  memories: MemoryEntry[],
  criticalIds: string[]
): Promise<PressureResult[]> {
  const results: PressureResult[] = [];
  
  const fifoResult = await runFIFO(level, memories, criticalIds);
  results.push(fifoResult);
  
  const utilResult = await runUtilization(level, memories, criticalIds);
  results.push(utilResult);
  
  return results;
}

async function runFIFO(
  level: PressureLevel,
  memories: MemoryEntry[],
  criticalIds: string[]
): Promise<PressureResult> {
  const strategy = new FIFOStrategy();
  const startTime = Date.now();
  
  for (const mem of memories) {
    strategy.add(mem);
  }
  
  const { retained, pruned } = strategy.prune(level.tokenLimit);
  const latencyMs = Date.now() - startTime;
  
  const criticalRetained = retained.filter(m => criticalIds.includes(m.id)).length;
  const falseNegatives = criticalIds.length - criticalRetained;
  
  return {
    pressureLevel: level,
    strategy: "FIFO",
    criticalRetained,
    criticalTotal: criticalIds.length,
    criticalRetentionRate: criticalRetained / criticalIds.length,
    overallRetained: retained.length,
    overallTotal: memories.length,
    overallRetentionRate: retained.length / memories.length,
    latencyMs,
    falseNegatives,
  };
}

interface MemMetadata {
  retrievalCount?: number;
  applicationCount?: number;
  lastUsed?: number;
}

async function runUtilization(
  level: PressureLevel,
  memories: MemoryEntry[],
  criticalIds: string[]
): Promise<PressureResult> {
  const startTime = Date.now();
  
  const utilizationData = new Map<string, UtilizationRateData>();
  
  for (const mem of memories) {
    const meta = (mem.metadata || {}) as MemMetadata;
    const rCount = meta.retrievalCount ?? 0;
    const aCount = meta.applicationCount ?? 0;
    
    utilizationData.set(mem.id, {
      retrievalCount: rCount,
      applicationCount: aCount,
      rate: rCount > 0 ? aCount / rCount : 0.5,
      lastRetrieved: meta.lastUsed,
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
    tokenLimit: level.tokenLimit,
  };
  
  const manager = new UnifiedRetentionManager(config);
  await manager.init();
  
  for (const mem of memories) {
    await manager.onMemoryWrite(mem);
  }
  
  const totalTokens = manager.getTotalTokens();
  const targetTokens = level.tokenLimit;
  const tokensToRemove = totalTokens - targetTokens;
  
  let retained: MemoryEntry[] = [];
  
  if (tokensToRemove > 0) {
    const toPrune = await manager.selectForPruning(tokensToRemove);
    await manager.pruneMemories((toPrune as unknown) as string[]);
    
    const memArray = manager.getMemoryArray();
    retained = memArray.map(m => ({
      id: m.id,
      content: m.content,
      category: m.category as "insight" | "context" | "noise" | "tool_result",
      tokenEstimate: m.tokenEstimate,
      metadata: {},
    }));
  } else {
    const memArray = manager.getMemoryArray();
    retained = memArray.map(m => ({
      id: m.id,
      content: m.content,
      category: m.category as "insight" | "context" | "noise" | "tool_result",
      tokenEstimate: m.tokenEstimate,
      metadata: {},
    }));
  }
  
  const latencyMs = Date.now() - startTime;
  
  const criticalRetained = retained.filter((m: MemoryEntry) => 
    criticalIds.includes(m.id)
  ).length;
  
  return {
    pressureLevel: level,
    strategy: "Utilization-Aware",
    criticalRetained,
    criticalTotal: criticalIds.length,
    criticalRetentionRate: criticalRetained / criticalIds.length,
    overallRetained: retained.length,
    overallTotal: memories.length,
    overallRetentionRate: retained.length / memories.length,
    latencyMs,
    falseNegatives: criticalIds.length - criticalRetained,
  };
}

export async function runHighPressureTest(): Promise<StressReport> {
  console.log("\n=== HIGH-PRESSURE STRESS TEST ===\n");
  
  const { memories, criticalIds } = generateMemories();
  const totalTokens = memories.reduce((sum, m) => sum + m.tokenEstimate, 0);
  
  console.log(`Generated ${memories.length} memories, ${totalTokens} tokens total`);
  console.log(`Critical-rare memories: ${criticalIds.length}`);
  console.log("\n---\n");
  
  const allResults: PressureResult[] = [];
  
  for (const level of PRESSURE_LEVELS) {
    console.log(`\nTesting: ${level.description}`);
    console.log(`Target: ${level.tokenLimit} tokens (${(level.pruneRate * 100).toFixed(0)}% prune)`);
    
    const results = await runPressureLevel(level, memories, criticalIds);
    allResults.push(...results);
    
    for (const r of results) {
      console.log(`  ${r.strategy}: ${(r.criticalRetentionRate * 100).toFixed(0)}% critical retained ` +
                  `(${r.criticalRetained}/${r.criticalTotal}), ` +
                  `latency: ${r.latencyMs}ms`);
    }
    
    const fifo = results.find(r => r.strategy === "FIFO");
    const util = results.find(r => r.strategy === "Utilization-Aware");
    if (fifo && util) {
      const delta = (util.criticalRetentionRate - fifo.criticalRetentionRate) * 100;
      console.log(`  -> Delta: ${delta > 0 ? '+' : ''}${delta.toFixed(0)}% (${delta > 0 ? 'util wins' : delta < 0 ? 'fifo wins' : 'tie'})`);
    }
  }
  
  let divergenceThreshold: number | null = null;
  for (const level of PRESSURE_LEVELS) {
    const levelResults = allResults.filter(r => r.pressureLevel.pruneRate === level.pruneRate);
    const fifo = levelResults.find(r => r.strategy === "FIFO");
    const util = levelResults.find(r => r.strategy === "Utilization-Aware");
    
    if (fifo && util && util.criticalRetentionRate > fifo.criticalRetentionRate) {
      divergenceThreshold = level.pruneRate;
      break;
    }
  }
  
  const findings: string[] = [];
  
  const fifoResults = allResults.filter(r => r.strategy === "FIFO");
  const utilResults = allResults.filter(r => r.strategy === "Utilization-Aware");
  
  const fifoBreakdown = fifoResults.find(r => r.criticalRetentionRate < 0.5);
  const utilBreakdown = utilResults.find(r => r.criticalRetentionRate < 0.5);
  
  if (fifoBreakdown && (!utilBreakdown || utilBreakdown.pressureLevel.pruneRate > fifoBreakdown.pressureLevel.pruneRate)) {
    findings.push(`FIFO breaks down at ${(fifoBreakdown.pressureLevel.pruneRate * 100).toFixed(0)}% ` +
                  `prune rate, utilization holds longer`);
  }
  
  if (divergenceThreshold) {
    findings.push(`Strategies diverge at ${(divergenceThreshold * 100).toFixed(0)}% prune rate`);
  }
  
  const overhead = utilResults.map((u, i) => u.latencyMs - (fifoResults[i]?.latencyMs || 0));
  const avgOverhead = overhead.reduce((a, b) => a + b, 0) / overhead.length;
  findings.push(`Utilization tracking overhead: ${avgOverhead > 0 ? '+' : ''}${Math.round(avgOverhead)}ms average`);
  
  console.log("\n=== FINDINGS ===");
  findings.forEach(f => console.log(`- ${f}`));
  
  return {
    memoryCount: memories.length,
    totalTokens,
    pressureResults: allResults,
    divergenceThreshold,
    findings,
  };
}

export { PRESSURE_LEVELS, MEMORY_PROFILES, generateMemories };
export type { PressureResult, StressReport, PressureLevel, MemoryProfile };
