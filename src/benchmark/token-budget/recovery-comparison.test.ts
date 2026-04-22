/**
 * Recovery Comparison: Flat vs Phase-Aware vs Token-Density
 */
import { describe, it, expect } from "vitest";

type Category = "insight" | "constraint" | "config" | "operational";

interface TestSession {
  id: string;
  category: Category;
  confidence: number;
  tokens: number;
}

const TEST_DATA: TestSession[] = [
  { id: "s1", category: "insight", confidence: 0.95, tokens: 22 },
  { id: "s2", category: "constraint", confidence: 0.95, tokens: 25 },
  { id: "s3", category: "config", confidence: 0.95, tokens: 18 },
  { id: "s4", category: "operational", confidence: 0.85, tokens: 8 },
];

describe("4-Barrier Recovery Comparison", () => {
  it("shows why 75% coverage is the hard limit", async () => {
    const totalNeeded = TEST_DATA.reduce((sum, s) => sum + s.tokens, 0);
    const budget = 60;
    
    console.log("\n=== Physical Constraint Analysis ===");
    console.log(`Need: ${totalNeeded} tokens (22+25+18+8)`);
    console.log(`Budget: ${budget} tokens`);
    console.log(`Gap: ${totalNeeded - budget} tokens short`);
    console.log(`Theoretical max: 3/4 categories (60/73 = 82% by volume, but category-bounded)`);
    
    expect(totalNeeded).toBeGreaterThan(budget);
    
    // Sort by tokens (smallest first) = best possible packing
    const sorted = [...TEST_DATA].sort((a, b) => a.tokens - b.tokens);
    const selected: TestSession[] = [];
    let used = 0;
    for (const s of sorted) {
      if (used + s.tokens <= budget) {
        selected.push(s);
        used += s.tokens;
      }
    }
    
    console.log(`\nOptimal packing (smallest first): ${selected.length}/4 categories`);
    console.log(`Can fit: ${selected.map(s => s.category).join(", ")}`);
    console.log(`Tokens used: ${used}/${budget}`);
    
    // Maximum 3 categories in 60 tokens
    expect(selected.length).toBeLessThanOrEqual(3);
  });
  
  it("compares flat vs phase-adaptive vs token-density", async () => {
    const budget = 60;
    
    // Flat scoring
    const flatBoosts: Record<Category, number> = {
      insight: 1.5, constraint: 1.5, config: 1.45, operational: 1.0
    };
    
    const flat = [...TEST_DATA]
      .map(s => ({ ...s, score: s.confidence * flatBoosts[s.category] }))
      .sort((a, b) => b.score - a.score);
    
    // Phase-adaptive (execution phase)
    const execBoosts: Record<Category, number> = {
      insight: 1.2, constraint: 1.5, config: 1.1, operational: 1.5
    };
    
    const adaptive = [...TEST_DATA]
      .map(s => ({ ...s, score: s.confidence * execBoosts[s.category] }))
      .sort((a, b) => b.score - a.score);
    
    // Token-density
    const density = [...TEST_DATA]
      .map(s => ({ ...s, score: s.confidence * execBoosts[s.category], 
                   density: (s.confidence * execBoosts[s.category]) / s.tokens }))
      .sort((a, b) => b.density - a.density);
    
    // Select until budget full
    function select(data: typeof flat): { selected: TestSession[], tokens: number, hasOperational: boolean } {
      const out: TestSession[] = [];
      let used = 0;
      for (const s of data) {
        if (used + s.tokens <= budget) {
          out.push(s);
          used += s.tokens;
        }
      }
      return { selected: out, tokens: used, hasOperational: out.some(s => s.category === "operational") };
    }
    
    const flatResult = select(flat);
    const adaptiveResult = select(adaptive);
    const densityResult = select(density);
    
    console.log("\n=== Strategy Comparison (Execution Phase) ===");
    console.log(`Flat:        ${flatResult.selected.length}/4, ops=${flatResult.hasOperational ? 'YES' : 'NO'}, ${flatResult.tokens}t`);
    console.log(`Adaptive:    ${adaptiveResult.selected.length}/4, ops=${adaptiveResult.hasOperational ? 'YES' : 'NO'}, ${adaptiveResult.tokens}t`);
    console.log(`Density:     ${densityResult.selected.length}/4, ops=${densityResult.hasOperational ? 'YES' : 'NO'}, ${densityResult.tokens}t`);
    
    console.log("\nOrder of selection:");
    console.log(`Flat:     ${flat.map(s => s.category).join(" → ")}`);
    console.log(`Adaptive: ${adaptive.map(s => s.category).join(" → ")}`);
    console.log(`Density:  ${density.map(s => s.category).join(" → ")}`);
    
    // Verify all achieve 3/4 (or less)
    expect(flatResult.selected.length).toBeLessThanOrEqual(3);
    expect(adaptiveResult.selected.length).toBeLessThanOrEqual(3);
    expect(densityResult.selected.length).toBeLessThanOrEqual(3);
    
    // Key finding: flat doesn't prioritize operational, adaptive/density do
    // But adaptive may STILL lose operational to budget (see below)
  });
});
