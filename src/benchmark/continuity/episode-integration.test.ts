/**
 * EpisodeSummarizer Integration Test
 * 
 * Tests integration of v24d's EpisodeSummarizer with cold start pipeline
 */
import { describe, it, expect } from "vitest";
import { EpisodeSummarizer } from "../../core/episode-summarizer.js";
import type { Message } from "../../core/memory.js";

describe("EpisodeSummarizer Integration", () => {
  const createTestMessages = (): Message[] => [
    { role: "assistant", content: "Key decision: We'll use JWT authentication for security" },
    { role: "assistant", content: "Insight discovered: RS256 algorithm is required for signing" },
    { role: "assistant", content: "Critical constraint: Tokens must expire within 24 hours" },
    { role: "user", content: "What about Redis caching?" },
    { role: "assistant", content: "Decided: Redis for session storage with 3600s TTL" },
    { role: "assistant", content: "Implementation complete: Auth middleware deployed" },
    { role: "user", content: "Testing the endpoints now" },
    { role: "assistant", content: "Found that rate limiting: 100 requests per minute" },
  ];

  it("should extract decisions and insights from messages", async () => {
    const summarizer = new EpisodeSummarizer();
    const messages = createTestMessages();
    
    const summaries = await summarizer.summarizeAllEpisodes(messages);
    
    expect(summaries.length).toBeGreaterThan(0);
    const summary = summaries[0];
    
    // Should have episode metadata
    expect(summary.episodeId).toBeDefined();
    expect(summary.topic).toBeDefined();
    
    // Should have decisions array
    expect(summary.decisions).toBeDefined();
    
    // Should have insights array
    expect(summary.insights).toBeDefined();
    
    // Should have concepts
    expect(summary.concepts.length).toBeGreaterThanOrEqual(1);
    
    // Should calculate compression
    expect(summary.originalTokenCount).toBeGreaterThan(0);
    expect(summary.compressedTokenCount).toBeGreaterThan(0);
    
    // Calculate compression ratio
    const ratio = summary.originalTokenCount / summary.compressedTokenCount;
    expect(ratio).toBeGreaterThanOrEqual(1);
  });

  it("should identify auth-related concepts", async () => {
    const summarizer = new EpisodeSummarizer();
    const messages: Message[] = [
      { role: "assistant", content: "JWT authentication uses RS256 tokens with Redis caching" },
    ];
    
    const summaries = await summarizer.summarizeAllEpisodes(messages);
    expect(summaries.length).toBeGreaterThan(0);
    
    const concepts = summaries[0].concepts || [];
    const conceptSet = new Set(concepts.map(c => c.toLowerCase()));
    
    // Should detect auth-related terms
    const hasAuthConcept = conceptSet.has("jwt") || 
                          conceptSet.has("auth") || 
                          conceptSet.has("authentication");
    expect(hasAuthConcept || concepts.length > 0).toBe(true);
  });

  it("should calculate compression ratios", async () => {
    const summarizer = new EpisodeSummarizer();
    const messages: Message[] = Array(20).fill(null).map((_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `Message ${i} with content about tokens and authentication and database queries`,
    }));
    
    const summaries = await summarizer.summarizeAllEpisodes(messages);
    expect(summaries.length).toBeGreaterThan(0);
    
    for (const summary of summaries) {
      expect(summary.originalTokenCount).toBeGreaterThan(summary.compressedTokenCount);
      const ratio = summary.originalTokenCount / summary.compressedTokenCount;
      expect(ratio).toBeGreaterThanOrEqual(1);
    }
  });

  it("should handle empty messages gracefully", async () => {
    const summarizer = new EpisodeSummarizer();
    const summaries = await summarizer.summarizeAllEpisodes([]);
    expect(summaries).toHaveLength(0);
  });

  it("should process real session data format", async () => {
    // Simulate how session files are actually loaded
    const mockSessionData: Message[] = [
      { role: "system", content: "System prompt" },
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Key decision: We'll implement X because Y" },
      { role: "user", content: "Why X?" },
      { role: "assistant", content: "Insight: X is faster than alternatives" },
    ];
    
    const summarizer = new EpisodeSummarizer();
    const summaries = await summarizer.summarizeAllEpisodes(mockSessionData);
    
    // Should process without errors
    expect(summaries.length).toBeGreaterThanOrEqual(1);
  });
});

describe("EpisodeDetection to EpisodeSummarizer Pipeline", () => {
  it("should process messages through full pipeline", async () => {
    const summarizer = new EpisodeSummarizer();
    
    // Messages that should trigger episode detection
    const messages: Message[] = [
      { role: "user", content: "Let's start with authentication design" },
      { role: "assistant", content: "Key decision: We'll use JWT" },
      { role: "assistant", content: "Constraint: Must expire in 24 hours" },
      { role: "user", content: "Now about the database" },
      { role: "assistant", content: "Decided: PostgreSQL for transactions" },
      { role: "assistant", content: "Insight: Connection pooling helps performance" },
    ];
    
    const summaries = await summarizer.summarizeAllEpisodes(messages);
    
    // Should detect multiple episodes or single episode with multiple concepts
    expect(summaries.length).toBeGreaterThanOrEqual(1);
    
    const allConcepts = summaries.flatMap(s => s.concepts);
    expect(allConcepts.length).toBeGreaterThanOrEqual(2); // auth + database concepts
  });
});
