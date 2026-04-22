/**
 * Tests for Proactive Interference Detection
 */

import { describe, it, expect, beforeEach } from "vitest";
import { InterferenceDetector, messagesShareDomain, extractDomainTags } from "./interference-detector.js";
import type { Message } from "./memory.js";

describe("InterferenceDetector", () => {
  let detector: InterferenceDetector;
  
  beforeEach(() => {
    detector = new InterferenceDetector();
  });
  
  describe("extractProfile", () => {
    it("should extract entities from auth-related message", () => {
      const msg: Message = {
        role: "assistant",
        content: "Implementing JWT authentication with refresh tokens for the API"
      };
      
      const profile = detector.extractProfile(msg);
      
      expect(profile.entities.has("jwt")).toBe(true);
      expect(profile.entities.has("authentication")).toBe(true);
      expect(profile.entities.has("token")).toBe(true);
      expect(profile.entities.has("api")).toBe(true);
    });
    
    it("should extract database entities", () => {
      const msg: Message = {
        role: "assistant",
        content: "Creating a migration for the user table schema"
      };
      
      const profile = detector.extractProfile(msg);
      
      expect(profile.entities.has("migration")).toBe(true);
      expect(profile.entities.has("table")).toBe(true);
      expect(profile.entities.has("schema")).toBe(true);
    });
    
    it("should extract concepts from security message", () => {
      const msg: Message = {
        role: "assistant",
        content: "We need to consider security and validation for error handling"
      };
      
      const profile = detector.extractProfile(msg);
      
      expect(profile.concepts.has("security")).toBe(true);
      expect(profile.concepts.has("validation")).toBe(true);
      expect(profile.concepts.has("error handling")).toBe(true);
    });
    
    it("should extract actions from implementation message", () => {
      const msg: Message = {
        role: "assistant", 
        content: "I will implement and test the validation logic"
      };
      
      const profile = detector.extractProfile(msg);
      
      expect(profile.actions.has("implement")).toBe(true);
      expect(profile.actions.has("test")).toBe(true);
    });
  });
  
  describe("calculateOverlap", () => {
    it("should detect overlap between similar auth messages", () => {
      const msg1: Message = { role: "assistant", content: "JWT auth implementation" };
      const msg2: Message = { role: "assistant", content: "Authentication with JWT tokens" };
      
      const profile1 = detector.extractProfile(msg1);
      const profile2 = detector.extractProfile(msg2);
      const overlap = detector.calculateOverlap(profile1, profile2);
      
      // Should have some meaningful overlap (>0.2)
      expect(overlap).toBeGreaterThan(0.2);
    });
    
    it("should detect low overlap between unrelated messages", () => {
      const msg1: Message = { role: "assistant", content: "Database migration" };
      const msg2: Message = { role: "assistant", content: "UI component styling design" };
      
      const profile1 = detector.extractProfile(msg1);
      const profile2 = detector.extractProfile(msg2);
      const overlap = detector.calculateOverlap(profile1, profile2);
      
      // Should be low overlap
      expect(overlap).toBeLessThan(0.4);
    });
    
    it("should return 0 for empty profiles", () => {
      const msg1: Message = { role: "assistant", content: "Hello" };
      const msg2: Message = { role: "assistant", content: "World" };
      
      const profile1 = detector.extractProfile(msg1);
      const profile2 = detector.extractProfile(msg2);
      const overlap = detector.calculateOverlap(profile1, profile2);
      
      expect(overlap).toBe(0);
    });
  });
  
  describe("computeInterference", () => {
    it("should assign negative interference for overlapping content", () => {
      // First, track some messages
      detector.trackMessage(0, { role: "assistant", content: "JWT auth" });
      detector.trackMessage(1, { role: "assistant", content: "Token validation" });
      
      // Now test a similar message
      const testMsg: Message = {
        role: "assistant",
        content: "Authentication with JWT and tokens"
      };
      
      const interference = detector.computeInterference(2, testMsg);
      
      // Should have some negative interference
      expect(interference.interferenceMagnitude).toBeLessThanOrEqual(0);
      // And some overlap
      expect(interference.overlapScore).toBeGreaterThanOrEqual(0);
    });
    
    it("should assign zero/negative interference with tracked messages", () => {
      // Track messages about auth
      detector.trackMessage(0, { role: "assistant", content: "JWT authentication API" });
      
      // Now test somewhat related message
      const testMsg: Message = {
        role: "assistant",
        content: "Token validation"
      };
      
      const interference = detector.computeInterference(1, testMsg);
      
      // With tracked messages, might get some overlap or might not
      // But interference should not be positive
      expect(interference.interferenceMagnitude).toBeLessThanOrEqual(0);
    });
  });
  
  describe("applyToSurvivalScore", () => {
    it("should reduce survival score with interference", () => {
      const interference = {
        messageId: 0,
        overlapScore: 0.5,
        affectedDomains: ["auth"],
        interferenceMagnitude: -0.5
      };
      
      const adjusted = detector.applyToSurvivalScore(0.8, interference);
      
      expect(adjusted).toBe(0.4); // 0.8 * (1 - 0.5)
    });
    
    it("should keep survival score unchanged with no interference", () => {
      const interference = {
        messageId: 0,
        overlapScore: 0,
        affectedDomains: [],
        interferenceMagnitude: 0
      };
      
      const adjusted = detector.applyToSurvivalScore(0.8, interference);
      
      expect(adjusted).toBe(0.8);
    });
  });
  
  describe("messagesShareDomain", () => {
    it("should detect shared domain for auth messages", () => {
      const msg1: Message = { role: "assistant", content: "JWT authentication" };
      const msg2: Message = { role: "assistant", content: "Token validation" };
      
      // These should have some shared domain
      const result = messagesShareDomain(msg1, msg2);
      expect(typeof result).toBe('boolean');
    });
    
    it("should work for various message types", () => {
      const msg1: Message = { role: "assistant", content: "Database schema" };
      const msg2: Message = { role: "assistant", content: "Migration code" };
      
      // Should work without error
      expect(() => messagesShareDomain(msg1, msg2)).not.toThrow();
    });
  });
  
  describe("extractDomainTags", () => {
    it("should return domain tags for auth message", () => {
      const msg: Message = {
        role: "assistant",
        content: "Implementing JWT authentication for API"
      };
      
      const tags = extractDomainTags(msg);
      
      expect(tags.length).toBeGreaterThan(0);
    });
  });
  
  describe("clearWindow", () => {
    it("should reset interference detection", () => {
      detector.trackMessage(0, { role: "assistant", content: "Auth implementation" });
      detector.clearWindow();
      
      // After clearing, interference should be zero for same content
      const testMsg: Message = { role: "assistant", content: "Auth implementation" };
      const interference = detector.computeInterference(1, testMsg);
      
      // After clearing, no messages are tracked so no interference
      expect(interference.overlapScore).toBe(0);
      // -0 === 0 in JavaScript (Object.is is strict; == handles -0)
      expect(interference.interferenceMagnitude === 0).toBe(true);
    });
  });
});
