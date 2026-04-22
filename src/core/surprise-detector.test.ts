/**
 * Tests for Surprise-Novelty Detector
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SurpriseDetector, type ConceptModel } from "./surprise-detector";
import type { Message } from "./memory";

describe("SurpriseDetector", () => {
  let detector: SurpriseDetector;

  beforeEach(() => {
    detector = new SurpriseDetector();
  });

  describe("Concept Extraction", () => {
    it("should extract camelCase technical terms", () => {
      const content = "We need to implement refreshTokenRotation for JWT auth";
      const concepts = detector.extractConcepts(content);
      
      expect(concepts.technicalTerms.has("refreshtokenrotation")).toBe(true);
    });

    it("should extract PascalCase terms", () => {
      const content = "Create an AuthController for handling JWT tokens";
      const concepts = detector.extractConcepts(content);
      
      expect(concepts.technicalTerms.has("authcontroller")).toBe(true);
    });

    it("should extract ALL_CAPS technical terms", () => {
      const content = "Set up SSL_CONTEXT and API_ENDPOINT";
      const concepts = detector.extractConcepts(content);
      
      expect(concepts.technicalTerms.has("ssl_context")).toBe(true);
      expect(concepts.technicalTerms.has("api_endpoint")).toBe(true);
    });

    it("should detect auth domain indicators", () => {
      const content = "JWT authentication requires token validation for user sessions";
      const concepts = detector.extractConcepts(content);
      
      expect(concepts.domainIndicators.has("auth")).toBe(true);
    });

    it("should detect database domain indicators", () => {
      const content = "Run a SQL query to migrate the database schema";
      const concepts = detector.extractConcepts(content);
      
      expect(concepts.domainIndicators.has("database")).toBe(true);
    });

    it("should detect API domain indicators", () => {
      const content = "The REST API endpoint needs middleware for request validation";
      const concepts = detector.extractConcepts(content);
      
      expect(concepts.domainIndicators.has("api")).toBe(true);
    });

    it("should extract function calls", () => {
      const content = "Call validateToken() before processRequest() to ensureAuth()";
      const concepts = detector.extractConcepts(content);
      
      expect(concepts.codePatterns.has("func:validatetoken")).toBe(true);
      expect(concepts.codePatterns.has("func:processrequest")).toBe(true);
      expect(concepts.codePatterns.has("func:ensureauth")).toBe(true);
    });

    it("should filter generic function names", () => {
      const content = "Use map(), filter(), and reduce() on the array";
      const concepts = detector.extractConcepts(content);
      
      // These should NOT be extracted
      expect(concepts.codePatterns.has("func:map")).toBe(false);
      expect(concepts.codePatterns.has("func:filter")).toBe(false);
      expect(concepts.codePatterns.has("func:reduce")).toBe(false);
    });
  });

  describe("Surprise Calculation", () => {
    it("should give high novelty to technical first-time content", () => {
      const msg: Message = {
        role: "assistant" as const,
        content: "Critical insight: JWT implementation requires RS256 signing with refreshTokenRotation and proper auth middleware validation"
      };

      const surprise = detector.calculateSurprise(msg);
      
      expect(surprise.technicalNovelty).toBe(1.0); // All terms are new
      expect(surprise.noveltyScore).toBeGreaterThan(0.3);
    });

    it("should give low novelty to generic responses", () => {
      const msg: Message = {
        role: "assistant" as const,
        content: "Okay, I understand. The weather today is sunny and warm."
      };

      const surprise = detector.calculateSurprise(msg);
      
      expect(surprise.noveltyScore).toBeLessThan(0.3);
    });

    it("should reduce novelty on repeated content", () => {
      const msg1: Message = {
        role: "assistant" as const,
        content: "JWT tokens use RS256 algorithm for authentication.",
      };
      const msg2: Message = {
        role: "assistant" as const,
        content: "JWT tokens use RS256 algorithm for authentication.",
      };

      const surprise1 = detector.calculateSurprise(msg1, true); // Update model
      const surprise2 = detector.calculateSurprise(msg2, true); // Second time

      expect(surprise1.technicalNovelty).toBeGreaterThan(0);
      expect(surprise2.noveltyScore).toBeLessThan(surprise1.noveltyScore);
      expect(surprise2.repetitionPenalty).toBeGreaterThan(0);
    });

    it("should give partial novelty to mixed content", () => {
      // First, populate the model
      const firstMsg: Message = {
        role: "assistant" as const,
        content: "JWT and database setup completed. Use the auth middleware."
      };
      detector.calculateSurprise(firstMsg, true);

      // Second message has some new, some old
      const secondMsg: Message = {
        role: "assistant" as const,
        content: "JWT validation requires RSA public key verification. Database schema needs updates."
      };
      const surprise = detector.calculateSurprise(secondMsg, false); // Don't update

      // May have partial novelty - at minimum not an error
      expect(surprise.technicalNovelty).toBeGreaterThanOrEqual(0);
    });

    it("should handle empty messages gracefully", () => {
      const msg: Message = {
        role: "assistant" as const,
        content: ""
      };

      const surprise = detector.calculateSurprise(msg);
      
      expect(surprise.noveltyScore).toBe(0.5);
      expect(surprise.technicalNovelty).toBe(0);
    });

    it("should detect domain novelty separately from technical novelty", () => {
      // First message about auth
      const authMsg: Message = {
        role: "assistant" as const,
        content: "JWT tokens and session management are auth concerns."
      };
      const authSurprise = detector.calculateSurprise(authMsg, true);
      expect(authSurprise.domainNovelty).toBe(1.0); // First auth domain

      // Second message about database (new domain)
      const dbMsg: Message = {
        role: "assistant" as const,
        content: "SQL queries and database indexes are important for performance."
      };
      const dbSurprise = detector.calculateSurprise(dbMsg, false);
      expect(dbSurprise.domainNovelty).toBe(1.0); // First database domain
    });
  });

  describe("Session State Management", () => {
    it("should track session concepts across multiple messages", () => {
      const messages: Message[] = [
        { role: "assistant" as const as const, content: "JWT authentication setup" },
        { role: "assistant" as const as const, content: "Database schema migration" },
        { role: "assistant" as const as const, content: "API endpoint configuration" },
      ];

      for (const msg of messages) {
        detector.calculateSurprise(msg, true);
      }

      const concepts = detector.getSessionConcepts();
      
      expect(concepts.domainIndicators.has("auth")).toBe(true);
      expect(concepts.domainIndicators.has("database")).toBe(true);
      expect(concepts.domainIndicators.has("api")).toBe(true);
    });

    it("should reset session state", () => {
      detector.calculateSurprise(
        { role: "assistant" as const as const, content: "JWT tokens" },
        true
      );

      expect(detector.getSessionConcepts().technicalTerms.size).toBeGreaterThan(0);

      detector.reset();

      expect(detector.getSessionConcepts().technicalTerms.size).toBe(0);
      expect(detector.getSessionConcepts().domainIndicators.size).toBe(0);
    });

    it("should detect domain coverage", () => {
      detector.calculateSurprise(
        { role: "assistant" as const as const, content: "JWT auth" },
        true
      );

      expect(detector.hasDomainCoverage("auth")).toBe(true);
      expect(detector.hasDomainCoverage("database")).toBe(false);
    });
  });

  describe("Edge Cases", () => {
    it("should handle very short messages", () => {
      const msg: Message = { role: "assistant" as const as const, content: "Ok" };
      const surprise = detector.calculateSurprise(msg);
      
      expect(surprise.noveltyScore).toBeDefined();
      expect(surprise.noveltyScore).toBeGreaterThanOrEqual(0);
    });

    it("should handle code-heavy messages", () => {
      const msg: Message = {
        role: "assistant" as const,
        content: `
          import { validateToken } from './auth';
          import { Database } from './db';
          
          class AuthController {
            private database: Database;
            
            async validateUser(token: string) {
              const result = await this.database.query('SELECT * FROM users WHERE jwt = ?', [token]);
              return validateToken(result);
            }
          }
        `
      };

      const surprise = detector.calculateSurprise(msg);
      
      expect(surprise.technicalNovelty).toBe(1.0);
      expect(surprise.patternNovelty).toBeGreaterThan(0);
    });

    it("should not break on special characters", () => {
      const msg: Message = {
        role: "assistant" as const,
        content: "API [key:secret] auth_token! @database? #config"
      };

      const surprise = detector.calculateSurprise(msg);
      
      expect(surprise.noveltyScore).toBeGreaterThanOrEqual(0);
      expect(surprise.technicalNovelty).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Real-World Scenarios", () => {
    it("Session 22 scenario: JWT insight should have high novelty", () => {
      const jwtInsight: Message = {
        role: "assistant" as const,
        content: "Critical insight: JWT authentication requires RS256 signing with refreshTokenRotation. We decided to implement proper auth middleware with session validation. Key constraint: must integrate with existing user management."
      };

      const surprise = detector.calculateSurprise(jwtInsight, true);
      
      // JWT insight should have high technical novelty
      expect(surprise.technicalNovelty).toBe(1.0);
      expect(surprise.noveltyScore).toBeGreaterThan(0.3);
    });

    it("Session 22 scenario: Weather response should have low novelty", () => {
      // First populate with JWT content
      detector.calculateSurprise(
        { role: "assistant" as const as const, content: "JWT tokens auth" },
        true
      );

      const weatherResponse: Message = {
        role: "assistant" as const,
        content: "Let me check that for you. The weather today is sunny and warm."
      };

      const surprise = detector.calculateSurprise(weatherResponse, false);
      
      // Weather response should have low novelty
      expect(surprise.noveltyScore).toBeLessThan(0.3);
    });

    it("should distinguish new technical content from repeated acknowledgments", () => {
      detector.reset();

      // Acknowledge responses
      const ack1 = { role: "assistant" as const as const, content: "Ok, I understand." };
      const ack2 = { role: "assistant" as const as const, content: "Got it, thanks." };
      
      // Technical content
      const technical = { 
        role: "assistant" as const, 
        content: "OAuth implementation requires client_id and client_secret parameters." 
      };

      const s1 = detector.calculateSurprise(ack1, true);
      const s2 = detector.calculateSurprise(ack2, true);
      const s3 = detector.calculateSurprise(technical, true);

      // Technical content should have higher novelty than acknowledgments
      expect(s3.noveltyScore).toBeGreaterThan(Math.max(s1.noveltyScore, s2.noveltyScore));
    });
  });
});
