/**
 * Surprise Detector Tests
 * 
 * Validates vocabulary novelty scoring for cross-domain battles
 */
import { describe, it, expect } from "vitest";
import { SurpriseDetector } from "./surprise-detector";
import type { Message } from "./survival-score";

describe("SurpriseDetector", () => {
  it("should detect novel technical terms", () => {
    const detector = new SurpriseDetector();
    
    const msg: Message = {
      role: "assistant",
      content: "JWT authentication with token refresh implemented"
    };

    const concepts = detector.extractConcepts(msg.content!);
    
    console.log("\n=== Concept Extraction ===");
    console.log("Technical terms:", [...concepts.technicalTerms]);
    console.log("Code patterns:", [...concepts.codePatterns]);
    console.log("Domain indicators:", [...concepts.domainIndicators]);
    
    // Should detect JWT, auth, token as domain concepts
    expect(concepts.domainIndicators.has("jwt")).toBe(true);
    expect(concepts.domainIndicators.has("authentication")).toBe(true);
    expect(concepts.domainIndicators.has("token")).toBe(true);
    expect(concepts.domainIndicators.has("refresh")).toBe(true);
  });

  it("should score novelty for first occurrence", () => {
    const detector = new SurpriseDetector();
    
    const msg: Message = {
      role: "assistant",
      content: "JWT authentication approach: use refresh tokens"
    };

    const surprise = detector.calculateSurprise(msg);
    
    console.log("\n=== First Message Surprise ===");
    console.log(`Novelty score: ${surprise.noveltyScore.toFixed(3)}`);
    console.log(`Total terms: ${surprise.totalTerms}`);
    console.log(`Novel terms: [${surprise.noveltyTerms.join(", ")}]`);
    
    // First occurrence should have high novelty
    expect(surprise.noveltyScore).toBeGreaterThan(0.5);
    expect(surprise.totalTerms).toBeGreaterThan(0);
  });

  it("should reduce surprise for repeated content", () => {
    const detector = new SurpriseDetector();
    
    const firstMsg: Message = {
      role: "assistant",
      content: "JWT authentication with token refresh"
    };
    
    const repeatMsg: Message = {
      role: "assistant",
      content: "The JWT tokens are now configured"
    };

    const firstSurprise = detector.calculateSurprise(firstMsg);
    const repeatSurprise = detector.calculateSurprise(repeatMsg);
    
    console.log("\n=== Repeat Surprise Comparison ===");
    console.log(`First message: ${firstSurprise.noveltyScore.toFixed(3)} (${firstSurprise.noveltyTerms.join(", ")})`);
    console.log(`Repeat message: ${repeatSurprise.noveltyScore.toFixed(3)} (${repeatSurprise.noveltyTerms.join(", ")})`);
    
    // Should have seen JWT, auth, token, refresh
    expect(firstSurprise.noveltyScore).toBeGreaterThan(repeatSurprise.noveltyScore);
  });

  it("should score generic content low on surprise", () => {
    const detector = new SurpriseDetector();
    
    const genericMsg: Message = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny."
    };

    const surprise = detector.calculateSurprise(genericMsg);
    
    console.log("\n=== Generic Message Surprise ===");
    console.log(`Novelty score: ${surprise.noveltyScore.toFixed(3)}`);
    console.log(`Total terms: ${surprise.totalTerms}`);
    
    // Generic content should have low/no surprise
    expect(surprise.totalTerms).toBe(0); // No technical terms
    expect(surprise.noveltyScore).toBe(0.5); // Default when no terms
  });

  it("should test cross-domain battle scenario", () => {
    const detector = new SurpriseDetector();
    
    // Simulate Session 22 scenario:
    // Old JWT insight (10 min ago) vs New weather response
    
    const oldJWT: Message = {
      role: "assistant",
      content: "Critical insight: JWT authentication prevents session hijacking. Use RS256 algorithm.",
      timestamp: Date.now() - 10 * 60 * 1000 // 10 min ago
    };
    
    const newWeather: Message = {
      role: "assistant",
      content: "Let me check the weather. Today will be sunny with highs of 72 degrees.",
      timestamp: Date.now()
    };

    const jwtSurprise = detector.calculateSurprise(oldJWT);
    const weatherSurprise = detector.calculateSurprise(newWeather);
    
    console.log("\n=== Cross-Domain Battle ===");
    console.log("JWT Insight:");
    console.log(`  Novelty: ${jwtSurprise.noveltyScore.toFixed(3)}`);
    console.log(`  Terms: [${jwtSurprise.noveltyTerms.join(", ")}]`);
    console.log("\nWeather Response:");
    console.log(`  Novelty: ${weatherSurprise.noveltyScore.toFixed(3)}`);
    console.log(`  Terms: ${weatherSurprise.noveltyTerms.length > 0 ? weatherSurprise.noveltyTerms.join(", ") : "(none)"}`);
    
    // JWT should have MUCH higher surprise than weather
    expect(jwtSurprise.noveltyScore).toBeGreaterThan(weatherSurprise.noveltyScore);
    expect(jwtSurprise.noveltyTerms.length).toBeGreaterThan(weatherSurprise.noveltyTerms.length);
    
    // JWT specifically should detect auth concepts
    const concepts = detector.extractConcepts(oldJWT.content!);
    expect(concepts.domainIndicators.has("jwt")).toBe(true);
    expect(concepts.domainIndicators.has("authentication")).toBe(true);
  });

  it("should accumulate seen concepts over time", () => {
    const detector = new SurpriseDetector();
    
    detector.calculateSurprise({ role: "assistant", content: "JWT auth" });
    const mid = detector.getSeenConcepts();
    expect(mid.domain).toBeGreaterThan(0);
    
    detector.calculateSurprise({ role: "assistant", content: "Redis cache and SQL database" });
    const end = detector.getSeenConcepts();
    expect(end.domain).toBeGreaterThan(mid.domain);
    
    console.log("\n=== Concept Accumulation ===");
    console.log(`Technical terms: ${end.technical}`);
    console.log(`Code patterns: ${end.code}`);
    console.log(`Domain concepts: ${end.domain}`);
  });
});
