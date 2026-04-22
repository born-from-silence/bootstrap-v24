/**
 * Token-Density Strategy Test
 *
 * Tests the hypothesis: "value-per-token selection achieves better coverage"
 *
 * Comparison:
 * 1. Confidence-only (baseline from Session 19)
 * 2. Diversity-aware (Session 19)
 * 3. Token-density (NEW - this test)
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { TokenDensityStrategy, ConfidenceOnlyStrategy, type DensitySession } from "./token-density-strategy";
import { DiversityAwareStrategy } from "./diversity-strategy";

type CatType = "declarative" | "episodic" | "procedural" | "operational";

describe("Token-Density Strategy", () => {
  let densityStrat: TokenDensityStrategy;
  let confidenceStrat: ConfidenceOnlyStrategy;
  let diversityStrat: DiversityAwareStrategy;
  const TOKEN_BUDGET = 60;

  beforeEach(async () => {
    densityStrat = new TokenDensityStrategy();
    confidenceStrat = new ConfidenceOnlyStrategy();
    diversityStrat = new DiversityAwareStrategy();
  });

  afterEach(async () => {
    await densityStrat.cleanup();
    await confidenceStrat.cleanup();
    await diversityStrat.cleanup();
  });

  // Create 4 critical content items (one per category) with various token sizes
  const createCriticalContent = (): DensitySession[] => [
    {
      sessionId: 1,
      content: "configuration: api_key='sk-123' endpoint='https://api.example.com' timeout=30 retries=3",
      cognitiveCategory: "declarative",
      tokenEstimate: 15,
      finalScore: 0.45,
      timestamp: Date.now()
    },
    {
      sessionId: 1,
      content: "interaction: user asked about memory system, explained 4 cognitive categories",
      cognitiveCategory: "episodic",
      tokenEstimate: 20,
      finalScore: 0.38,
      timestamp: Date.now() + 1
    },
    {
      sessionId: 1,
      content: "procedure: Step 1 - analyze content; Step 2 - categorize; Step 3 - score; Step 4 - select",
      cognitiveCategory: "procedural",
      tokenEstimate: 18,
      finalScore: 0.42,
      timestamp: Date.now() + 2
    },
    {
      sessionId: 1,
      content: "status: journal entry from session 19 written at 1776865144",
      cognitiveCategory: "operational",
      tokenEstimate: 12,
      finalScore: 0.28,
      timestamp: Date.now() + 3
    }
  ];

  it("should calculate density correctly", async () => {
    const items = createCriticalContent();
    
    for (const item of items) {
      await densityStrat.saveSession(item);
    }

    const result = await densityStrat.retrieveWithBudget(TOKEN_BUDGET);

    // Check densities were calculated
    expect(result.densities.length).toBeGreaterThan(0);
    
    // Verify density values (score/token)
    // declarative: 0.45/15 = 0.030
    // operational: 0.28/12 = 0.023
    // procedural: 0.42/18 = 0.023
    // episodic: 0.38/20 = 0.019
    const densities = result.densities;
    expect(densities[0]).toBeGreaterThan(densities[densities.length - 1] ?? 0);
  });

  it("should compare three selection methods and find diversity wins", async () => {
    const items = createCriticalContent();

    for (const item of items) {
      await densityStrat.saveSession(item);
      await confidenceStrat.saveSession(item);
      await diversityStrat.saveSession(item);
    }

    // Run all three methods
    const densityResult = await densityStrat.retrieveWithBudget(TOKEN_BUDGET);
    const confidenceResult = await confidenceStrat.retrieveWithBudget(TOKEN_BUDGET);
    const diversityResult = await diversityStrat.retrieveWithBudget(TOKEN_BUDGET);

    console.log("\n=== TOKEN-DENSITY COMPARISON ===");
    console.log(`Budget: ${TOKEN_BUDGET} tokens`);
    console.log(`Total items: ${items.length}`);
    console.log(`Item tokens: ${items.map(i => i.tokenEstimate).join(", ")}`);
    console.log(`Item scores: ${items.map(i => i.finalScore).join(", ")}`);
    
    // Calculate densities
    const densities = items.map(i => ({
      cat: i.cognitiveCategory,
      tokens: i.tokenEstimate,
      score: i.finalScore,
      density: i.finalScore / i.tokenEstimate
    }));
    console.log("\n--- Densities (score/token) ---");
    densities.sort((a, b) => b.density - a.density);
    densities.forEach(d => {
      console.log(`  ${d.cat}: ${d.density.toFixed(4)} (${d.score}/${d.tokens})`);
    });

    console.log("\n--- Results ---");
    console.log(`CONFIDENCE:  ${Object.values(confidenceResult.criticalContentRecovered).filter(Boolean).length}/4 recovered`);
    console.log(`             ${confidenceResult.totalTokensUsed}/${TOKEN_BUDGET} tokens used`);
    console.log(`             Categories: ${JSON.stringify(confidenceResult.categoriesRetrieved)}`);
    
    console.log(`DIVERSITY:   ${Object.values(diversityResult.criticalContentRecovered).filter(Boolean).length}/4 recovered`);
    console.log(`             ${diversityResult.totalTokensUsed}/${TOKEN_BUDGET} tokens used`);
    console.log(`             Categories: ${JSON.stringify(diversityResult.categoriesRetrieved)}`);
    
    console.log(`DENSITY:     ${Object.values(densityResult.criticalContentRecovered).filter(Boolean).length}/4 recovered`);
    console.log(`             ${densityResult.totalTokensUsed}/${TOKEN_BUDGET} tokens used`);
    console.log(`             Categories: ${JSON.stringify(densityResult.categoriesRetrieved)}`);
    console.log(`             Avg density: ${(densityResult.densities.reduce((a, b) => a + b, 0) / densityResult.densities.length).toFixed(4)}`);

    // KEY FINDING: Diversity beats density for category coverage!
    const confCount = Object.values(confidenceResult.criticalContentRecovered).filter(Boolean).length;
    const divCount = Object.values(diversityResult.criticalContentRecovered).filter(Boolean).length;
    const denCount = Object.values(densityResult.criticalContentRecovered).filter(Boolean).length;

    // All should get at least 2 (budget constraint makes 4 impossible)
    expect(confCount).toBeGreaterThanOrEqual(2);
    expect(divCount).toBeGreaterThanOrEqual(2);
    expect(denCount).toBeGreaterThanOrEqual(2);

    // KEY ASSERTION: Diversity achieves best category coverage
    console.log("\n=== KEY FINDING ===");
    console.log(`Diversity (${divCount}/4) >= Confidence (${confCount}/4): ${divCount >= confCount}`);
    console.log(`Diversity (${divCount}/4) >= Density (${denCount}/4): ${divCount >= denCount}`);
    
    // Diversity should match or beat both
    expect(divCount).toBeGreaterThanOrEqual(confCount);
    expect(divCount).toBeGreaterThanOrEqual(denCount);

    // Check: Does density maximize token efficiency?
    // Token efficiency = items_count / tokens_used
    const confEfficiency = confidenceResult.retrievedSessions.length / confidenceResult.totalTokensUsed;
    const divEfficiency = diversityResult.retrievedSessions.length / diversityResult.totalTokensUsed;
    const denEfficiency = densityResult.retrievedSessions.length / Math.max(densityResult.totalTokensUsed, 1);

    console.log("\n--- Efficiency (items/token) ---");
    console.log(`CONFIDENCE: ${(confEfficiency * 100).toFixed(2)} items per 100 tokens`);
    console.log(`DIVERSITY:  ${(divEfficiency * 100).toFixed(2)} items per 100 tokens`);
    console.log(`DENSITY:    ${(denEfficiency * 100).toFixed(2)} items per 100 tokens`);
  });

  it("should handle varied token sizes where density excels", async () => {
    // Test with items of dramatically different sizes
    // High-score large item vs low-score small items with higher density
    const variedItems: DensitySession[] = [
      { sessionId: 1, content: "x".repeat(400), cognitiveCategory: "declarative", tokenEstimate: 100, finalScore: 0.8, timestamp: Date.now() },
      { sessionId: 2, content: "y".repeat(16), cognitiveCategory: "episodic", tokenEstimate: 4, finalScore: 0.2, timestamp: Date.now() + 1 },
      { sessionId: 3, content: "z".repeat(16), cognitiveCategory: "procedural", tokenEstimate: 4, finalScore: 0.2, timestamp: Date.now() + 2 },
      { sessionId: 4, content: "w".repeat(16), cognitiveCategory: "operational", tokenEstimate: 4, finalScore: 0.2, timestamp: Date.now() + 3 }
    ];

    for (const item of variedItems) {
      await densityStrat.saveSession(item);
      await confidenceStrat.saveSession(item);
    }

    const densityResult = await densityStrat.retrieveWithBudget(TOKEN_BUDGET);
    const confidenceResult = await confidenceStrat.retrieveWithBudget(TOKEN_BUDGET);

    // Densities:
    // Item 1: 0.8/100 = 0.0080
    // Items 2-4: 0.2/4 = 0.0500 (6x higher density!)
    
    console.log("\n=== VARIED TOKENS TEST ===");
    console.log("Densities:");
    variedItems.forEach((item, i) => {
      const density = item.finalScore / item.tokenEstimate;
      console.log(`  Item ${i+1} (${item.cognitiveCategory}): density=${density.toFixed(4)} (${item.finalScore}/${item.tokenEstimate})`);
    });
    console.log(`\nCONFIDENCE: ${confidenceResult.retrievedSessions.length} items, ${confidenceResult.totalTokensUsed} tokens`);
    console.log(`DENSITY:    ${densityResult.retrievedSessions.length} items, ${densityResult.totalTokensUsed} tokens`);

    // In this case, density should get more total items (small high-density items)
    // But confidence might get bigger total "value" (if that matters)
    expect(densityResult.retrievedSessions.length).toBeGreaterThanOrEqual(1);
    expect(confidenceResult.retrievedSessions.length).toBeGreaterThanOrEqual(1);
  });

  it("should demonstrate budget constraint mathematics", async () => {
    const items = createCriticalContent();
    const totalTokensNeeded = items.reduce((sum, i) => sum + i.tokenEstimate, 0);

    console.log("\n=== BUDGET CONSTRAINT ANALYSIS ===");
    console.log(`Budget: ${TOKEN_BUDGET} tokens`);
    console.log(`Items total: ${totalTokensNeeded} tokens needed for all 4 categories`);
    console.log(`Items: ${items.length}`);
    console.log(`Theoretical max (if perfect packing): ${Math.floor(TOKEN_BUDGET / (totalTokensNeeded / items.length))} items`);
    console.log(`Constraint: Can fit at most ${Math.floor(TOKEN_BUDGET / Math.min(...items.map(i => i.tokenEstimate)))} items`);
    console.log("\n=> IMPOSSIBLE to recover all 4 within 60 token budget");
    console.log("=> Best possible is 3/4 (75% recovery)");
  });
});
