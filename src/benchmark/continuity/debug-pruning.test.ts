/**
 * Debug test to verify pruning order
 */

import { describe, it, expect, beforeAll } from "vitest";
import { LiveUtilizationProvider } from "./live-provider";

interface MemoryEntry {
  id: string;
  tokenEstimate: number;
}

interface TemplateInfo {
  value: string;
  count: number;
  retrievalCount: number;
  applicationCount: number;
}

const TEMPLATES: TemplateInfo[] = [
  { value: "critical", count: 3, retrievalCount: 2, applicationCount: 2 },
  { value: "high", count: 6, retrievalCount: 15, applicationCount: 14 },
  { value: "medium", count: 15, retrievalCount: 5, applicationCount: 4 },
  { value: "low", count: 24, retrievalCount: 4, applicationCount: 2 },
  { value: "noise", count: 12, retrievalCount: 10, applicationCount: 0 },
];

describe("Pruning Debug", () => {
  let provider: LiveUtilizationProvider;
  let memories: MemoryEntry[];

  beforeAll(() => {
    provider = new LiveUtilizationProvider();
    memories = [];
    
    for (const template of TEMPLATES) {
      for (let i = 0; i < template.count; i++) {
        const id = `mem-${template.value}-${i}`;
        memories.push({ id, tokenEstimate: 10 });
        
        // Seed utilization
        for (let r = 0; r < template.retrievalCount; r++) {
          provider.onRetrieval(id, `ctx-${r}`);
          if (r < template.applicationCount) {
            provider.onApplication(id, `ctx-${r}`);
          }
        }
      }
    }
  });

  it("should show actual pruning order", () => {
    const scored = memories.map(m => ({
      id: m.id,
      score: provider.getDecayScore(m.id),
    }));

    // Sort: lowest score first (candidates for pruning)
    scored.sort((a, b) => a.score - b.score);

    console.log("\n=== Pruning Order (first to be pruned) ===");
    scored.slice(0, 42).forEach((item, idx) => {
      console.log(`${idx + 1}. ${item.id}: ${item.score.toFixed(2)}`);
    });

    // First 12 should be noise
    const first12 = scored.slice(0, 12).map(s => s.id);
    expect(first12.every(id => id.includes("noise"))).toBe(true);
    
    // Next 24 should be low
    const next24 = scored.slice(12, 36).map(s => s.id);
    expect(next24.every(id => id.includes("low"))).toBe(true);
  });

  it("should verify token math", () => {
    const totalTokens = memories.length * 10; // 600
    const tokensToKeep = Math.floor(totalTokens * 0.5); // 300
    const tokensToRemove = totalTokens - tokensToKeep; // 300
    
    console.log("\n=== Token Math @ 50% ===");
    console.log(`Total: ${totalTokens} tokens`);
    console.log(`Keep: ${tokensToKeep} tokens`);
    console.log(`Remove: ${tokensToRemove} tokens`);
    
    // Calculate what gets pruned
    const scored = memories.map(m => ({
      id: m.id,
      score: provider.getDecayScore(m.id),
    })).sort((a, b) => a.score - b.score);

    let removed = 0;
    const prunedIds: string[] = [];
    for (const item of scored) {
      if (removed >= tokensToRemove) break;
      removed += 10;
      prunedIds.push(item.id);
    }
    
    console.log("\nPruned (in order):");
    prunedIds.slice(0, 20).forEach((id, idx) => console.log(`  ${idx + 1}. ${id}`));
    console.log(`  ... (${prunedIds.length - 20} more)`);
    
    const criticalPruned = prunedIds.filter(id => id.includes("critical")).length;
    console.log(`\nCritical pruned: ${criticalPruned}/3`);
    
    expect(criticalPruned).toBe(0); // Should prune noise + low + some medium first
  });
});
