/**
 * Tests for Foraging Scorer
 * 
 * Validates: Information foraging theory provides better cold-start retrieval
 * Falsification: If random or recency-only performs equally well
 */

import { describe, it, expect, beforeEach } from "vitest";
import { ForagingScorer, DEFAULT_FORAGING_CONFIG } from "./foraging-scorer";
import type { Message } from "../memory-integrated";
import type { MemoryPatch, ScentSignal } from "./foraging-scorer";

describe("Foraging Scorer - Cold Start", () => {
  let scorer: ForagingScorer;

  beforeEach(() => {
    scorer = new ForagingScorer(DEFAULT_FORAGING_CONFIG);
  });

  describe("Patch Registration", () => {
    it("should register patches with messages", () => {
      const patch: MemoryPatch = {
        id: "session-1",
        messages: [
          { role: "assistant", content: "JWT uses RS256", timestamp: Date.now() },
        ],
        tokenCount: 50,
        lastActive: Date.now(),
        concepts: new Set(["jwt", "rs256", "auth"]),
      };

      scorer.registerPatch(patch);
      const stats = scorer.getStats() as { registeredPatches: number };
      expect(stats.registeredPatches).toBe(1);
    });

    it("should track multiple patches", () => {
      for (let i = 0; i < 3; i++) {
        scorer.registerPatch({
          id: `session-${i}`,
          messages: [{ role: "user", content: `Message ${i}`, timestamp: Date.now() }],
          tokenCount: 100,
          lastActive: Date.now(),
          concepts: new Set(),
        });
      }

      const stats = scorer.getStats() as { registeredPatches: number };
      expect(stats.registeredPatches).toBe(3);
    });
  });

  describe("Scent Extraction", () => {
    it("should extract session references from messages", () => {
      const message: Message = {
        role: "assistant",
        content: "As discussed in Session 5, the JWT uses RS256",
        timestamp: Date.now(),
      };

      const signals = scorer.extractScent(message, "session-6");
      expect(signals.length).toBeGreaterThan(0);
      expect(signals[0]?.target).toBe("5");
    });

    it("should detect episode references", () => {
      const message: Message = {
        role: "assistant",
        content: "Going back to Episode 2's auth discussion",
        timestamp: Date.now(),
      };

      const signals = scorer.extractScent(message, "session-10");
      expect(signals.length).toBeGreaterThan(0);
      expect(signals[0]?.target).toBe("2");
    });

    it("should assign higher strength to critical references", () => {
      const criticalMsg: Message = {
        role: "assistant",
        content: "CRITICAL: In Session 3 we discovered RS256 is required",
        timestamp: Date.now(),
      };

      const normalMsg: Message = {
        role: "assistant",
        content: "In Session 3 we discussed the weather",
        timestamp: Date.now(),
      };

      const criticalSignals = scorer.extractScent(criticalMsg, "current");
      const normalSignals = scorer.extractScent(normalMsg, "current");

      expect(criticalSignals[0]?.strength).toBe(1.0);
      expect(normalSignals[0]?.strength).toBe(0.5);
    });

    it("should handle messages with no references", () => {
      const message: Message = {
        role: "assistant",
        content: "The weather is nice today",
        timestamp: Date.now(),
      };

      const signals = scorer.extractScent(message, "current");
      expect(signals.length).toBe(0);
    });
  });

  describe("Scent Recording", () => {
    it("should record scent signals", () => {
      const signal: ScentSignal = {
        source: "session-5",
        target: "session-3",
        strength: 1.0,
        timestamp: Date.now(),
        terms: ["session 3"],
      };

      scorer.recordScent(signal);
      const stats = scorer.getStats() as { totalScent: number };
      expect(stats.totalScent).toBeGreaterThan(0);
    });

    it("should accumulate multiple scent signals", () => {
      const now = Date.now();
      
      scorer.recordScent({
        source: "session-5",
        target: "session-3",
        strength: 1.0,
        timestamp: now,
        terms: ["session 3"],
      });

      scorer.recordScent({
        source: "session-6",
        target: "session-3",
        strength: 0.8,
        timestamp: now,
        terms: ["session 3"],
      });

      const stats = scorer.getStats() as { activeScentTrails: number };
      expect(stats.activeScentTrails).toBe(1); // Only one target
    });
  });

  describe("Patch Scoring", () => {
    beforeEach(() => {
      scorer.registerPatch({
        id: "session-1",
        messages: [
          { role: "assistant", content: "JWT uses RS256 for auth", timestamp: Date.now() },
        ],
        tokenCount: 100,
        lastActive: Date.now(),
        concepts: new Set(["jwt", "rs256", "auth"]),
      });
    });

    it("should score patches based on density", () => {
      const score = scorer.scorePatch("session-1");
      expect(score).toBeGreaterThan(0);
      expect(score).toBeLessThanOrEqual(1);
    });

    it("should boost score for patches with scent", () => {
      // Add scent to session-1
      scorer.recordScent({
        source: "session-5",
        target: "session-1",
        strength: 1.0,
        timestamp: Date.now(),
        terms: ["session 1"],
      });

      const scentScore = scorer.scorePatch("session-1");
      
      // Clear and re-score
      scorer.clear();
      scorer.registerPatch({
        id: "session-1",
        messages: [{ role: "assistant", content: "JWT uses RS256", timestamp: Date.now() }],
        tokenCount: 100,
        lastActive: Date.now(),
        concepts: new Set(["jwt", "rs256"]),
      });
      
      const noScentScore = scorer.scorePatch("session-1");
      
      expect(scentScore).toBeGreaterThan(noScentScore);
    });

    it("should boost score for matching query terms", () => {
      const patchWithAuth: MemoryPatch = {
        id: "auth-session",
        messages: [{ role: "assistant", content: "Auth discussion", timestamp: Date.now() }],
        tokenCount: 50,
        lastActive: Date.now(),
        concepts: new Set(["auth"]),
      };

      const patchNoAuth: MemoryPatch = {
        id: "weather-session",
        messages: [{ role: "assistant", content: "Weather forecast", timestamp: Date.now() }],
        tokenCount: 50,
        lastActive: Date.now(),
        concepts: new Set(["weather"]),
      };

      scorer.registerPatch(patchWithAuth);
      scorer.registerPatch(patchNoAuth);

      const authScore = scorer.scorePatch("auth-session", "auth");
      const weatherScore = scorer.scorePatch("weather-session", "auth");

      expect(authScore).toBeGreaterThan(weatherScore);
    });

    it("should return 0 for unknown patches", () => {
      const score = scorer.scorePatch("nonexistent");
      expect(score).toBe(0);
    });
  });

  describe("Cold Start Selection", () => {
    it("should select patches within budget", () => {
      // Register multiple patches
      for (let i = 0; i < 10; i++) {
        scorer.registerPatch({
          id: `session-${i}`,
          messages: [{ role: "user", content: `Content ${i}`, timestamp: Date.now() }],
          tokenCount: 10000, // 10k tokens each
          lastActive: Date.now() - i * 3600000, // Decreasing recency
          concepts: new Set(["content"]),
        });
      }

      const result = scorer.selectPatchesForColdStart(undefined, 25000); // 25k budget
      
      expect(result.patches.length).toBeGreaterThan(0);
      expect(result.totalTokens).toBeLessThanOrEqual(25000);
      expect(result.expectedValue).toBeGreaterThan(0);
    });

    it("should respect max patches limit", () => {
      for (let i = 0; i < 20; i++) {
        scorer.registerPatch({
          id: `session-${i}`,
          messages: [{ role: "user", content: `Content`, timestamp: Date.now() }],
          tokenCount: 100, // Small cost
          lastActive: Date.now(),
          concepts: new Set(),
        });
      }

      const result = scorer.selectPatchesForColdStart(undefined, 100000);
      expect(result.patches.length).toBeLessThanOrEqual(DEFAULT_FORAGING_CONFIG.maxPatches);
    });

    it("should prefer scented patches for cold start", () => {
      // Create scented patch
      scorer.registerPatch({
        id: "scented",
        messages: [{ role: "assistant", content: "Important content", timestamp: Date.now() }],
        tokenCount: 1000,
        lastActive: Date.now() - 3600000, // Older
        concepts: new Set(["important"]),
      });

      scorer.registerPatch({
        id: "fresh",
        messages: [{ role: "assistant", content: "Recent content", timestamp: Date.now() }],
        tokenCount: 1000,
        lastActive: Date.now(), // Recent
        concepts: new Set(["recent"]),
      });

      // Add scent to "scented" patch
      scorer.recordScent({
        source: "other",
        target: "scented",
        strength: 1.0,
        timestamp: Date.now(),
        terms: ["scented"],
      });

      const result = scorer.selectPatchesForColdStart(undefined, 1500);
      const selectedIds = result.patches.map(p => p.id);

      // Scented patch should be selected despite being older
      expect(selectedIds).toContain("scented");
    });
  });

  describe("Integration Scenario", () => {
    it("should simulate cold-start scenario: JWT auth query", () => {
      const now = Date.now();

      // Session 1: Auth discussion (old but valuable)
      scorer.registerPatch({
        id: "session-1",
        messages: [
          { role: "user", content: "Design auth for API", timestamp: now - 86400000 },
          { role: "assistant", content: "CRITICAL: Use JWT with RS256 algorithm. Key insight: RS256 is required for production.", timestamp: now - 86400000 },
          { role: "user", content: "Why RS256?", timestamp: now - 86400000 },
        ],
        tokenCount: 500,
        lastActive: now - 86400000,
        concepts: new Set(["jwt", "rs256", "auth", "token"]),
      });

      // Session 2: Weather (recent but generic)
      scorer.registerPatch({
        id: "session-2",
        messages: [
          { role: "user", content: "Weather today?", timestamp: now - 3600000 },
          { role: "assistant", content: "Sunny with 72 degrees.", timestamp: now - 3600000 },
        ],
        tokenCount: 500,
        lastActive: now - 3600000,
        concepts: new Set(["weather", "sunny"]),
      });

      // Session 3: References Session 1 (creates scent)
      scorer.recordScent({
        source: "session-3",
        target: "session-1",
        strength: 1.0,
        timestamp: now - 1800000,
        terms: ["session-1", "jwt"],
      });

      // Cold start query about auth
      const result = scorer.selectPatchesForColdStart("auth", 2000);
      
      // Should select session-1 (auth content + scent)
      const selectedIds = result.patches.map(p => p.id);
      expect(selectedIds).toContain("session-1");
    });
  });
});
