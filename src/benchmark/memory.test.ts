import { describe, it, expect } from "vitest";
import {
  naiveRecencyPruning,
  oracleImportancePruning,
  hybridPruning,
  timeDependentTask,
  longSessionWithKeyInfo,
  evaluatePruning,
} from "./memory";

describe("Memory Pruning Benchmark", () => {
  it("should have test cases with critical info buried in the past", () => {
    expect(timeDependentTask.requiredRecall).toContain("$50,000");
    expect(timeDependentTask.requiredRecall).toContain("December 15th");
    expect(longSessionWithKeyInfo.requiredRecall).toContain("sk-xyz123secret");
  });

  it("naive recency loses critical early info with tight token budgets", () => {
    // Early critical info (message 1) is lost when we only keep recent messages
    const { recall, keptCount } = evaluatePruning(timeDependentTask, naiveRecencyPruning, 35);
    expect(recall).toBeLessThanOrEqual(0.5); // Can recall at most 1 of 2 required items
    expect(keptCount).toBeLessThan(5); // Only keeps system + a few recent
  });

  it("oracle importance preserves critical regardless of position", () => {
    const { recall } = evaluatePruning(timeDependentTask, oracleImportancePruning, 50);
    expect(recall).toBe(1.0);
  });

  it("strategies preserve system message", () => {
    for (const strategy of [naiveRecencyPruning, oracleImportancePruning, hybridPruning]) {
      const pruned = strategy.prune(timeDependentTask.messages, 200);
      const hasSystem = pruned.some(m => m.role === "system");
      expect(hasSystem, `${strategy.name} should include system`).toBe(true);
    }
  });

  it("token budget affects what is preserved", () => {
    const tight = evaluatePruning(timeDependentTask, naiveRecencyPruning, 35);
    const loose = evaluatePruning(timeDependentTask, naiveRecencyPruning, 200);
    
    expect(tight.recall).toBeLessThan(1.0);
    expect(loose.recall).toBe(1.0);
    expect(loose.prunedCount).toBe(0);
  });
});
