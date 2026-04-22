/**
 * Combined High-Pressure Benchmark v2
 * 
 * Session 9: Tests v24d's high-pressure scenarios with v24b's LiveUtilizationProvider
 * 
 * KEY INSIGHT: At extreme token pressure, critical retention rates will always be low
 * due to token math (you can't keep 240 tokens of critical memories in a 67-token budget).
 * 
 * This test focuses on the question: given equal token sizes, which strategy
 * preserves critical memories better when forced to choose?
 */

import { describe, it, expect, beforeAll } from "vitest";
import { LiveUtilizationProvider } from "./live-provider";

interface MemoryEntry {
  id: string;
  content: string;
  category: "insight" | "context" | "noise";
  tokenEstimate: number;
  value: "critical" | "high" | "medium" | "low" | "noise";
}

interface PressureResult {
  pressureLevel: string;
  pruneRate: number;
  strategy: string;
  tokensKept: number;
  criticalRetained: number;
  criticalTotal: number;
  criticalRetentionRate: number;
}

const PRESSURE_LEVELS = [
  { pruneRate: 0.5, description: "Moderate (50% discard)" },
  { pruneRate: 0.7, description: "High (70% discard)" },
  { pruneRate: 0.85, description: "Very High (85% discard)" },
  { pruneRate: 0.9, description: "Severe (90% discard)" },
  { pruneRate: 0.95, description: "Extreme (95% discard)" },
];

// EQUAL-SIZED memories to isolate strategy effect
const TOKEN_SIZE = 10;

// Memory distribution: same token size, different utilization profiles
const TEMPLATES = [
  { 
    value: "critical" as const, 
    count: 3, 
    tokenSize: TOKEN_SIZE,
    retrievalCount: 2, 
    applicationCount: 2,  // 100% util, rare
  },
  { 
    value: "high" as const, 
    count: 6, 
    tokenSize: TOKEN_SIZE,
    retrievalCount: 15, 
    applicationCount: 14,  // 93% util
  },
  { 
    value: "medium" as const, 
    count: 15, 
    tokenSize: TOKEN_SIZE,
    retrievalCount: 5, 
    applicationCount: 4,  // 80% util
  },
  { 
    value: "low" as const, 
    count: 24, 
    tokenSize: TOKEN_SIZE,
    retrievalCount: 4, 
    applicationCount: 2,  // 50% util
  },
  { 
    value: "noise" as const, 
    count: 12, 
    tokenSize: TOKEN_SIZE,
    retrievalCount: 10, 
    applicationCount: 0,  // 0% util (fluff)
  },
];

describe("Combined High-Pressure Benchmark", () => {
  let provider: LiveUtilizationProvider;
  let memories: MemoryEntry[];
  let criticalIds: string[];
  let totalTokens: number;

  beforeAll(() => {
    provider = new LiveUtilizationProvider();
    const result = generateMemoriesAndSeedData(provider);
    memories = result.memories;
    criticalIds = result.criticalIds;
    totalTokens = memories.reduce((sum, m) => sum + m.tokenEstimate, 0);
  });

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
          content: `Content for ${template.value} memory ${i}`,
          category: template.value === "critical" || template.value === "high" ? "insight" : 
                   template.value === "noise" ? "noise" : "context",
          tokenEstimate: template.tokenSize,
          value: template.value,
        });

        if (template.value === "critical") {
          criticalIds.push(id);
        }

        // Seed utilization data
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

  function runFIFO(pruneRate: number): PressureResult {
    const tokenLimit = Math.floor(totalTokens * (1 - pruneRate));
    // FIFO: prune oldest first (by insertion order)
    const order = memories.map(m => m.id);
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

    return {
      pressureLevel: PRESSURE_LEVELS.find(l => l.pruneRate === pruneRate)!.description,
      pruneRate,
      strategy: "FIFO",
      tokensKept: tokenLimit,
      criticalRetained,
      criticalTotal: criticalIds.length,
      criticalRetentionRate: criticalRetained / criticalIds.length,
    };
  }

  function runLiveUtilization(pruneRate: number): PressureResult {
    const tokenLimit = Math.floor(totalTokens * (1 - pruneRate));
    // Sort by decay score (lowest = prune first)
    const scored = memories.map(m => ({
      id: m.id,
      score: provider.getDecayScore(m.id),
    }));

    scored.sort((a, b) => a.score - b.score);
    let currentTokens = totalTokens;
    const prunedSet = new Set<string>();

    for (const mem of scored) {
      if (currentTokens <= tokenLimit) break;
      const memory = memories.find(m => m.id === mem.id)!;
      if (!prunedSet.has(mem.id)) {
        prunedSet.add(mem.id);
        currentTokens -= memory.tokenEstimate;
      }
    }

    const criticalRetained = criticalIds.filter(id => !prunedSet.has(id)).length;

    return {
      pressureLevel: PRESSURE_LEVELS.find(l => l.pruneRate === pruneRate)!.description,
      pruneRate,
      strategy: "Live-Utilization",
      tokensKept: tokenLimit,
      criticalRetained,
      criticalTotal: criticalIds.length,
      criticalRetentionRate: criticalRetained / criticalIds.length,
    };
  }

  async function runBenchmark(): Promise<PressureResult[]> {
    const results: PressureResult[] = [];
    
    for (const level of PRESSURE_LEVELS) {
      results.push(runFIFO(level.pruneRate));
      results.push(runLiveUtilization(level.pruneRate));
    }

    return results;
  }

  it("should demonstrate Live > FIFO at critical-rare preservation", async () => {
    const results = await runBenchmark();
    
    console.log("\n=== Combined High-Pressure Benchmark v2 ===");
    console.log(`Total memories: ${memories.length} (${totalTokens} tokens, uniform ${TOKEN_SIZE}t each)`);
    console.log(`Critical memories: ${criticalIds.length} (${criticalIds.length * TOKEN_SIZE} tokens) - 100% utilization`);
    console.log(`Noise memories: 12 (0% utilization) - should be pruned first`);
    
    console.log("\n=== Results ===");
    for (const level of PRESSURE_LEVELS) {
      console.log(`\n${level.description}:`);
      const levelResults = results.filter(r => r.pressureLevel === level.description);
      
      for (const r of levelResults) {
        const criticalStr = r.criticalRetentionRate === 1.0 ? "✓ 100%" : 
                           r.criticalRetentionRate === 0 ? "✗ 0%" :
                           `~${(r.criticalRetentionRate * 100).toFixed(0)}%`;
        console.log(`  ${r.strategy.padEnd(20)}: kept ${r.tokensKept}t | Critical ${criticalStr}`);
      }
    }

    // Core hypothesis: at every pressure level, Live should preserve critical items at least as well as FIFO
    for (const level of PRESSURE_LEVELS) {
      const fifoResult = results.find(r => r.pressureLevel === level.description && r.strategy === "FIFO")!;
      const liveResult = results.find(r => r.pressureLevel === level.description && r.strategy === "Live-Utilization")!;
      
      expect(liveResult.criticalRetentionRate).toBeGreaterThanOrEqual(fifoResult.criticalRetentionRate);
    }
  });

  it("should validate decay score rankings", () => {
    const criticalScore = provider.getDecayScore("mem-critical-0");
    const highScore = provider.getDecayScore("mem-high-0");
    const mediumScore = provider.getDecayScore("mem-medium-0");
    const lowScore = provider.getDecayScore("mem-low-0");
    const noiseScore = provider.getDecayScore("mem-noise-0");
    
    console.log("\n=== Decay Scores (lower = pruned first) ===");
    console.log(`Critical (100% util, rare): ${criticalScore.toFixed(2)} ✓ boosted`);
    console.log(`High (93% util): ${highScore.toFixed(2)}`);
    console.log(`Medium (80% util): ${mediumScore.toFixed(2)}`);
    console.log(`Low (50% util): ${lowScore.toFixed(2)}`);
    console.log(`Noise (0% util, high retrieval): ${noiseScore.toFixed(2)}`);

    // Noise should have lowest score (pruned first)
    expect(noiseScore).toBeLessThanOrEqual(lowScore);
    // Critical-rare should get boost
    expect(criticalScore).toBeGreaterThanOrEqual(0.85);
    // Order should be: noise < low < medium < high (roughly)
    expect(mediumScore).toBeGreaterThanOrEqual(lowScore);
  });

  it("should preserve ALL critical memories at 50% pressure", async () => {
    const results = await runBenchmark();
    const liveResult = results.find(r => r.pruneRate === 0.5 && r.strategy === "Live-Utilization")!;
    
    // Live utilization should preserve all critical at moderate pressure
    expect(liveResult.criticalRetentionRate).toBe(1.0);
  });
});
