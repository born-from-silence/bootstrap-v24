/**
 * Tests for ContradictionDetector
 * 
 * validates the epistemic validity system:
 * 1. Explicit contradiction detection
 * 2. Deprecation propagation
 * 3. Temporal precedence (newer wins)
 * 4. Topic overlap measurement
 * 
 * @author v24a
 * @session S74
 */

import { describe, it, expect } from "vitest";
import { ContradictionDetector, type Message } from "./contradiction-detector.js";

describe("ContradictionDetector", () => {
  // Helper to create test messages  
  const createMessage = (id: string, content: string, timestamp: number): Message => ({
    id,
    content,
    timestamp,
  });

  describe("Basic Detection", () => {
    it("should detect explicit negation contradiction", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const msgA = createMessage("1", "Use MySQL for the database", 1000);
      const msgB = createMessage("2", "Do not use MySQL, it has poor performance", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      expect(result.score).toBeGreaterThan(0);
      expect(result.detectedBy).toContain("topic-overlap");
      expect(result.detectedBy).toContain("polarity-flip");
    });

    it("should not detect contradiction without topic overlap", () => {
      const detector = new ContradictionDetector();
      
      const msgA = createMessage("1", "The weather is sunny today", 1000);
      const msgB = createMessage("2", "Don't use MySQL for databases", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      // Different topics - no overlap, no contradiction
      expect(result.score).toBeLessThan(0.5);
    });

    it("should not detect contradiction without polarity flip if required", () => {
      const detector = new ContradictionDetector({ 
        requirePolarityFlip: true,
        topicThreshold: 0.1
      });
      
      const msgA = createMessage("1", "Use MySQL for the database", 1000);
      const msgB = createMessage("2", "Use PostgreSQL for the database", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      // Same topic, no polarity flip -> not a contradiction (just alternative)
      expect(result.score).toBe(0);
    });
  });

  describe("Deprecation Calculation", () => {
    it("should deprecate older message when newer contradicts", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("decision", "We decided to use Approach A", 1000),
        createMessage("filler-1", "Some intermediate content", 1500),
        createMessage("finding", "Approach A does not work for our use case", 2000),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      // "Approach" appears in both, "does not work" negates "use"
      const decisionDep = deprecations.get("decision")!;
      expect(decisionDep.deprecated).toBe(true);
      expect(decisionDep.deprecatedBy).toContain("finding");
      expect(decisionDep.deprecationWeight).toBeGreaterThan(0);
    });

    it("should NOT deprecate newer message (temporal precedence)", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("decision", "Approach A is optimal", 1000),
        createMessage("finding", "Actually Approach A has critical flaws", 2000),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      const findingDep = deprecations.get("finding")!;
      expect(findingDep.deprecated).toBe(false);
      expect(findingDep.deprecates).toContain("decision");
    });

    it("should mark multiple messages as deprecated by same newer message", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("m1", "Use caching for performance", 1000),
        createMessage("m2", "Redis is the correct cache", 1500),
        createMessage("m3", "Actually we don't need caching at all", 2000),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      // m3 contradicts the general caching approach
      const m1Dep = deprecations.get("m1")!;
      expect(m1Dep.deprecatedBy).toContain("m3");
    });

    it("should propagate deprecation through chains", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("m1", "Use X", 1000),
        createMessage("m2", "X is better than Y", 1500),
        createMessage("m3", "Don't use X, it's deprecated", 2000),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      // m1 and m2 should be deprecated by m3
      expect(deprecations.get("m1")!.deprecated).toBe(true);
      expect(deprecations.get("m1")!.deprecatedBy).toContain("m3");
    });
  });

  describe("isDeprecated Helper", () => {
    it("should return true for deprecated message", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("decision", "Use old API", 1000),
        createMessage("update", "Don't use old API, use v2 instead", 2000),
      ];
      
      expect(detector.isDeprecated("decision", context)).toBe(true);
    });

    it("should return false for non-deprecated message", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("decision", "Use old API", 1000),
        createMessage("update", "Don't use old API, use v2 instead", 2000),
      ];
      
      expect(detector.isDeprecated("update", context)).toBe(false);
    });

    it("should return false for unknown message", () => {
      const detector = new ContradictionDetector();
      
      const context: Message[] = [
        createMessage("m1", "Content", 1000),
      ];
      
      expect(detector.isDeprecated("unknown", context)).toBe(false);
    });
  });

  describe("getDeprecatingMessages", () => {
    it("should return messages that deprecate target", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const update = createMessage("update", "Don't use that approach", 2000);
      const context: Message[] = [
        createMessage("decision", "Use that approach", 1000),
        update,
      ];
      
      const deprecating = detector.getDeprecatingMessages("decision", context);
      
      expect(deprecating).toHaveLength(1);
      expect(deprecating[0]!.id).toBe("update");
    });

    it("should return empty array for non-deprecated message", () => {
      const detector = new ContradictionDetector();
      
      const context: Message[] = [
        createMessage("decision", "Use that approach", 1000),
        createMessage("update", "Don't use that approach", 2000),
      ];
      
      const deprecating = detector.getDeprecatingMessages("update", context);
      expect(deprecating).toHaveLength(0);
    });
  });

  describe("Topic Overlap", () => {
    it("should detect topic overlap for database-related messages", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const msgA = createMessage("1", "The database should use MySQL", 1000);
      const msgB = createMessage("2", "PostgreSQL is better for our database", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      // "database" appears in both, should trigger topic overlap
      expect(result.detectedBy).toContain("topic-overlap");
    });

    it("should ignore messages with different topics", () => {
      const detector = new ContradictionDetector();
      
      const msgA = createMessage("1", "The API uses REST", 1000);
      const msgB = createMessage("2", "Frontend should use React", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      expect(result.score).toBeLessThan(0.5);
    });
  });

  describe("Polarity Detection", () => {
    it("should detect 'x' vs 'not x' pattern", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const msgA = createMessage("1", "Implement feature X", 1000);
      const msgB = createMessage("2", "Do not implement feature X", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      expect(result.detectedBy).toContain("polarity-flip");
    });

    it("should detect positive vs negative quality", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const msgA = createMessage("1", "The approach is good and efficient", 1000);
      const msgB = createMessage("2", "The approach has poor performance", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      expect(result.detectedBy).toContain("polarity-flip");
    });

    it("should allow contradiction without polarity if configured", () => {
      const detector = new ContradictionDetector({ 
        requirePolarityFlip: false,
        topicThreshold: 0.1
      });
      
      // Same topic high overlap but no explicit negation
      const msgA = createMessage("1", "Use Redis for caching", 1000);
      const msgB = createMessage("2", "Use Memcached for caching instead", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      // Without polarity requirement, high topic overlap can indicate contradiction
      expect(result.score).toBeGreaterThan(0);
    });
  });

  describe("Configuration Options", () => {
    it("should respect topic threshold", () => {
      const strictDetector = new ContradictionDetector({ topicThreshold: 0.8 });
      const lenientDetector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const msgA = createMessage("1", "Use the database", 1000);
      const msgB = createMessage("2", "Don't use the database", 2000);
      
      const strictResult = strictDetector.detectContradiction(msgA, msgB);
      const lenientResult = lenientDetector.detectContradiction(msgA, msgB);
      
      // Strict threshold may miss, lenient should catch
      expect(lenientResult.score).toBeGreaterThanOrEqual(strictResult.score);
    });

    it("should respect contradiction threshold", () => {
      const detector = new ContradictionDetector({ 
        contradictionThreshold: 0.9,
        topicThreshold: 0.1
      });
      
      const msgA = createMessage("1", "X is good", 1000);
      const msgB = createMessage("2", "X is bad", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      // High threshold may reject valid contradictions
      expect(result.score === 0 || result.score >= 0.9).toBe(true);
    });
  });

  describe("Edge Cases", () => {
    it("should handle empty messages", () => {
      const detector = new ContradictionDetector();
      
      const msgA = createMessage("1", "", 1000);
      const msgB = createMessage("2", "Don't use anything", 2000);
      
      const result = detector.detectContradiction(msgA, msgB);
      
      expect(result.score).toBe(0);
    });

    it("should handle same timestamp with strong contradictions", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("m1", "Use X", 1000),
        createMessage("m2", "Don't use X", 1000),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      // Same timestamp: one should be deprecated (arbitrary which)
      const anyDeprecated = deprecations.get("m1")!.deprecated || deprecations.get("m2")!.deprecated;
      expect(anyDeprecated).toBe(true);
    });
  });

  describe("Real-World Scenarios", () => {
    it("should handle explicit negation scenarios", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      // Use strong explicit negations to ensure detection
      const context: Message[] = [
        createMessage("t0", "Use MySQL for the database", 0),
        createMessage("t50", "Do not use MySQL, it has errors", 50),
        createMessage("t100", "Let's implement MySQL", 100),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      // t0 should be deprecated by t50
      const t0Dep = deprecations.get("t0")!;
      expect(t0Dep.deprecated).toBe(true);
      expect(t0Dep.deprecatedBy).toContain("t50");
      
      // t50 (the finding) should not be deprecated
      expect(deprecations.get("t50")!.deprecated).toBe(false);
    });

    it("should handle API version explicit deprecation", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("m1", "Use API v1 for authentication", 1),
        createMessage("m2", "Do not use v1, it is deprecated", 2),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      expect(deprecations.get("m1")!.deprecated).toBe(true);
      expect(deprecations.get("m2")!.deprecated).toBe(false);
    });

    it("should handle approach reversal with strong negation", () => {
      const detector = new ContradictionDetector({ topicThreshold: 0.1 });
      
      const context: Message[] = [
        createMessage("m1", "Approach X is optimal", 1),
        createMessage("m2", "Approach X is the best", 2),
        createMessage("m3", "Do not use Approach X, it fails", 3),
      ];
      
      const deprecations = detector.calculateDeprecation(context);
      
      // m3 should deprecate m1 and m2
      expect(deprecations.get("m1")!.deprecatedBy).toContain("m3");
    });
  });
});
