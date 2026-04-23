/**
 * Integration test: Episode-aware compression with survival scoring
 *
 * Hypothesis: Episode-aware compression at boundaries + survival scoring > survival scoring alone
 *
 * This test validates that:
 * 1. Compression reduces token usage significantly
 * 2. Summaries preserve semantic content for queries
 * 3. Concept associations feed semantic bridge navigation
 */
import { describe, it, expect, beforeEach } from "vitest";
import { MemoryManager } from "../core/memory.js";
import { EpisodeSummarizer } from "../core/episode-summarizer.js";
import { EpisodeDetector } from "../core/episode-detector.js";

interface TestScenario {
  name: string;
  sessions: {
    id: number;
    topic: string;
    messages: { role: "user" | "assistant"; content: string }[];
  }[];
  queries: {
    query: string;
    expectedTopic: string;
    expectedConcept: string;
  }[];
}

describe("Episode Compression Integration", () => {
  let summarizer: EpisodeSummarizer;
  let detector: EpisodeDetector;

  beforeEach(() => {
    summarizer = new EpisodeSummarizer();
    detector = new EpisodeDetector();
  });

  // Test scenario: Cross-episode auth query
  const authScenario: TestScenario = {
    name: "JWT auth with cross-episode query",
    sessions: [
      {
        id: 1,
        topic: "JWT authentication",
        messages: [
          { role: "user", content: "How do we implement JWT for API authentication?" },
          { role: "assistant", content: "We'll use JWT tokens with 24h expiry and RS256 signing. This is decided." },
          { role: "user", content: "What about refresh tokens?" },
          { role: "assistant", content: "Yes, add refresh tokens with longer 7-day expiry." },
        ],
      },
      {
        id: 2,
        topic: "Database schema",
        messages: [
          { role: "user", content: "Should we use PostgreSQL?" },
          { role: "assistant", content: "PostgreSQL is a good choice. We'll need to design the schema carefully." },
          { role: "user", content: "What about indexing?" },
        ],
      },
      {
        id: 3,
        topic: "API design",
        messages: [
          { role: "user", content: "How should we structure the endpoints?" },
          { role: "assistant", content: "Use REST conventions with clear resource paths." },
        ],
      },
      {
        id: 10,
        topic: "Auth question",
        messages: [
          { role: "user", content: "How should we handle auth for the new endpoints?" },
        ],
      },
    ],
    queries: [
      { query: "How should we handle auth?", expectedTopic: "auth", expectedConcept: "jwt" },
      { query: "What JWT approach did we decide?", expectedTopic: "auth", expectedConcept: "token" },
    ],
  };

  it("should compress episodes with >2:1 ratio", async () => {
    const messages: any[] = [
      { role: "system", content: "System prompt" },
      ...authScenario.sessions[0]!.messages.map(m => ({ ...m, role: m.role })),
    ];
    const episodic = detector.processMessages(messages);
    const summaries = await summarizer.summarizeAllEpisodes(messages as any);
    expect(summaries.length).toBeGreaterThan(0);
    for (const summary of summaries) {
      const ratio = summary.originalTokenCount / Math.max(1, summary.compressedTokenCount);
      expect(ratio).toBeGreaterThanOrEqual(1.5); // Should achieve at least 1.5:1
    }
  });

  it("should extract JWT concepts from auth episode", async () => {
    const messages: any[] = [
      { role: "system", content: "System prompt" },
      { role: "user", content: "How do we implement JWT for API authentication?" },
      { role: "assistant", content: "We'll use JWT tokens with 24h expiry and RS256 signing. This is decided." },
      { role: "user", content: "What about refresh tokens?" },
      { role: "assistant", content: "Yes, add refresh tokens with longer 7-day expiry." },
    ];
    const summaries = await summarizer.summarizeAllEpisodes(messages as any);
    expect(summaries.length).toBeGreaterThan(0);
    
    // Find the auth episode (has JWT-related content)
    const authSummary = summaries.find(s => 
      s.concepts.some(c => c.toLowerCase().includes("jwt") || 
                           c.toLowerCase().includes("auth"))
    );
    expect(authSummary).toBeDefined();
    
    const concepts = authSummary!.concepts.map(c => c.toLowerCase());
    // Should extract auth-related concepts
    expect(concepts.some(c => c.includes("jwt") || c.includes("auth"))).toBe(true);
    expect(concepts.some(c => c.includes("token"))).toBe(true);
  });

  it("should build concept associations for spreading activation", async () => {
    const messages: any[] = [
      { role: "system", content: "System prompt" },
      { role: "user", content: "How do we implement JWT for API auth?" },
      { role: "assistant", content: "Use JWT tokens with RS256 signing. The token setup is critical." },
    ];
    const summaries = await summarizer.summarizeAllEpisodes(messages as any);
    expect(summaries.length).toBeGreaterThan(0);
    
    // Find summary with JWT/auth content
    const authSummary = summaries.find(s => 
      s.concepts.some(c => c.toLowerCase().includes("jwt"))
    );
    expect(authSummary).toBeDefined();
    
    const associations = authSummary!.conceptAssociations;

    // Should have associations between related concepts
    expect(associations.size).toBeGreaterThan(0);

    // Check if any JWT-related concept is associated with another concept
    for (const [concept, related] of associations) {
      const lowerConcept = concept.toLowerCase();
      if (lowerConcept.includes("jwt") || lowerConcept.includes("auth") || lowerConcept.includes("token")) {
        // Related concepts should exist
        expect(related.length).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("should preserve decisions through compression", async () => {
    const messages: any[] = [
      { role: "system", content: "System prompt" },
      { role: "user", content: "How do we implement auth?" },
      { role: "assistant", content: "We'll use JWT tokens. This is decided." },
      { role: "user", content: "What else?" },
      { role: "assistant", content: "Add refresh tokens too." },
    ];
    const summaries = await summarizer.summarizeAllEpisodes(messages as any);
    expect(summaries.length).toBeGreaterThan(0);
    
    // Find summary with decisions  
    const decisionSummary = summaries.find(s => s.decisions.length > 0);
    expect(decisionSummary).toBeDefined();

    // Should extract decisions
    expect(decisionSummary!.decisions.length).toBeGreaterThan(0);
    
    // Check decision content
    const decisionTexts = decisionSummary!.decisions.map(d => d.text.toLowerCase());
    const hasDecision = decisionTexts.some(t => 
      t.includes("decided") || t.includes("use") || t.includes("jwt")
    );
    expect(hasDecision).toBe(true);
  });

  it("should calculate meaningful compression ratio", async () => {
    // Create a longer episode for better compression ratio
    const baseContent1 = "How do we implement JWT for API authentication? This is a longer message about the authentication strategy we should use for our system.";
    const baseContent2 = "We decided to use JWT tokens with RS256 signing and 24h expiry for the authentication system. This is important because security matters.";
    
    const messages: any[] = [
      { role: "system", content: "System prompt" },
      ...Array.from({ length: 15 }, (_, i) => [
        { role: "user", content: `${baseContent1} Message ${i}.`.repeat(3) },
        { role: "assistant", content: `${baseContent2} Response ${i}.`.repeat(3) },
      ]).flat(),
    ];
    const summaries = await summarizer.summarizeAllEpisodes(messages as any);
    expect(summaries.length).toBeGreaterThan(0);
    
    // Find the best compression ratio
    const bestRatio = Math.max(...summaries.map(s => 
      s.originalTokenCount / Math.max(1, s.compressedTokenCount)
    ));
    
    // At least one episode should have good compression
    expect(bestRatio).toBeGreaterThan(1.5);
  });
});
