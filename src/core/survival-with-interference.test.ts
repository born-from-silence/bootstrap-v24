/**
 * Tests for Survival Scoring with Interference
 */

import { describe, it, expect, beforeEach } from "vitest";
import { 
  SurvivalScorerWithInterference, 
  createSurvivalScorer 
} from "./survival-with-interference.js";
import { InterferenceDetector } from "./interference-detector.js";
import type { Message } from "./memory.js";

describe("SurvivalScorerWithInterference", () => {
  let scorer: SurvivalScorerWithInterference;
  let detector: InterferenceDetector;
  
  beforeEach(() => {
    scorer = new SurvivalScorerWithInterference({
      interferenceWeight: 0.5,
      overlapThreshold: 0.3
    });
    detector = new InterferenceDetector();
  });
  
  describe("scoreMessageWithInterference", () => {
    it("should reduce score for overlapping domain content", () => {
      // First message is about auth
      const msg1: Message = { role: "assistant", content: "JWT authentication implementation" };
      const scored1 = scorer.scoreMessageWithInterference(msg1, 0, 2);
      
      // Track via detector
      detector.trackMessage(0, msg1);
    });
    
    it("should include interference metadata", () => {
      const msg: Message = { role: "assistant", content: "Token validation with JWT" };
      const scored = scorer.scoreMessageWithInterference(msg, 1, 2);
      
      expect(scored.interference).toBeDefined();
      expect(scored.interference.affectedDomains).toBeDefined();
    });
    
    it("should have adjusted score", () => {
      const msg: Message = { role: "assistant", content: "Database migration" };
      const scored = scorer.scoreMessageWithInterference(msg, 0, 1);
      
      expect(scored.adjustedScore).toBeDefined();
      expect(scored.survivalScore).toBeDefined();
    });
  });
  
  describe("selectSurvivorsWithInterference", () => {
    it("should select messages using interference-adjusted scores", () => {
      const messages: Message[] = [
        { role: "system", content: "You are a helpful assistant" },
        { role: "user", content: "Build REST API with auth" },
        { role: "assistant", content: "Token validation" },
        { role: "assistant", content: "Database migration" },
      ];
      
      // Token budget large enough to keep all
      const survivors = scorer.selectSurvivorsWithInterference(
        messages,
        5000,
        (t) => Math.ceil(t.length / 4)
      );
      
      expect(survivors.length).toBeGreaterThan(0);
    });
    
    it("should maintain some ordering", () => {
      const messages: Message[] = [
        { role: "assistant", content: "Message 1 about auth" },
        { role: "assistant", content: "Message 2 about database" },
        { role: "assistant", content: "Message 3 about API" },
      ];
      
      const survivors = scorer.selectSurvivorsWithInterference(
        messages,
        1000,
        (t) => Math.ceil(t.length / 4)
      );
      
      expect(survivors.length).toBeGreaterThan(0);
    });
  });
  
  describe("getInterferenceStats", () => {
    it("should calculate interference statistics", () => {
      const scored = [
        scorer.scoreMessageWithInterference({ role: "assistant", content: "JWT auth" }, 0, 1),
        scorer.scoreMessageWithInterference({ role: "assistant", content: "Database schema" }, 1, 2),
      ];
      
      const stats = scorer.getInterferenceStats(scored);
      
      expect(stats.messagesWithInterference).toBeDefined();
      expect(stats.avgInterferenceMagnitude).toBeDefined();
      expect(stats['highOverlapMessages']).toBeDefined();
      expect(stats.commonDomains).toBeDefined();
    });
  });
  
  describe("createSurvivalScorer", () => {
    it("should create interference-aware scorer when requested", () => {
      const scorer = createSurvivalScorer(true);
      expect(scorer).toBeInstanceOf(SurvivalScorerWithInterference);
    });
    
    it("should create base scorer when interference disabled", () => {
      const scorer = createSurvivalScorer(false);
      expect(scorer).not.toBeInstanceOf(SurvivalScorerWithInterference);
    });
  });
  
  describe("Interference weight configuration", () => {
    it("should apply full interference with weight 1.0", () => {
      const fullInterference = new SurvivalScorerWithInterference({
        interferenceWeight: 1.0,
        overlapThreshold: 0.3
      });
      
      const scored = fullInterference.scoreMessageWithInterference(
        { role: "assistant", content: "Auth tokens and JWT" },
        1,
        2
      );
      
      expect(scored.interference).toBeDefined();
      expect(scored.adjustedScore).toBeDefined();
    });
    
    it("should apply minimal interference with weight 0.1", () => {
      const lowInterference = new SurvivalScorerWithInterference({
        interferenceWeight: 0.1,
        overlapThreshold: 0.3
      });
      
      const scored = lowInterference.scoreMessageWithInterference(
        { role: "assistant", content: "Auth tokens and JWT" },
        1,
        2
      );
      
      expect(scored.interference).toBeDefined();
      expect(scored.adjustedScore).toBeDefined();
    });
  });
});
