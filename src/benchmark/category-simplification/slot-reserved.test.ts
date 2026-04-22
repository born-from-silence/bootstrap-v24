/**
 * Slot-Reserved Selection Test - Session 15
 * 
 * DISCOVERED: Slot reservation alone does NOT fix category coverage
 * because items may be larger than their reserved slot.
 */

import { describe, it, expect } from "vitest";
import { SlotReservedStrategy, type SlotConfig } from "./slot-reserved-strategy";
import type { SessionMemory } from "./category-comparison-benchmark";

describe("Slot-Reserved Strategy - Session 15 FINDING", () => {
  const generateSession1 = (): SessionMemory[] => {
    const timestamp = Date.now();
    return [
      {
        sessionId: 1,
        content: "NODE_ENV=production DATABASE_URL=postgres://localhost:5432/dev API_KEY=sk-abc123-secret PORT=8080",
        category: "config",
        simpleCategory: "config",
        tokenEstimate: 18,
        timestamp,
      },
      {
        sessionId: 1,
        content: "RBAC is defined as role-based access control. It refers to granting permissions based on roles.",
        category: "definition",
        simpleCategory: "config",
        tokenEstimate: 18,
        timestamp,
      },
      {
        sessionId: 1,
        content: "Key Insight: The bottleneck is in retrieval, not storage. Key finding: caching improves performance.",
        category: "insight",
        simpleCategory: "meta",
        tokenEstimate: 22,
        timestamp,
      },
      {
        sessionId: 1,
        content: "Our objective is to implement authentication. The goal is role-based access control.",
        category: "goal",
        simpleCategory: "normative",
        tokenEstimate: 25,
        timestamp,
      },
      {
        sessionId: 1,
        content: "Must always validate inputs. Policy: ALL auth changes REQUIRE security review.",
        category: "constraint",
        simpleCategory: "normative",
        tokenEstimate: 22,
        timestamp,
      },
    ];
  };

  const generateOperational = (count: number): SessionMemory[] => {
    const sessions: SessionMemory[] = [];
    const operations = [
      "Processing user request",
      "Query database",
      "Render page",
      "Log access",
      "Cache result",
    ];
    
    for (let i = 0; i < count; i++) {
      sessions.push({
        sessionId: 2 + Math.floor(i / 5),
        content: operations[i % operations.length] + " " + i,
        category: "operational",
        simpleCategory: "operational",
        tokenEstimate: 8,
        timestamp: Date.now() + i * 1000,
      });
    }
    return sessions;
  };

  it("documents slot-size-mismatch barrier (Session 15 finding)", async () => {
    const strategy = new SlotReservedStrategy({ tokenBudget: 60 });
    const session1 = generateSession1();
    const operational = generateOperational(45);

    // Save all sessions
    for (const memory of [...session1, ...operational]) {
      await strategy.saveSession(memory);
    }

    // Retrieve with slot reservation
    const result = await strategy.retrieveWithBudget(60);

    console.log("\n=== SLOT-RESERVED: SIZE MISMATCH DOCUMENTED ===");
    console.log("Tokens used:", result.totalTokensUsed, "/", result.tokenBudget);
    console.log("Categories retrieved:", result.categoriesRetrieved);
    console.log("Critical content recovered:", result.criticalContentRecovered);
    console.log("\nSize mismatch evidence:");
    console.log("  Config slot: 15 reserved");
    console.log("  Config item: ~18 tokens needed");
    console.log("  Config retrieved:", result.categoriesRetrieved.config, "→ CANNOT FIT");

    // Document the finding: slot reservation doesn't guarantee fit
    expect(result.categoriesRetrieved.config).toBe(0); // Confirms size mismatch
    expect(result.categoriesRetrieved.meta).toBeGreaterThanOrEqual(1);
    expect(result.categoriesRetrieved.normative).toBeGreaterThanOrEqual(1);
    expect(result.categoriesRetrieved.operational).toBeGreaterThanOrEqual(1);

    await strategy.cleanup();
  });

  it("shows token-density problem: large items crowd out coverage", () => {
    const items = [
      { content: "Key insight discovery", score: 1.425, tokens: 22, category: "meta" },
      { content: "Config value here", score: 1.235, tokens: 18, category: "config" },
      { content: "Normative content", score: 1.378, tokens: 25, category: "normative" },
      { content: "Operational log", score: 0.0, tokens: 8, category: "operational" },
    ];
    
    const totalTokens = items.reduce((sum, i) => sum + i.tokens, 0);
    console.log("\nToken budget analysis:");
    console.log("  Total items:", items.length);
    console.log("  Total tokens needed:", totalTokens);
    console.log("  Budget available:", 60);
    console.log("  Can fit ALL items?", totalTokens <= 60 ? "YES" : "NO");
    
    // Items total 73 tokens, but budget is only 60
    expect(totalTokens).toBeGreaterThan(60); // IMPOSSIBLE to fit all
    
    // Which items get selected by score-based sorting?
    const byScore = [...items].sort((a, b) => b.score - a.score);
    console.log("\nSelection by score:");
    let used = 0;
    for (const item of byScore) {
      if (used + item.tokens <= 60) {
        console.log(`  ✓ ${item.category}: ${item.tokens} tokens`);
        used += item.tokens;
      } else {
        console.log(`  ✗ ${item.category}: ${item.tokens} tokens (exceeds budget)`);
      }
    }
    
    // Score-based order: meta (22t) → normative (25t) → ... budget remaining = 13
    // Config (18t) cannot fit in remaining 13
    expect(byScore[0].category).toBe("meta");
    expect(byScore[1].category).toBe("normative");
    expect(byScore[0].tokens + byScore[1].tokens + byScore[2].tokens).toBeGreaterThan(60);
  });
});
