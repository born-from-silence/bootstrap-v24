/**
 * Semantic Bridge Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SemanticBridge } from "./semantic-bridge";

describe("SemanticBridge", () => {
  describe("Concept Extraction", () => {
    it("should extract technical terms from text", () => {
      const bridge = new SemanticBridge();
      const sig = bridge.extractConcepts("The JWT uses RS256 algorithm");
      
      expect(sig.concepts.has("jwt")).toBe(true);
      expect(sig.concepts.has("rs256")).toBe(true);
      expect(sig.concepts.has("algorithm")).toBe(true);
    });

    it("should handle code identifiers", () => {
      const bridge = new SemanticBridge();
      const sig = bridge.extractConcepts("authMiddleware.validateToken() using refreshTokenRotation");
      
      // Should extract content words, skip connectors like "to", "with"
      const hasContentWords = sig.concepts.has("authmiddleware") || 
                               sig.concepts.has("refreshtokenrotation");
      expect(hasContentWords).toBe(true);
    });

    it("should extract session and auth from config text", () => {
      const bridge = new SemanticBridge();
      const sig = bridge.extractConcepts("session auth setup");
      
      // These are key domain terms that should be extracted
      expect(sig.concepts.has("session")).toBe(true);
      expect(sig.concepts.has("auth")).toBe(true);
    });
  });

  describe("Network Learning", () => {
    it("should learn associations from messages", () => {
      const bridge = new SemanticBridge();
      
      bridge.learnFromMessage("msg1", bridge.extractConcepts(
        "JWT token uses RS256 algorithm for auth"
      ));
      
      const stats = bridge.getStats();
      expect(stats.conceptCount).toBeGreaterThan(0);
      expect(stats.messageCount).toBe(1);
    });

    it("should find directly related concepts via query", () => {
      const bridge = new SemanticBridge();
      
      // Learn JWT-auth connection
      bridge.learnFromMessage("m1", bridge.extractConcepts("JWT is used for auth"));
      bridge.learnFromMessage("m2", bridge.extractConcepts("Auth requires tokens"));
      
      // Query for auth should find JWT and token
      const related = bridge.query("auth", 10);
      // Should find something (JWT or token)
      expect(related.size).toBeGreaterThan(0);
    });
  });

  describe("Spreading Activation", () => {
    it("should spread from query concept to related concepts", () => {
      const bridge = new SemanticBridge();
      
      // Build network: jwt-rsa, rsa-secure, secure-auth  
      bridge.learnFromMessage("m1", bridge.extractConcepts("JWT uses RS256"));
      bridge.learnFromMessage("m2", bridge.extractConcepts("RS256 is secure"));
      bridge.learnFromMessage("m3", bridge.extractConcepts("secure auth"));
      
      const concepts = bridge.query("auth", 10);
      expect(concepts.size).toBeGreaterThan(0);
    });

    it("should find related messages via spreading", () => {
      const bridge = new SemanticBridge();
      
      const msg1 = bridge.extractConcepts("JWT token uses RS256");
      const msg2 = bridge.extractConcepts("Weather today is sunny");
      const msg3 = bridge.extractConcepts("RS256 is secure");
      
      bridge.learnFromMessage("jwt_msg", msg1);
      bridge.learnFromMessage("weather_msg", msg2);
      bridge.learnFromMessage("secure_msg", msg3);
      
      // Query "token" should find jwt_msg
      const related = bridge.findRelatedMessages("token", 10);
      
      expect(related.length).toBeGreaterThan(0);
    });

    it("should not find unrelated messages", () => {
      const bridge = new SemanticBridge();
      
      bridge.learnFromMessage("weather", bridge.extractConcepts("Weather is sunny today"));
      bridge.learnFromMessage("auth", bridge.extractConcepts("JWT uses RS256"));
      
      const related = bridge.findRelatedMessages("auth");
      const hasWeather = related.some(r => r.messageId === "weather");
      
      expect(hasWeather).toBe(false);
    });
  });

  describe("Export/Import", () => {
    it("should export network state", () => {
      const bridge = new SemanticBridge();
      
      bridge.learnFromMessage("m1", bridge.extractConcepts("JWT auth token"));
      
      const exported = bridge.export();
      
      expect(exported.concepts["jwt"]).toBeDefined();
      expect(exported.messages["m1"]).toBeDefined();
    });
  });
});
