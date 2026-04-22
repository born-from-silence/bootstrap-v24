/**
 * Combined High-Pressure Benchmark Runner v2
 * 
 * Session 9: Execute high-pressure tests with LiveUtilizationProvider
 * Uses uniform token sizes to isolate strategy effects.
 */

import { LiveUtilizationProvider } from "./live-provider";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";

interface MemoryEntry {
  id: string;
  content: string;
  value: "critical" | "high" | "medium" | "low" | "noise";
  tokenEstimate: number;
}

interface PressureResult {
  pressureLevel: string;
  pruneRate: number;
  strategy: string;
  tokenLimit: number;
  tokensKept: number;
  criticalRetained: number;
  criticalTotal: number;
  criticalRetentionRate: number;
  densities: { category: string; count: number; score: number }[];
}

interface BenchmarkReport {
  timestamp: string;
  memoryCount: number;
  totalTokens: number;
  tokenSize: number;
  criticalCount: number;
  pressureLevels: { level: string; tokenLimit: number }[];
  results: PressureResult[];
  findings: string[];
}

const PRESSURE_LEVELS = [
  { pruneRate: 0.5, description: "Moderate (50% discard)" },
  { pruneRate: 0.7, description: "High (70% discard)" },
  { pruneRate: 0.85, description: "Very High (85% discard)" },
  { pruneRate: 0.9, description: "Severe (90% discard)" },
  { pruneRate: 0.95, description: "Extreme (95% discard)" },
];

const TOKEN_SIZE = 10;

const TEMPLATES = [
  { value: "critical" as const, count: 3, retrievalCount: 2, applicationCount: 2 },
  { value: "high" as const, count: 6, retrievalCount: 15, applicationCount: 14 },
  { value: "medium" as const, count: 15, retrievalCount: 5, applicationCount: 4 },
  { value: "low" as const, count: 24, retrievalCount: 4, applicationCount: 2 },
  { value: "noise" as const, count: 12, retrievalCount: 10, applicationCount: 0 },
];

function generateMemoriesAndSeedData(provider: LiveUtilizationProvider): { 
  memories: MemoryEntry[]; 
  criticalIds: string[];
} {
  const memories: MemoryEntry[] = [];
  const criticalIds: string[] = [];
  
  for (const template of TEMPLATES) {
    for (let i = 0; i < template.count; i++) {
      const id = `mem-${template.value}-${i}`;
      
      memories.push({
        id,
        content: `Content for ${template.value}`,
        value: template.value,
        tokenEstimate: TOKEN_SIZE,
      });

      if (template.value === "critical") {
        criticalIds.push(id);
      }

      for (let r = 0; r < template.retrievalCount; r++) {
        provider.onRetrieval(id, `ctx-${r}`);
        if (r < template.applicationCount) {
          provider.onApplication(id, `ctx-${r}`);
        }
      }
    }
  }

  return { memories, criticalIds };
}

function runFIFO(
  level: { pruneRate: number; description: string },
  memories: MemoryEntry[],
  criticalIds: string[]
): PressureResult {
  const totalTokens = memories.length * TOKEN_SIZE;
  const tokenLimit = Math.floor(totalTokens * (1 - level.pruneRate));
  const order = [...memories.map(m => m.id)];
  let currentTokens = totalTokens;
  const prunedSet = new Set<string>();

  while (currentTokens > tokenLimit && order.length > 0) {
    const id = order.shift()!;
    const mem = memories.find(m => m.id === id);
    if (mem && !prunedSet.has(id)) {
      prunedSet.add(id);
      currentTokens -= mem.tokenEstimate;
    }
  }

  const criticalRetained = criticalIds.filter(id => !prunedSet.has(id)).length;
  const retained = memories.filter(m => !prunedSet.has(m.id));

  return {
    pressureLevel: level.description,
    pruneRate: level.pruneRate,
    strategy: "FIFO",
    tokenLimit,
    tokensKept: tokenLimit,
    criticalRetained,
    criticalTotal: criticalIds.length,
    criticalRetentionRate: criticalRetained / criticalIds.length,
    densities: [],
  };
}

function runLiveUtilization(
  level: { pruneRate: number; description: string },
  memories: MemoryEntry[],
  criticalIds: string[],
  provider: LiveUtilizationProvider
): PressureResult {
  const totalTokens = memories.length * TOKEN_SIZE;
  const tokenLimit = Math.floor(totalTokens * (1 - level.pruneRate));
  const scored = memories.map(m => ({
    ...m,
    score: provider.getDecayScore(m.id),
  })).sort((a, b) => a.score - b.score);

  let currentTokens = totalTokens;
  const prunedSet = new Set<string>();

  for (const mem of scored) {
    if (currentTokens <= tokenLimit) break;
    if (!prunedSet.has(mem.id)) {
      prunedSet.add(mem.id);
      currentTokens -= mem.tokenEstimate;
    }
  }

  const criticalRetained = criticalIds.filter(id => !prunedSet.has(id)).length;
  const retained = memories.filter(m => !prunedSet.has(m.id));

  return {
    pressureLevel: level.description,
    pruneRate: level.pruneRate,
    strategy: "Live-Utilization",
    tokenLimit,
    tokensKept: retained.length * TOKEN_SIZE,
    criticalRetained,
    criticalTotal: criticalIds.length,
    criticalRetentionRate: criticalRetained / criticalIds.length,
    densities: retained.map(m => ({ category: m.value, count: 1, score: 0 })),
  };
}

async function runBenchmark(): Promise<BenchmarkReport> {
  const provider = new LiveUtilizationProvider();
  const { memories, criticalIds } = generateMemoriesAndSeedData(provider);
  const totalTokens = memories.length * TOKEN_SIZE;
  
  const results: PressureResult[] = [];
  
  for (const level of PRESSURE_LEVELS) {
    results.push(runFIFO(level, memories, criticalIds));
    results.push(runLiveUtilization(level, memories, criticalIds, provider));
  }

  const findings: string[] = [];
  findings.push(`Uniform token size: ${TOKEN_SIZE} tokens/memory`);
  findings.push(`Total: ${memories.length} memories (${totalTokens} tokens)`);
  findings.push(`Critical: ${criticalIds.length} memories (${criticalIds.length * TOKEN_SIZE} tokens, 100% utilization)`);

  for (const level of PRESSURE_LEVELS) {
    const fifoResult = results.find(r => r.pressureLevel === level.description && r.strategy === "FIFO")!;
    const liveResult = results.find(r => r.pressureLevel === level.description && r.strategy === "Live-Utilization")!;
    
    const diff = (liveResult.criticalRetentionRate - fifoResult.criticalRetentionRate) * 100;
    findings.push(
      `${level.description}: Live=${(liveResult.criticalRetentionRate * 100).toFixed(0)}%, FIFO=${(fifoResult.criticalRetentionRate * 100).toFixed(0)}% (Δ${diff >= 0 ? '+' : ''}${diff.toFixed(0)}%)`
    );
  }

  return {
    timestamp: new Date().toISOString(),
    memoryCount: memories.length,
    totalTokens,
    tokenSize: TOKEN_SIZE,
    criticalCount: criticalIds.length,
    pressureLevels: PRESSURE_LEVELS.map(l => ({ level: l.description, tokenLimit: Math.floor(totalTokens * (1 - l.pruneRate)) })),
    results,
    findings,
  };
}

async function main() {
  console.log("Running Combined High-Pressure Benchmark v2...\n");
  
  const report = await runBenchmark();
  
  console.log("=== Combined High-Pressure Benchmark Results ===");
  console.log(`Generated: ${report.timestamp}`);
  console.log(`Token size: ${report.tokenSize} (uniform for all memories)`);
  console.log(`Memories: ${report.memoryCount} | Total: ${report.totalTokens} tokens | Critical: ${report.criticalCount}`);
  
  console.log("\n=== Pressure Level Comparison ===");
  console.log("Level".padEnd(24) + " | Keep | FIFO".padEnd(10) + " | Live".padEnd(10) + " | Advantage");
  console.log("-".repeat(70));
  
  for (const level of PRESSURE_LEVELS) {
    const fifoResult = report.results.find(r => r.pressureLevel === level.description && r.strategy === "FIFO")!;
    const liveResult = report.results.find(r => r.pressureLevel === level.description && r.strategy === "Live-Utilization")!;
    
    const fifoRate = (fifoResult.criticalRetentionRate * 100).toFixed(0);
    const liveRate = (liveResult.criticalRetentionRate * 100).toFixed(0);
    const delta = (liveResult.criticalRetentionRate - fifoResult.criticalRetentionRate) * 100;
    const advantage = delta > 0 ? `+${delta.toFixed(0)}% ✓` : delta < 0 ? `${delta.toFixed(0)}%` : "=";
    
    console.log(
      level.description.padEnd(24) + 
      ` | ${liveResult.tokenLimit.toString().padStart(4)} | ${fifoRate.padStart(3)}%`.padEnd(11) + 
      ` | ${liveRate.padStart(3)}%` + 
      ` | ${advantage}`
    );
  }
  
  console.log("\n=== Findings ===");
  report.findings.forEach(f => console.log(`• ${f}`));
  
  // Save report
  const reportPath = path.join(config.HISTORY_DIR, "benchmarks", "combined-high-pressure-report.json");
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  
  console.log(`\nFull report: ${reportPath}`);
}

main().catch(console.error);
