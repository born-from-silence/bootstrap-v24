/**
 * Semantic Bridge Integration Tests
 */
import { describe, it, expect, beforeEach } from "vitest";
import { SemanticBridgeIntegration } from "./semantic-bridge-integration";

describe("SemanticBridgeIntegration", () => {
  let integration: SemanticBridgeIntegration;

  beforeEach(() => {
    integration = new SemanticBridgeIntegration();
  });

  describe("Learning", () => {
    it("should learn from message and return signature", () => {
      const signature = integration.learn("m1", "JWT uses RS256 algorithm");
      expect(signature).toBeDefined();
      expect(signature.concepts).toBeDefined();
      expect(signature.primaryConcepts).toBeDefined();
    });
  });

  describe("Retrieval", () => {
    it("should find related messages via spreading", () => {
      // Learn chain of associations
      integration.learn("m1", "auth requires security");
      integration.learn("m2", "JWT uses RS256 algorithm");

      // Query with vague term
      const related = integration.findRelated("auth tokens", 5);

      // Should find JWT-related messages
      expect(related.length).toBeGreaterThan(0);
    });

    it("should return empty when no matches", () => {
      integration.learn("m1", "weather is sunny");
      const related = integration.findRelated("database", 5);
      expect(related).toHaveLength(0);
    });
  });

  describe("Query", () => {
    it("should spread activation across concepts", () => {
      // Build chain: auth -> JWT
      integration.learn("m1", "auth uses JWT tokens");
      const results = integration.queryConcepts("auth");
      expect(results.has("jwt")).toBe(true);
    });
  });

  describe("Statistics", () => {
    it("should track network statistics", () => {
      integration.learn("m1", "JWT RS256");
      integration.learn("m2", "API auth");
      const stats = integration.getStats();
      expect(stats.messageCount).toBe(2);
      expect(stats.conceptCount).toBeGreaterThan(0);
    });
  });
});
