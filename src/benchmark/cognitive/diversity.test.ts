import { describe, it, expect } from "vitest";
import { DiversityBenchmark } from "./diversity-benchmark";
import { DiversityAwareStrategy } from "./diversity-strategy";
import { COGNITIVE_CATEGORY_BOOSTS } from "./cognitive-categories";

describe("Diversity-Aware Strategy", () => {
  it("should use diversity-aware selection method", async () => {
    const strategy = new DiversityAwareStrategy();
    
    // Save a test session
    await strategy.saveSession({
      sessionId: 1,
      content: "DATABASE_URL=test",
      cognitiveCategory: "declarative",
      tokenEstimate: 10,
      finalScore: 1.0,
      timestamp: Date.now()
    });
    
    const result = await strategy.retrieveWithBudget(60);
    expect(result.selectionMethod).toBe("diversity_aware");
    await strategy.cleanup();
  });

  it("should recover at least one category with diversity", async () => {
    const benchmark = new DiversityBenchmark();
    const result = await benchmark.runComparison(60, 1.1);
    
    const divRecovered = Object.values(result.diversity.categoriesRecovered).filter(Boolean).length;
    expect(divRecovered).toBeGreaterThan(0);
    
    console.log("=== Diversity Test Results ===");
    console.log("Diversity method:", result.diversity.selectionMethod);
    console.log("Categories recovered:", divRecovered);
    console.log("Winner:", result.winner);
    console.log("Reason:", result.reason);
  });

  it("should match confidence-only recovery rates", async () => {
    const benchmark = new DiversityBenchmark();
    const result = await benchmark.runComparison(60, 1.1);
    
    const confRecovered = Object.values(result.confidence.categoriesRecovered).filter(Boolean).length;
    const divRecovered = Object.values(result.diversity.categoriesRecovered).filter(Boolean).length;
    
    // Diversity should be competitive (not worse by much)
    expect(divRecovered).toBeGreaterThanOrEqual(confRecovered - 1);
  });
});

describe("4-Category Analysis", () => {
  it("should have correct boost values", () => {
    expect(COGNITIVE_CATEGORY_BOOSTS.declarative).toBe(1.35);
    expect(COGNITIVE_CATEGORY_BOOSTS.episodic).toBe(1.5);
    expect(COGNITIVE_CATEGORY_BOOSTS.procedural).toBe(1.4);
    expect(COGNITIVE_CATEGORY_BOOSTS.operational).toBe(1.1);
  });
});
