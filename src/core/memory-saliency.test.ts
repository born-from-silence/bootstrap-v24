import { describe, it, expect } from "vitest";
import { SaliencyMemoryManager, createMemoryManager } from "./memory-saliency";
import { MemoryManager } from "./memory";

describe("SaliencyMemoryManager", () => {
  describe("strategy switching", () => {
    it("can toggle between recency and saliency", () => {
      const manager = new SaliencyMemoryManager();
      
      expect(manager.getMessageScores()).toHaveLength(0);
      
      manager.setPruningStrategy("saliency");
      // Cannot verify internal state directly, but test doesn't throw
      
      manager.setPruningStrategy("recency");
      // Back to recency
    });

    it("creates correct manager types", () => {
      const recencyManager = createMemoryManager("recency");
      const saliencyManager = createMemoryManager("saliency");
      
      // recency returns regular MemoryManager
      expect(recencyManager).toBeInstanceOf(MemoryManager);
      expect(recencyManager).not.toBeInstanceOf(SaliencyMemoryManager);
      
      // saliency returns SaliencyMemoryManager
      expect(saliencyManager).toBeInstanceOf(SaliencyMemoryManager);
    });
  });

  describe("message scoring", () => {
    it("scores messages on add", async () => {
      const manager = new SaliencyMemoryManager();
      
      await manager.addMessage({
        role: "user",
        content: "The API_KEY is secret123. Set budget to $50000."
      });
      
      await manager.addMessage({
        role: "assistant",
        content: "Got it."
      });
      
      const scores = manager.getMessageScores();
      expect(scores).toHaveLength(2);
      
      // First message has keywords, should score higher
      const score1 = scores[0].score;
      expect(score1).toBeGreaterThan(50);
    });

    it("preserves high-score messages", async () => {
      const manager = new SaliencyMemoryManager({ useSaliency: true });
      
      // Add critical message
      await manager.addMessage({
        role: "user",
        content: "The API_KEY is sk-abc123. This is critical."
      });
      
      // Add many filler messages
      for (let i = 0; i < 20; i++) {
        await manager.addMessage({
          role: "user",
          content: "How's the weather today? Just chatting."
        });
        await manager.addMessage({
          role: "assistant",
          content: "I don't have access to weather data."
        });
      }
      
      // Should have 41 messages (user + 20*2)
      const messages = manager.getMessages();
      expect(messages.length).toBeGreaterThan(40);
      
      // Preview what saliency pruning would keep
      const kept = manager.previewSaliencyPruning();
      const content = kept.map(m => m.content).join(" ");
      
      // Should preserve API_KEY message
      expect(content).toContain("API_KEY");
      expect(content).toContain("sk-abc123");
    });
  });

  describe("saliency preservation", () => {
    it("keeps important messages over filler", async () => {
      const manager = new SaliencyMemoryManager({ useSaliency: true });
      
      // Mix of important and filler
      const messages = [
        { role: "system" as const, content: "You are helpful." },
        { role: "user" as const, content: "Budget is $50000 and deadline Dec 15." },
        { role: "assistant" as const, content: "I understand." },
        { role: "user" as const, content: "Tell me about the project." },
        { role: "assistant" as const, content: "The project involves several steps." },
        { role: "user" as const, content: "Can we discuss the API_KEY and config?" },
        { role: "assistant" as const, content: "What would you like to know?" },
        { role: "user" as const, content: "That's all." },
      ];
      
      for (const msg of messages) {
        await manager.addMessage(msg);
      }
      
      const kept = manager.previewSaliencyPruning();
      const content = kept.map(m => m.content).join(" ");
      
      // Should have key messages
      expect(content).toContain("$50000");
      expect(content).toContain("API_KEY");
    });
  });
});
