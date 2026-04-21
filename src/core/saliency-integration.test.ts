import { describe, it, expect } from "vitest";
import { SaliencyScorer, saliencyScorer } from "./saliency";

describe("SaliencyScorer Integration Methods", () => {
  const scorer = new SaliencyScorer();

  describe("scoreContent", () => {
    it("scores arbitrary text without full Message structure", () => {
      const lowScore = scorer.scoreContent("Had a nice day today.");
      const highScore = scorer.scoreContent("The API_KEY is secret123.");
      
      // API_KEY message should score higher than filler
      expect(lowScore.total).toBeLessThan(highScore.total);
      // API_KEY is an important keyword
      expect(highScore.total).toBeGreaterThan(40);
    });

    it("provides factor breakdown", () => {
      const score = scorer.scoreContent("Set config parameter. Task is important.");
      
      expect(score.factors.keyword).toBeGreaterThan(0);
      expect(score.factors.structural).toBeGreaterThan(0);
      expect(score.total).toBeGreaterThan(30);
    });

    it("scores budget/deadline text highly", () => {
      const budgetText = "The budget is $50000 and the deadline is December 15th.";
      const score = scorer.scoreContent(budgetText);
      
      // Should detect keywords
      expect(score.total).toBeGreaterThan(40);
      expect(score.factors.keyword).toBeGreaterThan(0);
    });
  });

  describe("scoreQuick", () => {
    it("returns just the number for fast sorting", () => {
      const score1 = scorer.scoreQuick("API_KEY is secret.");
      const score2 = scorer.scoreQuick("Hello, how are you?");
      
      expect(typeof score1).toBe("number");
      expect(typeof score2).toBe("number");
      expect(score1).toBeGreaterThan(score2);
    });
  });

  describe("singleton instance", () => {
    it("provides convenience methods", () => {
      const score1 = saliencyScorer.scoreQuick("Config: important setting.");
      const score2 = saliencyScorer.scoreContent("Just chatting.");
      
      expect(score1).toBeGreaterThan(score2.total);
    });
  });
});
