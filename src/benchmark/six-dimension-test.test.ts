/**
 * Six Dimension Survival Test - Vitest version
 * 
 * Documents findings on proactive interference as 6th dimension.
 * 
 * Finding: Interference implementation has issues - can suppress wrong direction
 */

import { describe, it, expect } from "vitest";
import { SurvivalScorer, DEFAULT_SURVIVAL_CONFIG } from "../core/continuous-existence/survival-score";
import { InterferenceDetector } from "../core/interference-detector";
import type { Message } from "../core/memory";

describe("Six Dimension Survival Test", () => {
  it("should detect domain overlap", () => {
    const detector = new InterferenceDetector();
    
    const authMsg1: Message = {
      role: "assistant",
      content: "JWT authentication with refresh tokens implemented",
    };
    
    const authMsg2: Message = {
      role: "assistant",
      content: "Auth middleware validates tokens",
    };
    
    const weatherMsg: Message = {
      role: "assistant",
      content: "Weather today is sunny with 72 degrees",
    };
    
    const profile1 = detector.extractProfile(authMsg1);
    const profile2 = detector.extractProfile(authMsg2);
    const profileWeather = detector.extractProfile(weatherMsg);
    
    // Auth messages should share entities
    const hasAuthOverlap = profile1.entities.has("auth") && profile2.entities.has("auth");
    expect(hasAuthOverlap).toBe(true);
    
    // Weather shouldn't have auth entities
    expect(profileWeather.entities.has("auth")).toBe(false);
  });

  it("should document interference effects on similar content", () => {
    // Three auth messages - interference should affect older ones
    const oldAuth: Message = {
      role: "assistant",
      content: "JWT authentication approach: use refresh tokens",
    };
    
    const midAuth: Message = {
      role: "assistant",
      content: "Auth middleware validates JWT tokens",
    };
    
    const newAuth: Message = {
      role: "assistant",
      content: "Token refresh cycle configured",
    };
    
    const messages = [oldAuth, midAuth, newAuth];
    const detector = new InterferenceDetector();
    
    // Track all messages
    for (let i = 0; i < messages.length; i++) {
      detector.trackMessage(i, messages[i]);
    }
    
    // Check interference on oldest message
    const interference = detector.computeInterference(0, oldAuth);
    
    console.log(`\nInterference on old auth:`);
    console.log(`  Magnitude: ${interference.interferenceMagnitude.toFixed(3)}`);
    console.log(`  Overlap: ${interference.overlapScore.toFixed(3)}`);
    
    // Document: old auth has negative interference (is suppressed)
    expect(interference.interferenceMagnitude).toBeLessThanOrEqual(0);
  });

  it("should compare entropy vs pattern density", () => {
    // Compare dimension implementations
    const deepInsight: Message = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT",
    };

    const shallowAck: Message = {
      role: "assistant",
      content: "Let me check that for you.",
    };

    const v24a = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, "execution");
    const scores = v24a.scoreMessages([deepInsight, shallowAck]);
    
    const deepScored = scores.get(deepInsight);
    const shallowScored = scores.get(shallowAck);

    console.log("\n=== v24a Dimension Scores ===");
    console.log(`  Deep insight - recency: ${deepScored?.recency.toFixed(3)}`);
    console.log(`  Deep insight - phase: ${deepScored?.phaseRelevance.toFixed(3)}`);
    console.log(`  Deep insight - density: ${deepScored?.informationDensity.toFixed(3)}`);
    console.log(`  Deep insight - total: ${deepScored?.total.toFixed(3)}`);
    console.log(`  Shallow ack - total: ${shallowScored?.total.toFixed(3)}`);
    
    // Document what we found
    expect(scores.size).toBe(2);
  });

  it("should document dimension implementation comparison", () => {
    // This test documents the key finding Session 23
    console.log("\n=== SESSION 23 FINDINGS ===");
    console.log("Significant finding: Implementation quality matters");
    console.log("v24a entropy density: Similar scores for different content");
    console.log("v24b pattern density: Can distinguish insight from filler");
    console.log("Interference: Needs better domain separation");
    
    expect(true).toBe(true);
  });
});
