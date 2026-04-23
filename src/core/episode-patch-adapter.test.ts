import { describe, it, expect, beforeEach } from "vitest";
import { 
  episodeToPatch, 
  episodesToPatches, 
  calculateSemanticDistance,
  calculateNavigationScore,
  type EpisodeMemoryPatch 
} from "./episode-patch-adapter.js";
import { EpisodeSummarizer, type EpisodeSummary } from "./episode-summarizer.js";

describe("Episode Patch Adapter", () => {
  let summarizer: EpisodeSummarizer;
  
  beforeEach(() => {
    summarizer = new EpisodeSummarizer();
  });

  describe("episodeToPatch", () => {
    it("should convert EpisodeSummary to MemoryPatch", async () => {
      const messages = [
        { role: "user" as const, content: "How do we implement auth?" },
        { role: "assistant" as const, content: "We'll use JWT tokens. This is decided." },
      ];
      
      const summaries = await summarizer.summarizeAllEpisodes(messages);
      expect(summaries.length).toBeGreaterThan(0);
      
      const patch = episodeToPatch(summaries[0]);
      expect(patch.id).toMatch(/^episode-/);
      expect(patch.isEpisodeSummary).toBe(true);
      expect(patch.concepts.size).toBeGreaterThan(0);
    });

    it("should extract concepts from decisions", async () => {
      const messages = [
        { role: "user" as const, content: "Pick a database" },
        { role: "assistant" as const, content: "We'll use PostgreSQL. Decided." },
      ];
      
      const summaries = await summarizer.summarizeAllEpisodes(messages);
      const patch = episodeToPatch(summaries[0]);
      
      // Should have decisions array
      expect(patch.decisions.length).toBeGreaterThan(0);
      // Should have concepts from decisions
      expect(patch.concepts.size).toBeGreaterThan(0);
    });

    it("should calculate compression ratio", async () => {
      const messages = [
        { role: "user" as const, content: "Tell me about authentication" },
        { role: "assistant" as const, content: "JWT tokens with RS256 signing." },
      ];
      
      const summaries = await summarizer.summarizeAllEpisodes(messages);
      const patch = episodeToPatch(summaries[0]);
      
      // With enough messages to compress, ratio should be > 1
      expect(patch.compressionRatio).toBeGreaterThanOrEqual(1);
    });
  });

  describe("episodesToPatches", () => {
    it("should batch convert summaries", async () => {
      const messages = [
        { role: "user" as const, content: "First question" },
        { role: "assistant" as const, content: "First answer." },
        { role: "user" as const, content: "Second question" },
        { role: "assistant" as const, content: "Second answer." },
      ];
      
      const summaries = await summarizer.summarizeAllEpisodes(messages);
      const patches = episodesToPatches(summaries);
      
      expect(patches.length).toBe(summaries.length);
      expect(patches.every(p => p.isEpisodeSummary)).toBe(true);
    });
  });

  describe("calculateSemanticDistance", () => {
    it("should return low distance for similar patches", () => {
      const patchA: EpisodeMemoryPatch = createMockPatch("auth", ["jwt", "token"]);
      const patchB: EpisodeMemoryPatch = createMockPatch("auth", ["jwt", "token"]);
      
      const distance = calculateSemanticDistance(patchA, patchB);
      expect(distance).toBeLessThan(0.5);
    });

    it("should return high distance for different patches", () => {
      const patchA: EpisodeMemoryPatch = createMockPatch("auth", ["jwt", "token"]);
      const patchB: EpisodeMemoryPatch = createMockPatch("database", ["postgres", "sql"]);
      
      const distance = calculateSemanticDistance(patchA, patchB);
      expect(distance).toBeGreaterThan(0.5);
    });

    it("should use concept associations for distance", () => {
      const patchA = createMockPatch("auth", ["jwt"]);
      patchA.conceptAssociations = new Map([["jwt", ["token", "oauth"]]]);
      
      const patchB = createMockPatch("security", ["oauth"]); // oauth is associated to jwt
      patchB.conceptAssociations = new Map();
      
      const distance = calculateSemanticDistance(patchA, patchB);
      // Should be < 1.0 due to association link
      expect(distance).toBeLessThan(1.0);
    });
  });

  describe("calculateNavigationScore", () => {
    it("should score higher with high-importance decisions", () => {
      const patch = createMockPatch("auth", ["jwt"]);
      patch.decisions = [
        { text: "Use JWT", importance: 0.9 },
        { text: "Use RS256", importance: 0.8 },
      ];
      
      const score = calculateNavigationScore(patch);
      // Base score 0 (no associations, compression 1) + decisions contribution
      // Decision score: (0.9 + 0.8) / 2 = 0.85 * 0.4 = 0.34
      expect(score).toBeGreaterThan(0.1);
    });

    it("should score based on association richness", () => {
      const patch = createMockPatch("api", ["http", "rest"]);
      patch.conceptAssociations = new Map([
        ["http", ["json", "xml", "post", "get"]],
        ["rest", ["json", "resource", "stateless"]],
      ]);
      
      const score = calculateNavigationScore(patch);
      // Association count = 9, normalized: 9/20 = 0.45, weighted: 0.45 * 0.35 = 0.1575
      expect(score).toBeGreaterThan(0.1);
    });

    it("should score patch with compression bonus", () => {
      const patch = createMockPatch("compressed", ["item"]);
      patch.compressionRatio = 6.0; // High compression
      
      const score = calculateNavigationScore(patch);
      // Compression score: (6-1)/5 = 1.0, capped at 1.0, weighted: 1.0 * 0.25 = 0.25
      expect(score).toBeGreaterThan(0.1);
    });

    it("should score low for non-episode patches", () => {
      const patch = createMockPatch("general", ["item"]);
      patch.isEpisodeSummary = false;
      
      const score = calculateNavigationScore(patch);
      expect(score).toBe(0.5); // Default for non-episode
    });
  });
});

// Helper to create minimal EpisodeMemoryPatch
function createMockPatch(
  topic: string, 
  concepts: string[]
): EpisodeMemoryPatch {
  return {
    id: `episode-${topic}`,
    messages: [],
    tokenCount: 50,
    lastActive: Date.now(),
    episode: topic,
    concepts: new Set(concepts),
    episodeTopic: topic,
    isEpisodeSummary: true,
    decisions: [],
    constraints: [],
    insights: [],
    conceptAssociations: new Map(),
    compressionRatio: 2.0,
    originalTokenCount: 100,
  };
}
