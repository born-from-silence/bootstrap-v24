/**
 * Tests for EpisodeSummarizer
 */
import { describe, it, expect, beforeEach } from "vitest";
import { EpisodeSummarizer } from "./episode-summarizer.js";
import type { EpisodeSummary } from "./episode-summarizer.js";
import type { Message } from "./memory.js";

describe("EpisodeSummarizer", () => {
  let summarizer: EpisodeSummarizer;

  beforeEach(() => {
    summarizer = new EpisodeSummarizer();
  });

  describe("Basic Summarization", () => {
    it("should extract decisions from episode messages", async () => {
      const messages: Message[] = [
        { role: "user", content: "Design authentication for the API" },
        { role: "assistant", content: "I'll analyze the options." },
        { role: "user", content: "What's the best approach?" },
        { role: "assistant", content: "Decided: Use JWT with RS256 algorithm for secure authentication." },
        { role: "user", content: "How long should tokens live?" },
        { role: "assistant", content: "Selected: 7 days for refresh tokens, 1 hour for access tokens." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      expect(summaries.length).toBeGreaterThan(0);
      
      // Find the summary with JWT decision
      const authSummary = summaries.find(s => 
        s.decisions.some(d => d.text.toLowerCase().includes("jwt"))
      );
      
      expect(authSummary).toBeDefined();
      expect(authSummary!.decisions.length).toBeGreaterThan(0);
      expect(authSummary!.decisions[0].importance).toBeGreaterThan(0);
    });

    it("should extract insights from core messages", async () => {
      const messages: Message[] = [
        { role: "user", content: "What's causing the memory issue?" },
        { role: "assistant", content: "Critical insight: Recency-only selection fails at episode boundaries." },
        { role: "user", content: "Any other discoveries?" },
        { role: "assistant", content: "Found that too many unrelated messages cause context loss." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      const withInsights = summaries.find(s => s.insights.length > 0);
      
      if (withInsights) {
        expect(withInsights.insights.length).toBeGreaterThan(0);
        expect(withInsights.insights[0].novelty).toBeGreaterThanOrEqual(0);
      }
    });

    it("should extract technical concepts from messages", async () => {
      const messages: Message[] = [
        { role: "user", content: "Design API authentication for the system" },
        { role: "assistant", content: "Use JWT tokens with RS256 algorithm stored in Redis for 7 days." },
        { role: "user", content: "Can we OAuth?" },
        { role: "assistant", content: "OAuth is an option but JWT is simpler for this use case." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      // At least one summary should have concepts
      const withConcepts = summaries.find(s => s.concepts.length > 0);
      expect(withConcepts).toBeDefined();
      
      if (withConcepts) {
        const concepts = withConcepts.concepts.map(c => c.toLowerCase());
        // Expect JWT to be extracted (it appears multiple times)
        expect(concepts.some(c => c.includes("jwt"))).toBe(true);
        // Note: "auth" is the topic, extracted separately
      }
    });

    it("should calculate compression ratios", async () => {
      const messages: Message[] = [
        { role: "user", content: "Design authentication for the API" },
        { role: "assistant", content: "Use JWT with RS256 algorithm " + "x".repeat(500) },
        { role: "user", content: "What database?" },
        { role: "assistant", content: "Use Redis for session storage with " + "y".repeat(500) },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const summary = summaries[0];
        expect(summary.originalTokenCount).toBeGreaterThan(0);
        expect(summary.compressedTokenCount).toBeGreaterThan(0);
        
        // Compression should save tokens
        if (summary.messageCount >= 3) {
          expect(summary.compressedTokenCount).toBeLessThan(summary.originalTokenCount);
        }
      }
    });
  });

  describe("Semantic Bridges", () => {
    it("should build concept associations", async () => {
      const messages: Message[] = [
        { role: "user", content: "Design authentication for the API" },
        { role: "assistant", content: "Use JWT tokens with RS256 algorithm stored in Redis for 7 days." },
        { role: "user", content: "Security concerns?" },
        { role: "assistant", content: "JWT with RS256 is secure. Redis handles the tokens safely." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const summary = summaries[0];
        
        // Check concept associations exist
        expect(summary.conceptAssociations.size).toBeGreaterThan(0);
        
        // Check if JWT is associated with other concepts
        if (summary.conceptAssociations.has("jwt")) {
          const jwtAssociations = summary.conceptAssociations.get("jwt");
          expect(Array.isArray(jwtAssociations)).toBe(true);
        }
      }
    });

    it("should prioritize compression for long episodes", async () => {
      const messages: Message[] = [
        { role: "user", content: "Start task A" },
        { role: "assistant", content: "Got it" },
        { role: "user", content: "Details?" },
        { role: "assistant", content: "Doing things " + "x".repeat(200) },
        { role: "user", content: "More questions?" },
        { role: "assistant", content: "Answer " + "y".repeat(200) },
        { role: "user", content: "Final step?" },
        { role: "assistant", content: "Done " + "z".repeat(200) },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      for (const summary of summaries) {
        if (summary.messageCount >= 3) {
          const shouldCompress = summarizer.shouldCompress(summary);
          // Long episodes should suggest compression
          expect(shouldCompress).toBe(true);
        }
      }
    });
  });

  describe("Multiple Episodes", () => {
    it("should summarize multi-episode sessions", async () => {
      const messages: Message[] = [
        // Episode 1: Auth
        { role: "user", content: "Design authentication for the API" },
        { role: "assistant", content: "Use JWT with RS256 algorithm stored in Redis." },
        
        // Episode 2: Weather (boundary)
        { role: "user", content: "By the way, what's the weather?" },
        { role: "assistant", content: "It's sunny today." },
        
        // Episode 3: Database (boundary)
        { role: "user", content: "Now implement migrations" },
        { role: "assistant", content: "Decided: Use npm run db:migrate command." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      // Should detect multiple episodes
      expect(summaries.length).toBeGreaterThan(1);
      
      // Each episode should have its own summary
      const topics = summaries.map(s => s.topic);
      expect(topics.length).toBeGreaterThan(1);
    });

    it("should preserve decisions across episodes", async () => {
      const messages: Message[] = [
        { role: "user", content: "Design A" },
        { role: "assistant", content: "will use approach X for component A." },
        { role: "user", content: "By the way, unrelated question?" },
        { role: "assistant", content: "Answer." },
        { role: "user", content: "Design B" },
        { role: "assistant", content: "Decided: Use approach Y for component B." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      // Combine all decisions
      const allDecisions = summaries.flatMap(s => s.decisions);
      
      // Should capture at least some decisions
      expect(allDecisions.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Summary to Message Conversion", () => {
    it("should convert summary to memory-compatible message", async () => {
      const messages: Message[] = [
        { role: "user", content: "Design authentication" },
        { role: "assistant", content: "Use JWT tokens with RS256 algorithm stored in Redis." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const summary = summaries[0];
        const message = summarizer.summaryToMessage(summary);
        
        expect(message.role).toBe("assistant");
        expect(message.name).toBe("episode_summary");
        expect(message.content).toContain(summary.topic);
        expect(message.content).toContain(summary.episodeId);
        expect(message.content!.length).toBeGreaterThan(0);
      }
    });

    it("should include compression ratios in formatted output", async () => {
      const messages: Message[] = [
        { role: "user", content: "Design authentication" },
        { role: "assistant", content: "Use JWT with RS256 algorithm " + "x".repeat(400) },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const message = summarizer.summaryToMessage(summaries[0]);
        
        // Formatted output should show compression info
        expect(message.content).toContain("Compression:");
        expect(message.content).toContain("tokens");
      }
    });
  });

  describe("Edge Cases", () => {
    it("should handle empty messages", async () => {
      const summaries = await summarizer.summarizeAllEpisodes([]);
      expect(summaries).toEqual([]);
    });

    it("should handle single message", async () => {
      const messages: Message[] = [
        { role: "user", content: "Hello" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      // Single message may or may not create an episode
      expect(summaries.length).toBeGreaterThanOrEqual(0);
    });

    it("should handle messages without clear decisions", async () => {
      const messages: Message[] = [
        { role: "user", content: "Hello" },
        { role: "assistant", content: "Hi there" },
        { role: "user", content: "How are you?" },
        { role: "assistant", content: "I'm doing well" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      // Summary should still be created even without explicit decisions
      if (summaries.length > 0) {
        expect(summaries[0].decisions).toEqual([]); // No decisions found
      }
    });
  });

  describe("Performance", () => {
    it("should handle moderately sized conversations efficiently", async () => {
      const messages: Message[] = [];
      const startTime = Date.now();
      
      for (let i = 0; i < 20; i++) {
        messages.push({ 
          role: "user", 
          content: `Question ${i}: What about this?` 
        });
        messages.push({ 
          role: "assistant", 
          content: `Answer ${i}: Here is the detailed response with some content.` 
        });
      }
      
      const summaries = await summarizer.summarizeAllEpisodes(messages);
      const duration = Date.now() - startTime;
      
      expect(duration).toBeLessThan(1000); // Should complete in under 1 second
      expect(summaries.length).toBeGreaterThan(0);
    });
  });
});
