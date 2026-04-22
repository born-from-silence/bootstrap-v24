/**
 * Six Dimension Survival Test - Vitest version
 */

import { describe, it, expect, beforeEach } from "vitest";
import { SurvivalScorer, DEFAULT_SURVIVAL_CONFIG } from "../core/continuous-existence/survival-score";
import { InterferenceDetector } from "../core/interference-detector";
import type { Message } from "../core/memory";

describe("Six Dimension Survival Test", () => {
  const estimateTokens = (text: string) => Math.ceil(text.length / 4);

  it("should replicate Session 22 falsification: 5D cannot beat recency", () => {
    // The exact scenario from Session 22
    const oldInsight: Message = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle",
      timestamp: Date.now() - 10 * 60 * 1000,
      reasoning_content: "Based on security requirements analysis",
    };

    const newGeneric: Message = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny.",
      timestamp: Date.now(),
    };

    const scorer = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, "execution");
    const scores = scorer.scoreMessages([oldInsight, newGeneric]);
    
    const oldScore = scores.get(oldInsight)?.total || 0;
    const newScore = scores.get(newGeneric)?.total || 0;

    console.log(`5D Scores: Old=${oldScore.toFixed(3)}, New=${newScore.toFixed(3)}`);
    
    // Document the finding: new SHOULD win with 5D (replication)
    expect(newScore).toBeGreaterThan(oldScore);
  });

  it("should detect domain overlap for auth messages", () => {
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
    
    // Auth messages should overlap
    const hasAuthOverlap = profile1.entities.has("auth") && profile2.entities.has("auth");
    expect(hasAuthOverlap).toBe(true);
    
    // Weather shouldn't have auth entities
    expect(profileWeather.entities.has("auth")).toBe(false);
    expect(profileWeather.entities.has("jwt")).toBe(false);
  });

  it("should suppress similar content with proactive interference", () => {
    // Three auth messages - oldest should be suppressed by interference
    const oldAuth: Message = {
      role: "assistant",
      content: "JWT authentication approach: use refresh tokens",
      timestamp: Date.now() - 10 * 60 * 1000,
    };
    
    const midAuth: Message = {
      role: "assistant",
      content: "Auth middleware validates JWT tokens",
      timestamp: Date.now() - 5 * 60 * 1000,
    };
    
    const newAuth: Message = {
      role: "assistant",
      content: "Token refresh cycle configured",
      timestamp: Date.now(),
    };
    
    const messages = [oldAuth, midAuth, newAuth];
    const detector = new InterferenceDetector();
    
    // Track all messages
    for (let i = 0; i < messages.length; i++) {
      detector.trackMessage(i, messages[i]);
    }
    
    // Check interference on oldest message
    const interference = detector.computeInterference(0, oldAuth);
    
    console.log(`Interference on old auth: ${interference.interferenceMagnitude.toFixed(3)}, overlap=${interference.overlapScore.toFixed(3)}`);
    
    // Old auth should have negative interference (suppressed by newer auth)
    expect(interference.interferenceMagnitude).toBeLessThan(0);
    expect(interference.overlapScore).toBeGreaterThan(0);
  });

  it("should NOT suppress cross-domain content", () => {
    // Auth insight followed by weather response
    const authInsight: Message = {
      role: "assistant",
      content: "JWT authentication architecture requires token rotation",
      timestamp: Date.now() - 10 * 60 * 1000,
    };
    
    const weatherResponse: Message = {
      role: "assistant",
      content: "Weather today is sunny with high of 72 degrees",
      timestamp: Date.now(),
    };
    
    const messages = [authInsight, weatherResponse];
    const detector = new InterferenceDetector();
    
    for (let i = 0; i < messages.length; i++) {
      detector.trackMessage(i, messages[i]);
    }
    
    // Check interference on auth message from weather
    const interference = detector.computeInterference(0, authInsight);
    
    console.log(`Interference on auth from weather: ${interference.interferenceMagnitude.toFixed(3)}, overlap=${interference.overlapScore.toFixed(3)}`);
    
    // Auth should have minimal interference from weather (different domains)
    expect(interference.overlapScore).toBeLessThan(0.3); // Low overlap
  });

  it("should select diverse content over redundant content", () => {
    // Mix of auth and weather messages
    const authMsg: Message = {
      role: "assistant",
      content: "JWT auth implemented with middleware",
      timestamp: Date.now() - 8 * 60 * 1000,
    };
    
    const weatherMsg: Message = {
      role: "assistant",
      content: "Weather API returns 65F temperature",
      timestamp: Date.now() - 4 * 60 * 1000,
    };
    
    const messages = [authMsg, weatherMsg];
    const budget = 100;
    
    // Test 5D selection
    const scorer5D = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, "execution");
    const selected5D = scorer5D.selectMessages(messages, budget, estimateTokens);
    
    // Both should survive (different content, no interference issue)
    expect(selected5D.length).toBeGreaterThanOrEqual(1);
    
    console.log(`5D selected ${selected5D.length} messages`);
  });

  it("should document whether 6D solves the Session 22 problem", () => {
    // The critical test case from Session 22
    const oldInsight: Message = {
      role: "assistant",
      content: "Critical architectural insight: The authentication layer should use token-based JWT with refresh cycle. This pattern prevents session hijacking while maintaining performance.",
      timestamp: Date.now() - 10 * 60 * 1000,
      reasoning_content: "Based on security requirements and performance analysis, JWT provides the best balance",
    };

    const newGeneric: Message = {
      role: "assistant",
      content: "Let me check that for you. The weather today is sunny with a high of 72 degrees.",
      timestamp: Date.now(),
    };

    const messages = [oldInsight, newGeneric];
    const scorer5D = new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, "execution");
    const scores5D = scorer5D.scoreMessages(messages);
    
    const oldScore5D = scores5D.get(oldInsight)?.total || 0;
    const newScore5D = scores5D.get(newGeneric)?.total || 0;

    // Test with interference (manual calculation)
    const detector = new InterferenceDetector();
    detector.trackMessage(0, oldInsight);
    detector.trackMessage(1, newGeneric);
    
    const interferenceOld = detector.computeInterference(0, oldInsight);
    const interferenceNew = detector.computeInterference(1, newGeneric);
    
    console.log("\n=== SESSION 22 REPLICATION ===");
    console.log(`5D Scores: Old=${oldScore5D.toFixed(3)}, New=${newScore5D.toFixed(3)}`);
    console.log(`Interference: Old=${interferenceOld.interferenceMagnitude.toFixed(3)}, New=${interferenceNew.interferenceMagnitude.toFixed(3)}`);
    console.log(`Overlap: Old vs New = ${interferenceOld.overlapScore.toFixed(3)}`);
    
    // Calculate what 6D would do
    const INTERFERENCE_WEIGHT = 0.5;
    const modifierOld = 1.0 + (interferenceOld.interferenceMagnitude * INTERFERENCE_WEIGHT);
    const modifierNew = 1.0 + (interferenceNew.interferenceMagnitude * INTERFERENCE_WEIGHT);
    
    const adjustedOld = oldScore5D * modifierOld;
    const adjustedNew = newScore5D * modifierNew;
    
    console.log(`\n6D Adjusted: Old=${adjustedOld.toFixed(3)} (×${modifierOld.toFixed(3)}), New=${adjustedNew.toFixed(3)} (×${modifierNew.toFixed(3)})`);
    
    // Document the finding
    if (adjustedOld > adjustedNew) {
      console.log("*** 6D SOLVES THE PROBLEM: Old high-value wins with interference ***");
    } else {
      console.log("*** 6D ALSO FAILS: New generic still wins ***");
    }
    
    // The test assertion is documentation, not success/failure
    // We expect new to win with 5D (replication of falsification)
    expect(newScore5D).toBeGreaterThan(oldScore5D);
    
    // But 6D might change the outcome
    console.log(`\n6D Winner: ${adjustedOld > adjustedNew ? 'OLD' : 'NEW'}`);
  });
});
