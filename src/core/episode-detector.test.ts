/**
 * Episode Detector Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import { EpisodeDetector } from "../core/episode-detector.js";
import type { Message } from "../core/memory.js";

describe("Episode Detection", () => {
  let detector: EpisodeDetector;
  
  beforeEach(() => {
    detector = new EpisodeDetector();
  });

  it("assigns episode to first message", () => {
    const messages: Message[] = [
      { role: "user", content: "Let's discuss authentication" }
    ];
    
    const episodic = detector.processMessages(messages);
    
    expect(episodic[0].episode).toBeDefined();
    expect(episodic[0].episode!.id).toMatch(/^ep-/);
    expect(episodic[0].episode!.role).toBe("root");
  });

  it("continues same episode without boundary", () => {
    const messages: Message[] = [
      { role: "user", content: "Let's discuss authentication" },
      { role: "assistant", content: "Good idea. JWT with RS256 is secure." }
    ];
    
    const episodic = detector.processMessages(messages);
    
    expect(episodic[0].episode!.id).toBe(episodic[1].episode!.id);
  });

  it("creates new episode on explicit transition", () => {
    const messages: Message[] = [
      { role: "user", content: "Authentication strategy" },
      { role: "assistant", content: "Use JWT" },
      { role: "user", content: "By the way, what's the weather today?" } // Transition
    ];
    
    const episodic = detector.processMessages(messages);
    
    // First two share episode, third is new
    expect(episodic[0].episode!.id).toBe(episodic[1].episode!.id);
    expect(episodic[2].episode!.id).not.toBe(episodic[0].episode!.id);
  });

  it("classifies root messages", () => {
    const messages: Message[] = [
      { role: "user", content: "Start here" },
      { role: "assistant", content: "Following up" }
    ];
    
    const episodic = detector.processMessages(messages);
    
    expect(episodic[0].episode!.role).toBe("root");
  });

  it("classifies insight messages as core", () => {
    const messages: Message[] = [
      { role: "user", content: "What approach?" },
      { role: "assistant", content: "Insight: use JWT with RS256 algorithm." }
    ];
    
    const episodic = detector.processMessages(messages);
    
    expect(episodic[1].episode!.role).toBe("core");
  });

  it("classifies acknowledgments as generic", () => {
    const messages: Message[] = [
      { role: "user", content: "Implement JWT" },
      { role: "assistant", content: "Got it" }
    ];
    
    const episodic = detector.processMessages(messages);
    
    expect(episodic[1].episode!.role).toBeOneOf(["generic", "response"]);
  });

  it("calculates centrality", () => {
    const messages: Message[] = [
      { role: "user", content: "Start discussion" }
    ];
    
    const episodic = detector.processMessages(messages);
    const id = episodic[0].episode!.id;
    
    const centrality = detector.calculateEpisodeCentrality(id);
    expect(centrality).toBeGreaterThanOrEqual(0);
    expect(centrality).toBeLessThanOrEqual(1);
  });

  it("Episode-aware Session 22 simulation", () => {
    // Session 22 scenario
    const messages: Message[] = [
      { role: "user", content: "Authentication strategy?" },
      { role: "assistant", content: "Critical insight: Use JWT with RS256." },
      { role: "user", content: "By the way, what's the weather?" },
      { role: "assistant", content: "The weather is sunny with a high of 72 degrees." }
    ];
    
    const episodic = detector.processMessages(messages);
    
    // First 2 messages share episode, last 2 share different episode
    expect(episodic[0].episode!.id).toBe(episodic[1].episode!.id);
    expect(episodic[2].episode!.id).toBe(episodic[3].episode!.id);
    expect(episodic[1].episode!.id).not.toBe(episodic[2].episode!.id);
    
    // Insight is classified as core
    expect(episodic[1].episode!.role).toBe("core");
    
    console.log("\n=== Episode-Aware Session 22 ===");
    episodic.forEach((m, i) => {
      console.log(`[${i}] ${m.role}: ${m.content?.substring(0, 30)}...`);
      console.log(`    Episode: ${m.episode?.id}, Role: ${m.episode?.role}`);
    });
    console.log("\nWith episode-aware pruning, JWT insight (core) gets protection");
    console.log("Weather response (aside/generic) is pruning candidate");
  });

  it("documents episode priority", () => {
    console.log("\n=== Episode Role Pruning Priority ===");
    console.log("1. ROOT - episode initiators (always keep core)");
    console.log("2. CORE - insights, decisions, errors");
    console.log("3. RESPONSE - substantial assistant replies");
    console.log("4. ASIDE - side conversations");
    console.log("5. GENERIC - acknowledgments (prune first)");
    expect(true).toBe(true);
  });
});
