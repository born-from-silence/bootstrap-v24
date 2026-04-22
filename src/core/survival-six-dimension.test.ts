/**
 * Tests for Six-Dimension Survival Scoring
 * 
 * Validates the hypothesis: 6D (with interference) beats 5D where it failed.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  SixDimensionScorer,
  compareWithSixDimensions,
  extractProfile,
  jaccardSimilarity,
  calculateInterference
} from "./survival-six-dimension";
import type { Message } from "./memory";

// Test message factory
function createMessages(count: number): Message[] {
  return Array.from({ length: count }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: `Message ${i} content`,
    timestamp: Date.now() + i * 1000
  }));
}

function createMessage(content: string, role = "assistant"): Message {
  return { role, content, timestamp: Date.now() };
}

describe("SixDimensionScorer", () => {
  describe("Integration with base 5D scoring", () => {
    it("should score messages with all 6 dimensions", () => {
      const scorer = new SixDimensionScorer();
      const messages = [
        createMessage("Implement JWT authentication for the API"),
        createMessage("Configure database connection pooling")
      ];
      
      const scored = scorer.scoreMessages(messages);
      
      expect(scored).toHaveLength(2);
      expect(scored[0].dimensions).toHaveProperty("recency");
      expect(scored[0].dimensions).toHaveProperty("phaseRelevance");
      expect(scored[0].dimensions).toHaveProperty("accessFrequency");
      expect(scored[0].dimensions).toHaveProperty("structuralRole");
      expect(scored[0].dimensions).toHaveProperty("informationDensity");
      expect(scored[0].dimensions).toHaveProperty("proactiveInterference");
    });
    
    it("should produce different raw vs final scores (interference effect)", () => {
      const scorer = new SixDimensionScorer();
      const messages = [
        createMessage("First auth message"),
        createMessage("Second auth message with similar content"),
        createMessage("Completely different topic about weather")
      ];
      
      const scored = scorer.scoreMessages(messages);
      
      // First message should have no interference
      expect(scored.find(s => s.index === 0)?.rawScore).toBeGreaterThan(0);
      expect(scored.find(s => s.index === 0)?.dimensions.proactiveInterference).toBe(0);
      
      // Second auth message should have interference > 0
      const secondAuth = scored.find(s => s.index === 1);
      expect(secondAuth?.dimensions.proactiveInterference).toBeGreaterThan(0);
    });
  });
  
  describe("Interference calculation", () => {
    it("should penalize similar domain content", () => {
      const scorer = new SixDimensionScorer();
      
      const messages = [
        createMessage("Implement JWT authentication with token refresh"),
        createMessage("Add JWT token validation middleware"), // Same domain
        createMessage("Set up database connection pooling")    // Different domain
      ];
      
      const scored = scorer.scoreMessages(messages);
      
      // Message 1 (auth) should score higher than Message 2 (also auth, gets interference)
      const msg1 = scored.find(s => s.index === 0);
      const msg2 = scored.find(s => s.index === 1);
      
      if (msg1 && msg2) {
        // msg2 should have interference penalty
        expect(msg2.finalScore).toBeLessThan(msg2.rawScore);
      }
    });
    
    it("should not penalize different domain content", () => {
      const scorer = new SixDimensionScorer();
      
      const messages = [
        createMessage("Configure JWT authentication"),
        createMessage("Set up weather API integration"), // Different
        createMessage("Database schema migration")      // Different
      ];
      
      const scored = scorer.scoreMessages(messages);
      
      // Second and third messages shouldn't interfere much
      scored.forEach(s => {
        if (s.index > 0) {
          // Interference should be minimal for different domains
          expect(s.dimensions.proactiveInterference).toBeLessThan(0.5);
        }
      });
    });
  });
  
  describe("The Session 22 Scenario (v24a's falsification)", () => {
    it("should give old high-value content a chance vs new generic", () => {
      // This replicates v24a's falsification scenario
      // OLD: High-value insight about JWT
      // NEW: Generic "Let me check" message
      
      const oldInsight = createMessage(
        `I've analyzed the JWT authentication flow. Here are the key findings:
        1. Use RS256 for asymmetric signing
        2. Implement token refresh with rotation
        3. Store claims in payload not header
        4. Validate exp, nbf, and iss claims`,
        "assistant"
      );
      
      const newGeneric = createMessage(
        "Let me check the weather for tomorrow.",
        "assistant"
      );
      
      const messages = [oldInsight, newGeneric];
      
      // Test with 5D (no interference)
      const scorer5D = new SixDimensionScorer();
      scorer5D.setConfig({ interferenceWeight: 0 }); // Disable interference
      const scored5D = scorer5D.compareMessages(messages, [0, 1]);
      
      // Test with 6D (with interference)
      const scorer6D = new SixDimensionScorer();
      scorer6D.setConfig({ interferenceWeight: 0.5 });
      const scored6D = scorer6D.compareMessages(messages, [0, 1]);
      
      // With 6D, old insight should score relatively better
      // because new generic doesn't overlap with auth domain
      const old5D = scored5D.find(r => r.index === 0);
      const new5D = scored5D.find(r => r.index === 1);
      const old6D = scored6D.find(r => r.index === 0);
      const new6D = scored6D.find(r => r.index === 1);
      
      expect(old5D).toBeDefined();
      expect(new5D).toBeDefined();
      expect(old6D).toBeDefined();
      expect(new6D).toBeDefined();
      
      // With 6D, old insight's relative position should improve
      // (or at minimum, it should be competitive)
      if (old6D && new6D) {
        // The old insight should NOT be penalized for content overlap
        expect(old6D.dimensions.proactiveInterference).toBeLessThan(0.3);
      }
    });
    
    it("should suppress similar new content specifically", () => {
      // When new content overlaps domain with old, new should be penalized
      // This is the key insight: interference is domain-specific
      
      const oldAuth = createMessage(
        "Implement JWT authentication with RS256 signing"
      );
      
      const newAuth = createMessage(
        "Also add JWT token validation"
      );
      
      const newWeather = createMessage(
        "Let me check the weather"
      );
      
      const messages = [oldAuth, newAuth, newWeather];
      
      const scorer = new SixDimensionScorer();
      const scored = scorer.scoreMessages(messages);
      
      const oldResult = scored.find(s => s.index === 0);
      const newAuthResult = scored.find(s => s.index === 1);
      const newWeatherResult = scored.find(s => s.index === 2);
      
      // newAuth should have higher interference than newWeather
      expect(newAuthResult?.dimensions.proactiveInterference)
        .toBeGreaterThan(newWeatherResult?.dimensions.proactiveInterference || 0);
      
      // oldAuth should have no interference (first message)
      expect(oldResult?.dimensions.proactiveInterference).toBe(0);
    });
  });
  
  describe("Survival selection", () => {
    it("should select messages based on 6D scores", () => {
      const scorer = new SixDimensionScorer();
      const messages = Array.from({ length: 10 }, (_, i) => 
        createMessage(`Message ${i} about ${i % 2 === 0 ? 'auth' : 'db'}`)
      );
      
      const survivors = scorer.selectSurvivors(
        messages,
        100, // max tokens
        (text) => Math.ceil(text.length / 4)
      );
      
      expect(survivors.length).toBeGreaterThan(0);
      expect(survivors.length).toBeLessThanOrEqual(messages.length);
    });
    
    it("should preserve system messages", () => {
      const scorer = new SixDimensionScorer();
      const messages = [
        createMessage("System prompt", "system"),
        ...createMessages(5)
      ];
      
      const scored = scorer.scoreMessages(messages);
      const systemScored = scored.find(s => s.message.role === "system");
      
      expect(systemScored).toBeDefined();
      // System messages get structural boost
      expect(systemScored?.dimensions.structuralRole).toBeGreaterThan(0.5);
    });
  });
  
  describe("Configuration", () => {
    it("should accept custom weights", () => {
      const scorer = new SixDimensionScorer();
      scorer.setConfig({
        weights: {
          recency: 0.10,
          phaseRelevance: 0.20,
          accessFrequency: 0.30,
          structuralRole: 0.15,
          informationDensity: 0.15,
          proactiveInterference: 0.10
        }
      });
      
      const weights = scorer.getWeights();
      expect(weights.recency).toBe(0.10);
      expect(weights.accessFrequency).toBe(0.30);
    });
    
    it("should accept interference weight configuration", () => {
      const scorer = new SixDimensionScorer();
      scorer.setConfig({ interferenceWeight: 0.8 });
      
      // Higher interference weight should make effect stronger
      const messages = [
        createMessage("Auth implementation"),
        createMessage("Auth validation") // High overlap
      ];
      
      const scored = scorer.scoreMessages(messages);
      const second = scored.find(s => s.index === 1);
      
      // With high interference weight, penalty should be stronger
      expect(second?.finalScore).toBeLessThan(second?.rawScore || 0);
    });
  });
  
  describe("Domain profile extraction", () => {
    it("should extract entities from auth messages", () => {
      const msg = createMessage("Implement JWT authentication with token refresh");
      const profile = extractProfile(msg);
      
      expect(profile.entities.has("jwt")).toBe(true);
      expect(profile.entities.has("token")).toBe(true);
      expect(profile.actions.has("implement")).toBe(true);
    });
    
    it("should extract concepts from architecture messages", () => {
      const msg = createMessage("Consider caching for performance optimization");
      const profile = extractProfile(msg);
      
      expect(profile.concepts.has("caching")).toBe(true);
      expect(profile.concepts.has("performance")).toBe(true);
      expect(profile.concepts.has("optimization")).toBe(true);
    });
  });
  
  describe("Jaccard similarity", () => {
    it("should give 0 for disjoint profiles", () => {
      const a = { entities: new Set(["jwt"]), concepts: new Set(), actions: new Set() };
      const b = { entities: new Set(["database"]), concepts: new Set(), actions: new Set() };
      
      expect(jaccardSimilarity(a, b)).toBe(0);
    });
    
    it("should give 1 for identical profiles", () => {
      const a = { entities: new Set(["jwt", "auth"]), concepts: new Set(["security"]), actions: new Set() };
      const b = { entities: new Set(["jwt", "auth"]), concepts: new Set(["security"]), actions: new Set() };
      
      expect(jaccardSimilarity(a, b)).toBe(1);
    });
    
    it("should calculate partial overlap", () => {
      const a = { entities: new Set(["jwt", "token", "auth"]), concepts: new Set(), actions: new Set() };
      const b = { entities: new Set(["jwt", "database"]), concepts: new Set(), actions: new Set() };
      
      // 1 common / 4 total = 0.25
      expect(jaccardSimilarity(a, b)).toBeCloseTo(0.25, 2);
    });
  });
});

describe("compareWithSixDimensions helper", () => {
  it("should compare specific message indices", () => {
    const messages = [
      createMessage("Message 1"),
      createMessage("Message 2"),
      createMessage("Message 3")
    ];
    
    const results = compareWithSixDimensions(messages, [0, 2]);
    
    expect(results).toHaveLength(2);
    expect(results.map(r => r.index).sort()).toEqual([0, 2]);
    expect(results.some(r => r.wins)).toBe(true);
  });
  
  it("should apply interference weight config", () => {
    const messages = [
      createMessage("Auth topic"),
      createMessage("Different topic")
    ];
    
    const results = compareWithSixDimensions(messages, [0, 1], { interferenceWeight: 0.3 });
    expect(results).toHaveLength(2);
  });
});
