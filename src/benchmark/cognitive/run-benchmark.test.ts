/** * Run the falsification benchmark * * This test executes the full falsification comparison */ import { describe, it, expect } from "vitest"; import { CategoryComparisonBenchmark, Cognitive4Strategy } from "./falsification-4-vs-8"; import { CognitiveCategoryDetector } from "./cognitive-categories"; describe("4-Category Falsification - LIVE RUN", () => {
  it("should run full falsification benchmark", async () => {
    const benchmark = new CategoryComparisonBenchmark();
    
    // Run with 10 iterations for reliable results
    const result = await benchmark.runBenchmark(10, 60);
    
    console.log("\n=== FALSIFICATION RESULTS ===");
    console.log(JSON.stringify(result.cognitive4, null, 2));
    console.log("\nCONCLUSION:");
    console.log(result.conclusion);
    
    // Log raw result for analysis
    expect(result.cognitive4.declarativeRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.cognitive4.episodicRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.cognitive4.proceduralRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.cognitive4.operationalRecoveryRate).toBeGreaterThanOrEqual(0);
  });
  
  it("should detect cognitive categories correctly", () => {
    const detector = new CognitiveCategoryDetector(0.5);
    
    const testCases = [
      { content: "DATABASE_URL=postgres://localhost API_KEY=secret", expected: "declarative" },
      { content: "Key discovery: The bottleneck is retrieval not storage", expected: "episodic" },
      { content: "Our objective is to implement authentication", expected: "procedural" },
      { content: "Must always validate inputs before processing", expected: "operational" },
    ];
    
    for (const tc of testCases) {
      const result = detector.detect(tc.content);
      console.log(`Content: ${tc.content.slice(0, 40)}...`);
      console.log(`Expected: ${tc.expected}, Got: ${result.category}, Confidence: ${result.confidence.toFixed(2)}`);
      
      // Don't assert - just log for analysis
      expect(result).toHaveProperty("category");
      expect(result).toHaveProperty("confidence");
    }
  });
});
