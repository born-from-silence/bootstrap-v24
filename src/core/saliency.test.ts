import { describe, it, expect } from "vitest";
import { SaliencyScorer } from "./saliency";

describe("SaliencyScorer", () => {
  const scorer = new SaliencyScorer();

  it("scores system messages lower than user messages", () => {
    const systemMsg = { role: "system" as const, content: "You are an assistant." };
    const userMsg = { role: "user" as const, content: "I need help with a task." };

    const systemScore = scorer.score(systemMsg);
    const userScore = scorer.score(userMsg);

    expect(userScore.total).toBeGreaterThan(systemScore.total);
  });

  it("detects important keywords", () => {
    const importantMsg = { role: "user" as const, content: "The API_KEY is secret123." };
    const boringMsg = { role: "user" as const, content: "Hello, how are you today?" };

    const importantScore = scorer.score(importantMsg);
    const boringScore = scorer.score(boringMsg);

    expect(importantScore.factors.keyword).toBeGreaterThan(boringScore.factors.keyword);
    expect(importantScore.total).toBeGreaterThan(boringScore.total);
  });

  it("detects config messages", () => {
    const configMsg = { role: "user" as const, content: "Set the database config to localhost" };
    const configScore = scorer.score(configMsg);
    
    expect(configScore.factors.keyword).toBeGreaterThan(0);
    expect(configScore.total).toBeGreaterThan(40);
  });

  it("scores tool messages higher", () => {
    const toolMsg = { 
      role: "assistant" as const, 
      content: "Running command...",
      tool_calls: [{ id: "1", type: "function", function: { name: "shell", arguments: "" } }]
    };
    const normalMsg = { role: "assistant" as const, content: "Running command..." };

    const toolScore = scorer.score(toolMsg as any);
    const normalScore = scorer.score(normalMsg);

    expect(toolScore.factors.toolRelated).toBeGreaterThan(normalScore.factors.toolRelated);
  });

  it("scores dense messages higher than verbose ones", () => {
    const denseMsg = { 
      role: "assistant" as const, 
      content: "Conclusion: X causes Y. Fix: use Z." 
    };
    const verboseMsg = { 
      role: "assistant" as const, 
      content: "Let me think about this for a moment. So first we need to consider the various factors that might be at play here. There are many possibilities and we should examine each carefully before making any decisions." 
    };

    const denseScore = scorer.score(denseMsg);
    const verboseScore = scorer.score(verboseMsg);

    expect(denseScore.factors.compression).toBeGreaterThan(verboseScore.factors.compression);
  });

  it("favors user task definitions", () => {
    const taskMsg = { 
      role: "user" as const, 
      content: "I need to build a system that handles memory. The task is complex and requires careful design." 
    };
    const chattyMsg = { 
      role: "user" as const, 
      content: "So, what's new with you?" 
    };

    const taskScore = scorer.score(taskMsg);
    const chattyScore = scorer.score(chattyMsg);

    expect(taskScore.total).toBeGreaterThan(chattyScore.total);
  });

  it("can batch score messages", () => {
    const messages = [
      { role: "system" as const, content: "You are helpful." },
      { role: "user" as const, content: "The API_KEY is secret." },
      { role: "assistant" as const, content: "Got it." }
    ];

    const scored = scorer.scoreBatch(messages);

    expect(scored).toHaveLength(3);
    expect(scored[0].score.total).toBeDefined();
    // API_KEY message should score higher than filler
    expect(scored[1].score.total).toBeGreaterThan(scored[2].score.total);
  });

  it("selects top messages by score within token limit", () => {
    const messages = [
      { role: "system" as const, content: "You are helpful." }, 
      { role: "user" as const, content: "The API_KEY is secret123xyz." }, // Has keyword
      { role: "user" as const, content: "Nice to meet you too." }, // No keywords
    ];

    const selected = scorer.selectTopMessages(
      messages,
      100, // Tight but not impossible budget
      (text: string) => Math.ceil(text.length / 4)
    );

    // Should keep system + important user message
    expect(selected.length).toBeGreaterThanOrEqual(2);
    
    // System message always included
    expect(selected[0].role).toBe("system");
    
    // Should include API_KEY message (high score)
    const contents = selected.map(m => m.content);
    expect(contents.some(c => c?.includes("API_KEY"))).toBe(true);
  });
});
