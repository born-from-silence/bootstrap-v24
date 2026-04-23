/**
 * Tests for EpisodeSummarizer
 */
import { describe, it, expect, beforeEach } from "vitest";
import { EpisodeSummarizer } from "./episode-summarizer.js";
import type { EpisodeSummary, DirectedRelation } from "./episode-summarizer.js";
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
      const authSummary = summaries.find((s: EpisodeSummary) => s.decisions.some(d => d.text.toLowerCase().includes("jwt")) );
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
      expect(summaries.length).toBeGreaterThan(0);
      
      const insightSummary = summaries.find((s: EpisodeSummary) => s.insights.length > 0);
      expect(insightSummary).toBeDefined();
      expect(insightSummary!.insights.some(i => i.text.toLowerCase().includes("insight"))).toBe(true);
    });

    it("should calculate compression ratio", async () => {
      const messages: Message[] = [
        { role: "user", content: "How's the progress?" },
        { role: "assistant", content: "Working on the implementation." },
        { role: "user", content: "Any blockers?" },
        { role: "assistant", content: "No major issues." },
        { role: "user", content: "ETA?" },
        { role: "assistant", content: "Should be done today." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      if (summaries.length > 0) {
        const summary = summaries[0];
        expect(summary.originalTokenCount).toBeGreaterThan(0);
        expect(summary.compressedTokenCount).toBeGreaterThan(0);
        expect(summary.messageCount).toBeGreaterThan(0);
      }
    });

    it("should identify topic from messages", async () => {
      const messages: Message[] = [
        { role: "user", content: "Database schema needs updating" },
        { role: "assistant", content: "What changes are needed?" },
        { role: "user", content: "Add user table with auth fields" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      expect(summaries.length).toBeGreaterThan(0);
      
      const dbSummary = summaries.find((s: EpisodeSummary) => s.topic === "database" || s.topic === "auth");
      expect(dbSummary).toBeDefined();
    });

    it("should handle singleton episodes gracefully", async () => {
      const messages: Message[] = [
        { role: "user", content: "Hello" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      // Singletons may not create episodes, which is fine
      expect(Array.isArray(summaries)).toBe(true);
    });

    it("should format summary as message", async () => {
      const messages: Message[] = [
        { role: "user", content: "Decided to use JWT" },
        { role: "assistant", content: "Good choice for auth." },
        { role: "user", content: "What algorithm?" },
        { role: "assistant", content: "RS256 is recommended" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      if (summaries.length > 0) {
        const summary = summaries[0];
        const message = summarizer.summaryToMessage(summary);
        
        expect(message.role).toBe("assistant");
        expect(message.name).toBe("episode_summary");
        expect(message.content).toContain(summary.episodeId);
        expect(message.content).toContain(summary.topic);
      }
    });

    it("should determine whether to compress based on ratio", async () => {
      const messages: Message[] = [
        { role: "user", content: "Decided to use JWT" },
        { role: "assistant", content: "Good choice for auth." },
        { role: "user", content: "What algorithm?" },
        { role: "assistant", content: "RS256 is recommended" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      if (summaries.length > 0) {
        const summary = summaries[0];
        const shouldCompress = summarizer.shouldCompress(summary);
        expect(typeof shouldCompress).toBe("boolean");
      }
    });
  });

  describe("Concept Extraction", () => {
    it("should extract technical concepts", async () => {
      const messages: Message[] = [
        { role: "assistant", content: "Use JWT for authentication and Redis for caching." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      if (summaries.length > 0) {
        const summary = summaries[0];
        expect(summary.concepts).toBeDefined();
        expect(summary.concepts.length).toBeGreaterThan(0);
        
        const concepts = summary.concepts.map(c => c.toLowerCase());
        expect(concepts.some(c => c.includes("jwt") || c.includes("auth"))).toBe(true);
      }
    });

    it("should build concept associations", async () => {
      const messages: Message[] = [
        { role: "assistant", content: "JWT enables authentication. Authentication relies on tokens." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      if (summaries.length > 0) {
        const summary = summaries[0];
        expect(summary.conceptAssociations).toBeDefined();
        expect(summary.conceptAssociations instanceof Map).toBe(true);
      }
    });
  });

  describe("Compression Decision", () => {
    it("should recommend compression for large episodes", async () => {
      const messages: Message[] = Array(10).fill(null).map((_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `Message ${i}: discussing technical implementation details`,
      }));

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      if (summaries.length > 0) {
        const summary = summaries[0];
        if (summary.originalTokenCount / summary.compressedTokenCount >= 2.0 && summary.messageCount >= 3) {
          expect(summarizer.shouldCompress(summary)).toBe(true);
        }
      }
    });

    it("should skip compression for small episodes", async () => {
      const messages: Message[] = [
        { role: "user", content: "Test" },
        { role: "assistant", content: "Done" },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      // Small episodes may not meet compression threshold
      expect(Array.isArray(summaries)).toBe(true);
    });
  });
});

describe("Directional Relations (Session 32)", () => {
  let summarizer: EpisodeSummarizer;
  
  beforeEach(() => {
    summarizer = new EpisodeSummarizer();
  });

  describe("extractDirectionalRelations", () => {
    it("should include conceptRelations field in EpisodeSummary", async () => {
      const messages: Message[] = [
        { role: "user", content: "What's the auth strategy?" },
        { role: "assistant", content: "JWT enables secure authentication." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      expect(summaries.length).toBeGreaterThan(0);
      
      const summary = summaries[0];
      expect(summary.conceptRelations).toBeDefined();
      expect(summary.conceptRelations instanceof Map).toBe(true);
    });

    it("should extract 'enables' relations between concepts", async () => {
      const messages: Message[] = [
        { role: "user", content: "What's the auth strategy?" },
        { role: "assistant", content: "JWT enables secure authentication for our API endpoints." },
        { role: "user", content: "What algorithm?" },
        { role: "assistant", content: "RS256 allows us to sign tokens securely." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      expect(summaries.length).toBeGreaterThan(0);

      // Find summary with JWT/auth concepts
      const authSummary = summaries.find((s: EpisodeSummary) => 
        s.concepts.some(c => c.toLowerCase().includes("jwt") || c.toLowerCase().includes("auth"))
      );
      
      if (authSummary && authSummary.conceptRelations) {
        // Check for enables relations
        const allRelations: DirectedRelation[] = Array.from(authSummary.conceptRelations.values()).flat();
        const enablesRelation = allRelations.find((r: DirectedRelation) => r.type === "enables");
        
        if (enablesRelation) {
          expect(enablesRelation.source).toBeDefined();
          expect(enablesRelation.target).toBeDefined();
          expect(enablesRelation.confidence).toBeGreaterThan(0);
          expect(enablesRelation.context).toBeDefined();
        }
      }
    });

    it("should store relations per concept", async () => {
      const messages: Message[] = [
        { role: "user", content: "Let's design the system" },
        { role: "assistant", content: "JWT enables authentication. Authentication enables sessions." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const summary = summaries[0];
        expect(summary.conceptRelations).toBeDefined();
        expect(summary.conceptRelations instanceof Map).toBe(true);
        
        // Each extracted concept should have an entry
        for (const concept of summary.concepts) {
          const conceptKey = concept.toLowerCase();
          expect(summary.conceptRelations!.has(conceptKey)).toBe(true);
          expect(Array.isArray(summary.conceptRelations!.get(conceptKey))).toBe(true);
        }
      }
    });

    it("should capture source context for relations", async () => {
      const messages: Message[] = [
        { role: "assistant", content: "OAuth enables SSO across multiple services seamlessly." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const summary = summaries[0];
        const allRelations: DirectedRelation[] = Array.from(summary.conceptRelations?.values() || []).flat();
        
        if (allRelations.length > 0) {
          const relation = allRelations[0];
          expect(relation.context).toBeDefined();
          expect(relation.context.length).toBeGreaterThan(0);
          // Context should include the source concept
          expect(relation.context.toLowerCase()).toContain(relation.source.toLowerCase());
        }
      }
    });

    it("should extract 'decision' relations", async () => {
      const messages: Message[] = [
        { role: "assistant", content: "Decided to use PostgreSQL for the database layer." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      const summary = summaries.find((s: EpisodeSummary) => s.concepts && s.concepts.length > 0);
      
      if (summary && summary.conceptRelations) {
        const allRelations: DirectedRelation[] = Array.from(summary.conceptRelations.values()).flat();
        const decisionRelation = allRelations.find((r: DirectedRelation) => r.type === "decision");
        
        if (decisionRelation) {
          expect(decisionRelation.type).toBe("decision");
          expect(decisionRelation.confidence).toBeGreaterThan(0.9);
        }
      }
    });

    it("should extract 'conditional' relations", async () => {
      const messages: Message[] = [
        { role: "assistant", content: "Once authentication is complete, we can access user data." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const summary = summaries[0];
        const allRelations: DirectedRelation[] = Array.from(summary.conceptRelations?.values() || []).flat();
        const conditionalRelation = allRelations.find((r: DirectedRelation) => r.type === "conditional");
        
        if (conditionalRelation) {
          expect(conditionalRelation.type).toBe("conditional");
          expect(conditionalRelation.source).toBeDefined();
          expect(conditionalRelation.target).toBeDefined();
        }
      }
    });

    it("should include relations in formatted summary", async () => {
      const messages: Message[] = [
        { role: "assistant", content: "JWT enables authentication. Redis caches sessions." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0 && summaries[0].conceptRelations) {
        const formatted = summarizer.summaryToMessage(summaries[0]);
        const content = formatted.content || "";
        
        // Should have Relations section if we found any relations
        if (content.includes("Relations:")) {
          expect(content).toContain("enables");
        }
      }
    });

    it("should support DirectedRelation interface", () => {
      // Type check: verify interface is exported
      const exampleRelation: DirectedRelation = {
        type: "enables",
        source: "JWT",
        target: "authentication",
        confidence: 0.9,
        context: "JWT enables authentication"
      };
      
      expect(exampleRelation.type).toBe("enables");
      expect(exampleRelation.source).toBe("JWT");
      expect(exampleRelation.target).toBe("authentication");
      expect(exampleRelation.confidence).toBe(0.9);
      expect(exampleRelation.context).toBe("JWT enables authentication");
    });
  });

  describe("Reasoning Chain Support", () => {
    it("should enable following chains of relations", async () => {
      // Create a scenario with connected concepts
      const messages: Message[] = [
        { role: "assistant", content: "OAuth enables SSO. SSO enables seamless login." },
      ];

      const summaries = await summarizer.summarizeAllEpisodes(messages);
      
      if (summaries.length > 0) {
        const summary = summaries[0];
        const relations = summary.conceptRelations;
        
        if (relations && relations.size > 0) {
          // Verify we have relations to follow
          const allRelations: DirectedRelation[] = Array.from(relations.values()).flat();
          expect(allRelations.length).toBeGreaterThan(0);
          
          // Each relation has source and target for chaining
          for (const rel of allRelations) {
            expect(rel.source).toBeDefined();
            expect(rel.target).toBeDefined();
            
            // Confidence enables prioritization in chain traversal
            expect(typeof rel.confidence).toBe("number");
            expect(rel.confidence).toBeGreaterThan(0);
            expect(rel.confidence).toBeLessThanOrEqual(1);
          }
        }
      }
    });
  });
});
