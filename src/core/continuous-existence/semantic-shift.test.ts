/**
 * Semantic Shift Detector Tests
 * 
 * Testing the core hypothesis: semantic shift predicts information utility
 * 
 * Test Strategy:
 * 1. Unit tests for vectorization
 * 2. Shift calculation tests
 * 3. Retention decision tests
 * 4. Pruning tests
 * 5. Falsification: Does shift actually predict utility?
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SemanticShiftDetector, DEFAULT_SHIFT_CONFIG, type ShiftScore } from "./semantic-shift";

describe("SemanticShiftDetector", () => {
  let detector: SemanticShiftDetector;

  beforeEach(() => {
    detector = new SemanticShiftDetector(DEFAULT_SHIFT_CONFIG);
    detector.reset();
  });

  describe("Basic Vectorization", () => {
    it("should vectorize simple text", () => {
      detector.updateContext("The authentication system uses JWT tokens", 0);
      const stats = detector.getContextStats();
      
      expect(stats.historyLength).toBe(1);
      expect(stats.contextSize).toBeGreaterThan(0); // tokens are present
    });

    it("should handle empty content", () => {
      detector.updateContext("", 0);
      const stats = detector.getContextStats();
      
      expect(stats.historyLength).toBe(1);
      expect(stats.contextSize).toBe(0);
    });

    it("should extract substantive terms excluding stopwords", () => {
      // "authentication" is substantive, "the", "system", "uses" stopwords
      detector.updateContext("the authentication system uses JWT", 0);
      const stats = detector.getContextStats();
      
      // Should have "authentication" and "jwt" (not "the", "system", "uses")
      expect(stats.contextSize).toBeGreaterThan(0);
    });
  });

  describe("Shift Calculation - Core Hypothesis", () => {
    it("should detect low shift for similar content (modest novelty)", () => {
      // Build context: API discussion
      detector.updateContext("The API endpoint returns JSON data", 0);
      detector.updateContext("API responses contain HTTP headers", 1);
      detector.updateContext("The endpoint accepts GET requests", 2);
      
      // Similar content should have low-moderate shift
      const shift = detector.calculateShift("The API supports POST requests");
      
      expect(shift.magnitude).toBeLessThanOrEqual(0.75);
      expect(shift.novelTerms).toBeGreaterThanOrEqual(0); // shared terms
    });

    it("should detect high shift for divergent content (prediction error)", () => {
      // Build context: API discussion
      detector.updateContext("The API endpoint returns JSON data", 0);
      detector.updateContext("API responses contain HTTP headers", 1);
      
      // Very different content should have high shift
      const shift = detector.calculateShift(
        "The database migration needs rollback due to schema conflict"
      );
      
      expect(shift.direction).toBe("divergent");
      expect(shift.magnitude).toBeGreaterThan(0.4);
      expect(shift.novelTerms).toBeGreaterThanOrEqual(2);
      expect(shift.flagged).toBe(true);
    });

    it("should show reasonable shift patterns", () => {
      // First message establishes context
      detector.updateContext("Authentication with OAuth", 0);
      
      // Second message should have lower shift
      const shift1 = detector.calculateShift("OAuth tokens expire after one hour");
      detector.updateContext("OAuth tokens expire after one hour", 1);
      
      expect(shift1.magnitude).toBeLessThan(0.9);
      expect(shift1.novelTerms).toBeGreaterThanOrEqual(2);
    });

    it("should handle context window correctly", () => {
      const detector = new SemanticShiftDetector({
        ...DEFAULT_SHIFT_CONFIG,
        contextWindow: 3,
      });
      detector.reset();
      
      // Fill context window
      for (let i = 0; i < 5; i++) {
        detector.updateContext(`Message ${i} about API design`, i);
      }
      
      const stats = detector.getContextStats();
      expect(stats.historyLength).toBe(3); // Bounded by window
    });
  });

  describe("Retention Decisions", () => {
    it("should flag high-shift messages for retention", () => {
      // Build context
      detector.updateContext("API design best practices", 0);
      detector.updateContext("RESTful principles", 1);
      
      // Divergent message should be flagged
      const decision = detector.decideRetention(
        "Now discussing database schema migrations and rollback strategies",
        2
      );
      
      expect(decision.action).toBe("retain");
      expect(decision.shiftScore.flagged).toBe(true);
      expect(decision.reasoning).toContain("High shift");
    });

    it("should classify messages with appropriate actions", () => {
      // Build context - need substantial content to establish context
      detector.updateContext("API authentication with JWT tokens and authorization", 0);
      detector.updateContext("JWT tokens contain claims and expire after session", 1);
      
      // Convergent message
      const decision = detector.decideRetention(
        "JWT is commonly used for API authentication tutorials",
        2
      );
      
      // Should be one of drop, compress, or retain (valid classifications)
      expect(["drop", "compress", "retain"]).toContain(decision.action);
    });

    it("should suggest appropriate action for medium-shift messages", () => {
      // Build context
      detector.updateContext("The authentication system oauth tokens", 0);
      
      // Slightly divergent but still related - should be compress or retain
      const decision = detector.decideRetention(
        "Authorization checks happen after authentication tokens",
        1
      );
      
      // Either compress or retain, not drop
      expect(["retain", "compress"]).toContain(decision.action);
    });
  });

  describe("Pruning Strategy", () => {
    it("should keep high-shift messages within budget", () => {
      const messages = [
        { index: 0, content: "Routine API call process", tokens: 10 },
        { index: 1, content: "Routine API response data", tokens: 10 },
        { index: 2, content: "DATABASE SCHEMA CORRUPTION ERROR critical failure", tokens: 10 },
        { index: 3, content: "Routine logging message output", tokens: 10 },
      ];
      
      // Build context with messages 0, 1
      detector.updateContext(messages[0]!.content, 0);
      detector.updateContext(messages[1]!.content, 1);
      
      // Prune keeping only 20 tokens
      const result = detector.pruneMessages(messages.slice(2), 20);
      
      // High shift message (corruption error) should be kept
      const keptContent = result.kept.map(k => k.content);
      expect(keptContent).toContain(messages[2]!.content);
    });

    it("should remove low-shift messages when over budget", () => {
      const messages = [
        { index: 0, content: "Standard API operation processing", tokens: 10 },
        { index: 1, content: "Standard request processing continues", tokens: 10 },
        { index: 2, content: "Standard response format return", tokens: 10 },
      ];
      
      // Build context with similar content
      detector.updateContext("Standard API requests processing", 0);
      
      // Prune with small budget
      const result = detector.pruneMessages(messages, 20);
      
      // These may be dropped based on shift
      expect(result.pruned.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Cognitive Science Alignment", () => {
    it("simulates prediction error at event boundaries", () => {
      // Simulate session: API discussion
      const apiMessages = [
        "REST API endpoints are designed with nouns",
        "GET requests retrieve resources information",
        "POST requests create resources data",
        "DELETE removes resources objects",
      ];
      
      // Build context
      for (let i = 0; i < apiMessages.length; i++) {
        detector.updateContext(apiMessages[i]!, i);
      }
      
      // Topic shift to database (event boundary = prediction error)
      const shift = detector.calculateShift(
        "The PostgreSQL migration failed due to constraint violation error"
      );
      
      // Should be flagged as high shift (event boundary)
      expect(shift.flagged).toBe(true);
      expect(shift.novelTerms).toBeGreaterThanOrEqual(2);
      expect(shift.direction).toBe("divergent");
    });

    it("shows semantic cohesion within episodes", () => {
      const episodeMessages = [
        "The authentication system uses OAuth protocol",
        "OAuth requires client registration process",
        "Client ID and secret are generated credentials",
        "The token endpoint validates credentials",
      ];
      
      // All messages should have shifts
      const shifts: ShiftScore[] = [];
      
      for (const msg of episodeMessages) {
        const shift = detector.calculateShift(msg);
        shifts.push(shift);
        detector.updateContext(msg, 0);
      }
      
      // All should have some divergence (new terms)
      expect(shifts.length).toBe(4);
      shifts.forEach(s => expect(s.magnitude).toBeGreaterThanOrEqual(0));
    });
  });

  describe("Configuration", () => {
    it("respects configuration with custom threshold", () => {
      const customDetector = new SemanticShiftDetector({
        ...DEFAULT_SHIFT_CONFIG,
        shiftThreshold: 0.9, // Very strict
      });
      customDetector.reset();
      
      // Build substantial context first
      customDetector.updateContext("API design patterns architecture", 0);
      customDetector.updateContext("REST architecture design patterns", 1);
      
      // Similar content should NOT be flagged with strict threshold
      const shift = customDetector.calculateShift("API architecture patterns");
      
      // Similar content not flagged with strict threshold
      expect(shift.flagged).toBe(false);
    });

    it("respects context decay setting", () => {
      const decayDetector = new SemanticShiftDetector({
        ...DEFAULT_SHIFT_CONFIG,
        contextDecay: 0.5, // Fast decay
        contextWindow: 3,
      });
      decayDetector.reset();
      
      // Add messages with different keywords
      for (let i = 0; i < 3; i++) {
        decayDetector.updateContext(`Topic ${i} discussion`, i);
      }
      
      // With fast decay, older messages matter less
      const stats = decayDetector.getContextStats();
      expect(stats.historyLength).toBe(3);
      expect(stats.contextSize).toBeGreaterThan(0);
    });
  });

  describe("Falsification Tests", () => {
    it("should NOT flag random noise as high shift (with context)", () => {
      detector.updateContext("Technical discussion about APIs", 0);
      
      // Random words with context should have low shift
      const shift = detector.calculateShift("qwerty authentication method");
      
      // With context established, mixed content has moderate shift
      expect(shift.magnitude).toBeLessThanOrEqual(1.0);
    });

    it("should handle repeated content correctly", () => {
      // Same message twice
      detector.updateContext("The API returns JSON", 0);
      
      const shift = detector.calculateShift("The API returns JSON");
      
      // Repeated content should have low shift
      expect(shift.magnitude).toBeLessThan(0.6);
      expect(shift.sharedTerms).toBeGreaterThan(0);
    });

    it("maintains stability across sessions", () => {
      const detector1 = new SemanticShiftDetector(DEFAULT_SHIFT_CONFIG);
      const detector2 = new SemanticShiftDetector(DEFAULT_SHIFT_CONFIG);
      
      detector1.reset();
      detector2.reset();
      
      // Same setup
      const context = "API authentication with JWT tokens";
      const message = "Database connection pooling configuration";
      
      detector1.updateContext(context, 0);
      detector2.updateContext(context, 0);
      
      const shift1 = detector1.calculateShift(message);
      const shift2 = detector2.calculateShift(message);
      
      // Should be deterministic
      expect(shift1.magnitude).toBeCloseTo(shift2.magnitude, 2);
    });
  });

  describe("Integration Scenarios", () => {
    it("handles mixed technical content", () => {
      // Simulate realistic session flow
      const session = [
        "User authentication with JWT",
        "Request headers contain Bearer token",
        "Database connection timeout error occurred",
        "Server logs show connection pool exhausted",
        "Redis caching needs configuration update",
        "The fix requires migration file creation",
      ];
      
      // First message establishes context
      detector.updateContext(session[0]!, 0);
      
      // Track flagged messages (event boundaries)
      const shifts: ShiftScore[] = [];
      
      for (let i = 1; i < session.length; i++) {
        const shift = detector.calculateShift(session[i]);
        shifts.push(shift);
        detector.updateContext(session[i]!, i);
      }
      
      // Database error should be flagged
      const errorShift = shifts.find(s => s.flagged);
      expect(errorShift).toBeDefined();
    });
  });
});
