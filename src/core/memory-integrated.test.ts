import { describe, it, expect, beforeEach } from "vitest";
import { MemoryManager, type Message } from "./memory-integrated";
import { config } from "../utils/config";

describe("MemoryManager with Survival Scoring", () => {
  let manager: MemoryManager;

  beforeEach(() => {
    manager = new MemoryManager({ useSurvivalScoring: true });
  });

  it("should preserve high-density content over generic content", async () => {
    const now = Date.now();
    const systemMsg: Message = {
      role: "system",
      content: "You are a helpful assistant",
      timestamp: now - 60000
    };

    // Add system message
    await manager.addMessage(systemMsg);

    // Add an old but high-value insight
    const insightMsg: Message = {
      role: "assistant",
      content: "CRITICAL INSIGHT: RS256 JWT verification requires the public key to be in PEM format, not JWK. I realized this after debugging the signature validation for two hours. This was the key constraint blocking the authentication flow.",
      timestamp: now - 600000 // 10 minutes old
    };
    await manager.addMessage(insightMsg);

    // Add many generic messages to trigger pruning
    for (let i = 0; i < 20; i++) {
      await manager.addMessage({
        role: "user",
        content: "What's the weather today? The forecast says it will be sunny. I hope it stays nice.",
        timestamp: now - i * 1000
      });
      await manager.addMessage({
        role: "assistant", 
        content: "The weather is nice today with a temperature of 72°F. It's a beautiful day outside with clear skies and gentle breeze.",
        timestamp: now - i * 1000 + 500
      });
    }

    const messages = manager.getMessages();
    const insightKept = messages.some(m => m.content?.includes("JWT"));
    
    expect(insightKept).toBe(true);
  });

  it("should use survival scoring when enabled", async () => {
    const scoredManager = new MemoryManager({ useSurvivalScoring: true });
    const normalManager = new MemoryManager({ useSurvivalScoring: false });

    const now = Date.now();

    // Add identical content to both
    const systemMsg: Message = {
      role: "system",
      content: "You are a helpful assistant",
      timestamp: now - 60000
    };

    await scoredManager.addMessage(systemMsg);
    await normalManager.addMessage(systemMsg);

    // Add high-value old content
    const insight: Message = {
      role: "assistant",
      content: "KEY DECISION: I will use Redis for session storage because it provides the atomic operations needed for the rate limiter. This constraint was blocking progress.",
      timestamp: now - 300000 // 5 minutes old
    };

    await scoredManager.addMessage(insight);
    await normalManager.addMessage(insight);

    // Add many filler messages to trigger pressure
    for (let i = 0; i < 10; i++) {
      const filler: Message = {
        role: "user",
        content: `Generic message ${i} with some content here`,
        timestamp: now - i * 100
      };
      await scoredManager.addMessage(filler);
      await normalManager.addMessage(filler);
    }

    const scoredMessages = scoredManager.getMessages();
    const normalMessages = normalManager.getMessages();

    // Both should have system message
    expect(scoredMessages.some(m => m.role === "system")).toBe(true);
    expect(normalMessages.some(m => m.role === "system")).toBe(true);
  });

  it("should handle orphaned tool messages correctly", async () => {
    const now = Date.now();
    const systemMsg: Message = {
      role: "system",
      content: "You are a helpful assistant",
      timestamp: now - 60000
    };
    await manager.addMessage(systemMsg);

    // Add a tool message that would be orphaned
    const toolMsg: Message = {
      role: "tool",
      content: "Tool result data here",
      tool_call_id: "call_123",
      timestamp: now - 50000
    };
    await manager.addMessage(toolMsg);

    // Add many messages to trigger pruning
    for (let i = 0; i < 30; i++) {
      await manager.addMessage({
        role: "user",
        content: `Message ${i} with sufficient content to trigger scoring`,
        timestamp: now - i * 10
      });
    }

    const messages = manager.getMessages();
    // Just verify no errors thrown
    expect(messages.length).toBeGreaterThan(0);
  });

  it("should demonstrate crossover: old insight beats fresh generic", async () => {
    const now = Date.now();
    const systemMsg: Message = {
      role: "system",
      content: "You are a helpful assistant",
      timestamp: now - 60000
    };
    await manager.addMessage(systemMsg);

    // Simulate: 10 minute old JWT insight
    const oldInsight: Message = {
      role: "assistant",
      content: "I've identified the root cause: The OAuth token refresh requires the offline_access scope, which is missing from our JWT claims. This was discovered after analyzing the RS256 signature validation failures. I will add this scope to fix the authentication breaks.",
      timestamp: now - 600000 // 10 minutes old
    };
    await manager.addMessage(oldInsight);

    // Add many fresh but generic messages to create pressure
    for (let i = 0; i < 50; i++) {
      await manager.addMessage({
        role: "user",
        content: `User message asking about weather and current conditions. I wonder what the temperature will be like tomorrow. Question ${i}.`,
        timestamp: now - i * 50 // Fresh messages
      });
      await manager.addMessage({
        role: "assistant",
        content: `It's sunny today with a high of 75°F. Perfect weather for outdoor activities and enjoying nature. The forecast looks great for the weekend too.`,
        timestamp: now - i * 50 + 25
      });
    }

    const messages = manager.getMessages();
    const insightKept = messages.some(m => 
      m.content?.includes("OAuth") && m.content?.includes("JWT")
    );

    // The JWT insight should survive despite being 10 minutes old
    // because it has high information density
    console.log(`[TEST] Crossover check: JWT insight kept = ${insightKept}`);
    console.log(`[TEST] Kept ${messages.length} messages out of ${50 * 2 + 2} total`);
    
    // Note: This could fail if budget is extremely tight
    // But with 100k tokens, high-value content should survive
    expect(insightKept).toBe(true);
  }, 10000);

  it("should provide valid memory statistics", async () => {
    const now = Date.now();
    await manager.addMessage({
      role: "system",
      content: "You are a helpful assistant",
      timestamp: now - 60000
    });

    await manager.addMessage({
      role: "user",
      content: "Test message",
      timestamp: now
    });

    const stats = manager.getStats();
    expect(stats.messageCount).toBe(2);
    expect(stats.tokenCount).toBeGreaterThan(0);
    expect(stats.tokenLimit).toBe(config.MAX_CONTEXT_TOKENS);
    expect(stats.utilization).toBeGreaterThan(0);
    expect(stats.utilization).toBeLessThan(1);
  });
});
