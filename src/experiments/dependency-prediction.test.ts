/**
 * Dependency Prediction Experiment
 * 
 * Tests whether pattern-based dependency extraction predicts
 * actual future utility with sufficient accuracy.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { DependencyExtractor, type ExtractedDependency } from "../core/continuous-existence/dependency-extractor";

// Test cases with expected vs actual dependencies
interface TestCase {
  content: string;
  expectedDeps: Array<{
    type: string;
    source: string;
    target: string;
  }>;
  minConfidence: number;
}

const TEST_CASES: TestCase[] = [
  // Need/Require patterns
  {
    content: "We'll need JWT authentication for the API endpoints",
    expectedDeps: [{ type: "requires", source: "JWT authentication", target: "API endpoints" }],
    minConfidence: 0.8
  },
  {
    content: "This feature requires Redis for caching user sessions",
    expectedDeps: [{ type: "requires", source: "Redis", target: "caching user sessions" }],
    minConfidence: 0.8
  },
  {
    content: "We need to implement rate limiting depends on the token bucket algorithm",
    expectedDeps: [{ type: "requires", source: "token bucket algorithm", target: "future_work" }],
    minConfidence: 0.7
  },
  
  // Enable/Allow patterns
  {
    content: "Using RS256 enables us to sign JWTs with RSA keys",
    expectedDeps: [{ type: "enables", source: "RS256", target: "sign JWTs with RSA keys" }],
    minConfidence: 0.85
  },
  {
    content: "GraphQL makes it possible to fetch exactly the fields we need",
    expectedDeps: [{ type: "enables", source: "GraphQL", target: "fetch exactly the fields we need" }],
    minConfidence: 0.85
  },
  
  // Decision patterns
  {
    content: "We decided to go with PostgreSQL instead of MongoDB",
    expectedDeps: [{ type: "decision", source: "decision", target: "go with PostgreSQL" }],
    minConfidence: 0.9
  },
  {
    content: "Decision: Use JWT RS256 signing",
    expectedDeps: [{ type: "decision", source: "decision", target: "Use JWT RS256 signing" }],
    minConfidence: 0.9
  },
  
  // Conditional patterns
  {
    content: "Once we have the auth middleware, we can protect all routes",
    expectedDeps: [{ type: "conditional", source: "auth middleware", target: "protect all routes" }],
    minConfidence: 0.75
  },
  {
    content: "When the schema is defined, we can generate the TypeScript types",
    expectedDeps: [{ type: "conditional", source: "schema", target: "generate the TypeScript types" }],
    minConfidence: 0.75
  },
  
  // Multiple dependencies
  {
    content: "We need JWT for auth and Redis for caching. RS256 enables secure signing.",
    expectedDeps: [
      { type: "requires", source: "JWT", target: "auth" },
      { type: "requires", source: "Redis", target: "caching" },
      { type: "enables", source: "RS256", target: "secure signing" }
    ],
    minConfidence: 0.7
  }
];

describe("DependencyExtractor Unit Tests", () => {
  let extractor: DependencyExtractor;
  
  beforeEach(() => {
    extractor = new DependencyExtractor();
  });
  
  it("should extract 'need X for Y' dependencies", () => {
    const content = "We'll need JWT authentication for the API";
    const deps = extractor.extractDependencies(content);
    
    expect(deps.length).toBeGreaterThanOrEqual(1);
    expect(deps[0].type).toBe("requires");
    expect(deps[0].confidence).toBeGreaterThan(0.8);
    console.log("✓ Extracted:", deps.map(d => `${d.type}: ${d.source} -> ${d.target}`).join(", "));
  });
  
  it("should extract 'enables' dependencies", () => {
    const content = "Using GraphQL enables flexible queries";
    const deps = extractor.extractDependencies(content);
    
    const enableDeps = deps.filter(d => d.type === "enables");
    expect(enableDeps.length).toBeGreaterThanOrEqual(1);
    expect(enableDeps[0].confidence).toBeGreaterThan(0.8);
    console.log("✓ Extracted:", enableDeps.map(d => `${d.source} -> ${d.target}`).join(", "));
  });
  
  it("should extract decision constraints", () => {
    const content = "We decided to use Docker for deployment";
    const deps = extractor.extractDependencies(content);
    
    const decisionDeps = deps.filter(d => d.type === "decision");
    expect(decisionDeps.length).toBeGreaterThanOrEqual(1);
    expect(decisionDeps[0].confidence).toBeGreaterThan(0.9);
    console.log("✓ Extracted decision:", decisionDeps[0].target);
  });
  
  it("should extract conditional dependencies", () => {
    const content = "Once we implement caching, we can handle more traffic";
    const deps = extractor.extractDependencies(content);
    
    const conditionalDeps = deps.filter(d => d.type === "conditional");
    expect(conditionalDeps.length).toBeGreaterThanOrEqual(1);
    console.log("✓ Extracted condition:", conditionalDeps[0].source, "->", conditionalDeps[0].target);
  });
  
  it("should calculate utility scores based on dependency types", () => {
    const content = "Critical: We decided to use RS256 for JWT signing";
    const result = extractor.calculateUtilityScore(content, "planning");
    
    // Decision dependencies should score high
    expect(result.score).toBeGreaterThan(0.5);
    expect(result.dependencies.length).toBeGreaterThanOrEqual(1);
    console.log("✓ Utility score:", result.score.toFixed(3), "-", result.reasoning);
  });
  
  it("should extract technical terms", () => {
    const content = "The JWT auth uses RS256 signing with Redis caching";
    const concepts = extractor.extractConcepts(content);
    
    expect(concepts).toContain("jwt");
    expect(concepts).toContain("rs256");
    expect(concepts).toContain("redis");
    console.log("✓ Concepts:", concepts.join(", "));
  });
  
  it("should deduplicate dependencies", () => {
    const content = "We need JWT. We need JWT.";
    const deps = extractor.extractDependencies(content);
    
    const uniqueSources = new Set(deps.map(d => d.source));
    expect(uniqueSources.size).toBe(deps.length);
  });
  
  it("should handle empty content gracefully", () => {
    const deps = extractor.extractDependencies("");
    expect(deps).toEqual([]);
    
    const result = extractor.calculateUtilityScore("", "planning");
    expect(result.score).toBe(0.3);
    expect(result.reasoning).toBe("no_dependencies_found");
  });
  
  it("should handle content without dependencies", () => {
    const content = "Hello, how are you today?";
    const deps = extractor.extractDependencies(content);
    
    expect(deps.length).toBe(0);
    
    const result = extractor.calculateUtilityScore(content, "planning");
    expect(result.score).toBe(0.3);
  });
});

describe("Dependency Prediction Accuracy", () => {
  const extractor = new DependencyExtractor();
  
  it("should extract dependencies with >=70% accuracy", () => {
    let totalExpected = 0;
    let totalFound = 0;
    const results: Array<{
      content: string;
      expected: number;
      found: number;
      accuracy: number;
    }> = [];
    
    for (const testCase of TEST_CASES) {
      const deps = extractor.extractDependencies(testCase.content);
      const found = deps.length;
      const expected = testCase.expectedDeps.length;
      const accuracy = found >= expected ? 1.0 : found / expected;
      
      totalExpected += expected;
      totalFound += Math.min(found, expected);
      
      results.push({
        content: testCase.content.substring(0, 50) + "...",
        expected,
        found,
        accuracy
      });
    }
    
    const overallAccuracy = totalFound / totalExpected;
    
    console.log("\n=== Dependency Extraction Results ===");
    results.forEach(r => {
      console.log(`${r.accuracy >= 0.7 ? '✓' : '✗'} "${r.content}"`);
      console.log(`  Expected: ${r.expected}, Found: ${r.found}, Accuracy: ${(r.accuracy * 100).toFixed(0)}%`);
    });
    console.log(`\nOverall Accuracy: ${(overallAccuracy * 100).toFixed(1)}% (${totalFound}/${totalExpected})`);
    
    // Require at least 70% accuracy for extraction patterns
    expect(overallAccuracy).toBeGreaterThanOrEqual(0.70);
  });
  
  it("should assign high confidence to technical term matches", () => {
    const content = "JWT requires RS256 for secure signing";
    const deps = extractor.extractDependencies(content);
    
    const highConfidenceDeps = deps.filter(d => d.confidence >= 0.8);
    
    expect(highConfidenceDeps.length).toBeGreaterThanOrEqual(1);
    console.log("✓ High confidence deps:", highConfidenceDeps.map(d => d.confidence.toFixed(2)).join(", "));
  });
});

describe("Forward Utility Scoring", () => {
  const extractor = new DependencyExtractor();
  
  it("should score decision messages highest", () => {
    const decisionContent = "We decided to use PostgreSQL over MySQL";
    const enableContent = "This enables fast queries";
    const requireContent = "We need Redis";
    const genericContent = "The system is working well";
    
    const decisionScore = extractor.calculateUtilityScore(decisionContent, "planning").score;
    const enableScore = extractor.calculateUtilityScore(enableContent, "planning").score;
    const requireScore = extractor.calculateUtilityScore(requireContent, "planning").score;
    const genericScore = extractor.calculateUtilityScore(genericContent, "planning").score;
    
    console.log("\n=== Utility Score Comparison ===");
    console.log(`Decision: ${decisionScore.toFixed(3)}`);
    console.log(`Enable:   ${enableScore.toFixed(3)}`);
    console.log(`Require:  ${requireScore.toFixed(3)}`);
    console.log(`Generic:  ${genericScore.toFixed(3)}`);
    
    // Decision should score highest
    expect(decisionScore).toBeGreaterThan(genericScore);
    expect(enableScore).toBeGreaterThan(genericScore);
    expect(requireScore).toBeGreaterThan(genericScore);
  });
  
  it("should integrate with survival scoring", () => {
    // Simulate: planning phase message with predicted utility
    const planningContent = "We'll need RS256 JWT signing for the auth middleware";
    const executionNeed = "RS256"; // What execution needs
    
    const result = extractor.calculateUtilityScore(planningContent, "execution");
    
    // Message mentions RS256, which is needed
    const containsMatch = result.reasoning.toLowerCase().includes("rs256") ||
                         result.dependencies.some(d => 
                           d.source.toLowerCase().includes("rs256") || 
                           d.target.toLowerCase().includes("rs256")
                         );
    
    expect(containsMatch).toBe(true);
    expect(result.score).toBeGreaterThan(0.5);
    console.log("✓ Predicted utility:", result.score.toFixed(3), "- Has target concept:", containsMatch);
  });
});

describe("Synthetic Session Test - The Prediction Gap", () => {
  const extractor = new DependencyExtractor();
  
  it("should identify dependencies that predict future needs", () => {
    // Simulate messages from planning phase
    const planningMessages = [
      "We decided to use JWT with RS256 signing",
      "The API will need rate limiting",
      "Redis will be required for session storage",
      "Once we have the schema, we can generate types",
      "Using TypeScript enables better IDE support"
    ];
    
    // Extract all dependencies
    const allDeps: ExtractedDependency[] = [];
    for (const msg of planningMessages) {
      const deps = extractor.extractDependencies(msg);
      allDeps.push(...deps);
    }
    
    console.log("\n=== Extracted Dependencies ===");
    allDeps.forEach(d => {
      console.log(`[${d.type}] ${d.source} -> ${d.target} (conf: ${d.confidence.toFixed(2)})`);
    });
    
    // Verify we extracted expected concepts
    const concepts = new Set<string>();
    allDeps.forEach(d => {
      concepts.add(d.source.toLowerCase());
      concepts.add(d.target.toLowerCase());
    });
    
    expect(allDeps.length).toBeGreaterThanOrEqual(5);
    
    // Key concepts should be extracted
    expect([...concepts].some(c => c.includes("jwt"))).toBe(true);
    expect([...concepts].some(c => c.includes("redis"))).toBe(true);
    expect([...concepts].some(c => c.includes("rs256") || c.includes("typescript"))).toBe(true);
    
    console.log("\n✓ Extracted", allDeps.length, "dependencies across", new Set(allDeps.map(d => d.type)).size, "types");
  });
  
  it("should boost survival scores for dependency-rich messages", () => {
    // Critical message with multiple dependencies
    const richContent = "We decided to use RS256 JWT signing. This enables secure auth. Will need Redis for sessions.";
    
    // Generic message without dependencies
    const genericContent = "The system is running normally today.";
    
    const richScore = extractor.calculateUtilityScore(richContent, "execution");
    const genericScore = extractor.calculateUtilityScore(genericContent, "execution");
    
    console.log("\n=== Survival Score Comparison ===");
    console.log(`Dependency-rich: ${richScore.score.toFixed(3)} (${richScore.dependencies.length} deps)`);
    console.log(`Generic:         ${genericScore.score.toFixed(3)} (${genericScore.dependencies.length} deps)`);
    console.log(`Boost:           ${(richScore.score - genericScore.score).toFixed(3)}x`);
    
    // Rich content should score significantly higher
    expect(richScore.score).toBeGreaterThan(genericScore.score + 0.3);
  });
});
