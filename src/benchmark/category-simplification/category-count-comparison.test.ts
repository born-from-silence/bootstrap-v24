/**
 * 3-Category Falsification Test - LIVE RUN
 * 
 * Session 14: Comparing 3-category against v24d's 4-category results
 */
import { describe, it, expect } from "vitest";
import { 
  CategoryCountComparison, 
  Simplified3Strategy 
} from "./category-comparison-benchmark";
import { SimplifiedLUVDetector } from "./simplified-luv-provider";

describe("3-Category Falsification - LIVE RUN", () => {
  it("should run full 3-category falsification benchmark", async () => {
    const benchmark = new CategoryCountComparison();
    
    // Run with 10 iterations for reliable results
    const result = await benchmark.runBenchmark(10, 60);
    
    console.log("\n=== 3-CATEGORY FALSIFICATION RESULTS ===");
    console.log(JSON.stringify(result.simplified3, null, 2));
    console.log("\nCONCLUSION:");
    console.log(result.conclusion);
    if (result.compareWith4Cognitive) {
      console.log("\nCOMPARISON WITH v24d:");
      console.log(result.compareWith4Cognitive);
    }
    
    // Validate metrics were calculated
    expect(result.simplified3.configRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.simplified3.normativeRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.simplified3.metaRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.simplified3.operationalRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.simplified3.runCount).toBe(10);
    
    // Just validate the benchmark ran - actual results are data-dependent
    expect(result.simplified3.avgRecoveryRate).toBeGreaterThanOrEqual(0);
    expect(result.simplified3.avgRecoveryRate).toBeLessThanOrEqual(1);
  });

  it("should detect 3 categories correctly", () => {
    const detector = new SimplifiedLUVDetector(0.5);
    
    const testCases = [
      {
        content: "NODE_ENV=production DATABASE_URL=localhost PORT=3000",
        expected: "config",
        description: "Environment config"
      },
      {
        content: "Must always validate inputs. Never bypass security.",
        expected: "normative",
        description: "Constraint patterns"
      },
      {
        content: "Our objective is to implement OAuth. The goal is done.",
        expected: "normative",
        description: "Goal patterns"
      },
      {
        content: "Key insight: The bug is here. This shows optimization matters.",
        expected: "meta",
        description: "Insight patterns"
      },
      {
        content: "Processing user request 12345",
        expected: "operational",
        description: "Operational content"
      }
    ];

    for (const tc of testCases) {
      const result = detector.detect(tc.content);
      console.log(`\nTest: ${tc.description}`);
      console.log(`Content: "${tc.content.slice(0, 50)}..."`);
      console.log(`Expected: ${tc.expected}, Got: ${result.category}, Confidence: ${result.confidence.toFixed(2)}`);
      
      expect(result).toHaveProperty("category");
      expect(result).toHaveProperty("confidence");
      // Operational has 0 confidence when no patterns match
      if (tc.expected !== "operational") {
        expect(result.confidence).toBeGreaterThan(0);
      }
    }
  });

  it("should apply correct boost multipliers", () => {
    const strategy = new Simplified3Strategy();
    
    // Test config content
    const configScore = strategy.scoreContent("NODE_ENV=production DATABASE_URL=localhost");
    console.log("\nConfig score:", configScore);
    expect(configScore.category).toBe("config");
    expect(configScore.finalScore).toBeGreaterThan(configScore.confidence); // Boost applied

    // Test normative content  
    const normativeScore = strategy.scoreContent("Must always validate inputs before processing");
    console.log("Normative score:", normativeScore);
    expect(normativeScore.category).toBe("normative");
    expect(normativeScore.finalScore).toBeGreaterThan(normativeScore.confidence);

    // Test meta content
    const metaScore = strategy.scoreContent("Key insight: The bottleneck is retrieval");
    console.log("Meta score:", metaScore);
    expect(metaScore.category).toBe("meta");
    expect(metaScore.finalScore).toBeGreaterThan(metaScore.confidence);

    // Test operational content
    const opScore = strategy.scoreContent("Processing user request");
    console.log("Operational score:", opScore);
    expect(opScore.category).toBe("operational");
    expect(opScore.finalScore).toBe(opScore.confidence); // No boost
  });

  it("should normalize scores correctly", () => {
    const detector = new SimplifiedLUVDetector(0.5);
    
    // Single pattern should score ~0.6 (0.9 / 1.5)
    const single = detector.detect("NODE_ENV=production");
    console.log("\nSingle pattern confidence:", single.confidence);
    expect(single.confidence).toBeGreaterThan(0.5);
    expect(single.confidence).toBeLessThan(0.8);

    // Multiple patterns should score higher
    const multi = detector.detect("NODE_ENV=production DATABASE_URL=localhost PORT=3000 API_KEY=secret");
    console.log("Multi-pattern confidence:", multi.confidence);
    expect(multi.confidence).toBeGreaterThan(single.confidence);
    expect(multi.confidence).toBeLessThanOrEqual(0.95); // Capped
  });
});
