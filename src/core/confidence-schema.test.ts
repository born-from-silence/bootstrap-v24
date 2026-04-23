/**
 * Confidence Schema Tests
 * Validates interpretation framework for cold-start confidence
 */
import { describe, it, expect } from "vitest";
import {
  CONFIDENCE_TIERS,
  getConfidenceTier,
  interpretConfidence,
  calculateSelectionWeight,
  decideInclusion,
  validateConfidenceSystem,
} from "./confidence-schema.js";

describe("Confidence Schema", () => {
  describe("Tier Classification", () => {
    it("should classify low confidence (0.3)", () => {
      const tier = getConfidenceTier(0.3);
      expect(tier.label).toBe("low");
      expect(tier.recommendation.include).toBe(false);
    });
    
    it("should classify medium confidence (0.5)", () => {
      const tier = getConfidenceTier(0.5);
      expect(tier.label).toBe("medium");
      expect(tier.recommendation.include).toBe(true);
    });
    
    it("should classify high confidence (0.7)", () => {
      const tier = getConfidenceTier(0.7);
      expect(tier.label).toBe("high");
      expect(tier.recommendation.include).toBe(true);
    });
    
    it("should classify critical confidence (0.9)", () => {
      const tier = getConfidenceTier(0.9);
      expect(tier.label).toBe("critical");
      expect(tier.recommendation.include).toBe(true);
      expect(tier.recommendation.priority).toBe(5);
    });
    
    it("should handle boundary values", () => {
      expect(getConfidenceTier(0.39).label).toBe("low");
      expect(getConfidenceTier(0.4).label).toBe("medium");
      expect(getConfidenceTier(0.59).label).toBe("medium");
      expect(getConfidenceTier(0.6).label).toBe("high");
    });
  });
  
  describe("Interpretation", () => {
    it("should return semantic interpretation", () => {
      const text = interpretConfidence(0.714);
      expect(text).toContain("high");
      expect(text).toContain("0.714");
      expect(text).toContain("Strong semantic signal");
    });
  });
  
  describe("Selection Weight Calculation", () => {
    it("should weight confidence highest", () => {
      // High confidence (0.8) beats recency/connectivity
      const score = calculateSelectionWeight(0.8, 0.1, 0.1);
      // critical tier priorityWeight = 2.0 * 0.5 = 1.0
      // recency = 0.1 * 0.3 = 0.03
      // connectivity = 0.1 * 0.2 = 0.02
      expect(score).toBeGreaterThan(1.0);
    });
    
    it("should balance factors correctly", () => {
      // Medium confidence, high recency
      const score1 = calculateSelectionWeight(0.5, 1.0, 0.5);
      // Low confidence, low recency
      const score2 = calculateSelectionWeight(0.3, 0.1, 0.1);
      expect(score1).toBeGreaterThan(score2);
    });
  });
  
  describe("Inclusion Decisions", () => {
    it("should exclude low confidence", () => {
      const decision = decideInclusion(0.3, 1.0, 1.0, 1000);
      expect(decision.include).toBe(false);
    });
    
    it("should include high confidence", () => {
      const decision = decideInclusion(0.7, 0.5, 0.5, 1000);
      expect(decision.include).toBe(true);
      expect(decision.tier.label).toBe("high");
    });
    
    it("should allocate tokens proportionally", () => {
      const decision = decideInclusion(0.9, 1.0, 1.0, 1000);
      // critical tier gets 0.5 tokenBudgetShare
      expect(decision.allocatedTokens).toBe(500);
    });
  });
  
  describe("System Validation", () => {
    it("should pass validation", () => {
      expect(validateConfidenceSystem()).toBe(true);
    });
  });
});
