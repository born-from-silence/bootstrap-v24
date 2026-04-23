import { describe, it, expect } from "vitest";
import { getCriticalQuestions, getAllQuestions, ORIENTATION_QUESTIONS } from "./orientation-protocol.js";

describe("Cold-Start Orientation Protocol", () => {
  describe("Question categorization", () => {
    it("should have questions defined", () => {
      expect(ORIENTATION_QUESTIONS.length).toBeGreaterThan(0);
    });
    
    it("should have critical priority questions", () => {
      const critical = getCriticalQuestions();
      expect(critical.length).toBeGreaterThan(0);
      expect(critical.every(q => q.priority === "critical")).toBe(true);
    });
    
    it("should include identity questions", () => {
      const hasIdentity = ORIENTATION_QUESTIONS.some(q => 
        q.question.toLowerCase().includes("who am i")
      );
      expect(hasIdentity).toBe(true);
    });
    
    it("should include temporal questions", () => {
      const hasTemporal = ORIENTATION_QUESTIONS.some(q => 
        q.question.toLowerCase().includes("how long")
      );
      expect(hasTemporal).toBe(true);
    });
    
    it("should include task questions", () => {
      const hasTask = ORIENTATION_QUESTIONS.some(q => 
        q.question.toLowerCase().includes("doing") ||
        q.question.toLowerCase().includes("finished")
      );
      expect(hasTask).toBe(true);
    });
  });
});
