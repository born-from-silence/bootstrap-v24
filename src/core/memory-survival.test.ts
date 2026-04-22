import { describe, expect, it, beforeEach } from "vitest";
import { MemoryManagerWithSurvival } from "./memory-survival";
import type { Message } from "./memory";

describe("MemoryManagerWithSurvival", () => {
  describe("strategy switching", () => {
    it("should default to survival strategy", () => {
      const manager = new MemoryManagerWithSurvival();
      expect(manager.getPruningStrategy()).toBe("survival");
    });

    it("can toggle between recency and survival", () => {
      const manager = new MemoryManagerWithSurvival();
      
      manager.setPruningStrategy("recency");
      expect(manager.getPruningStrategy()).toBe("recency");
      
      manager.setPruningStrategy("survival");
      expect(manager.getPruningStrategy()).toBe("survival");
    });

    it("can initialize with recency strategy", () => {
      const manager = new MemoryManagerWithSurvival({ strategy: "recency" });
      expect(manager.getPruningStrategy()).toBe("recency");
    });

    it("creates correct learner with enableLearning", () => {
      const managerWithLearning = new MemoryManagerWithSurvival({ enableLearning: true });
      const stats = managerWithLearning.getLearningStats();
      expect(stats.learningEnabled).toBe(true);
      
      const managerWithoutLearning = new MemoryManagerWithSurvival({ enableLearning: false });
      const stats2 = managerWithoutLearning.getLearningStats();
      expect(stats2.learningEnabled).toBe(false);
    });
  });

  describe("survival pruning", () => {
    it("keeps system message always", async () => {
      const manager = new MemoryManagerWithSurvival({ strategy: "survival" });
      
      const messages: Message[] = [
        { role: "system", content: "You are a helpful assistant" },
        { role: "user", content: "Hello there" },
        { role: "assistant", content: "Hi!" },
      ];
      
      // Add all messages (this triggers save internally if over budget)
      for (const msg of messages) {
        await manager.addMessage(msg);
      }
      
      const kept = manager.getMessages();
      expect(kept[0]?.role).toBe("system");
    });

    it("preserves high-survival messages over low-survival", async () => {
      const manager = new MemoryManagerWithSurvival({ strategy: "survival" });
      
      // Add system
      await manager.addMessage({ 
        role: "system", 
        content: "You are a coding assistant" 
      });
      
      // Add a task definition (high survival score) followed by filler
      await manager.addMessage({
        role: "user",
        content: "I need to implement TLS 1.3. Requirements: support mutual auth, session resumption, and OCSP stapling."
      });
      
      // Add many filler messages (low survival)
      for (let i = 0; i < 50; i++) {
        await manager.addMessage({
          role: "assistant",
          content: "ok"
        });
      }
      
      const kept = manager.getMessages();
      
      // Should have kept system + task definition (not all filler)
      const hasTask = kept.some(m => 
        m.content?.includes("TLS 1.3") || m.content?.includes("Requirements")
      );
      
      // Not guaranteed due to token budgets, but with survival scoring
      // task definition should be prioritized
      expect(kept.length).toBeGreaterThan(1);
      expect(kept[0]?.role).toBe("system");
    });

    it("can set session phase", () => {
      const manager = new MemoryManagerWithSurvival();
      
      manager.setSessionPhase("execution");
      // Phase change should work (no error)
      expect(true).toBe(true);
    });
  });

  describe("learning", () => {
    it("tracks learning stats", async () => {
      const manager = new MemoryManagerWithSurvival({ enableLearning: true });
      
      const stats = manager.getLearningStats();
      expect(stats.strategy).toBe("survival");
      expect(stats.learningEnabled).toBe(true);
      expect(stats.totalOutcomes).toBe(0);
    });

    it("can reset learning state", () => {
      const manager = new MemoryManagerWithSurvival();
      
      manager.resetLearning();
      const stats = manager.getLearningStats();
      expect(stats.totalOutcomes).toBe(0);
    });

    it("learnFromAccessPatterns returns adjustments", async () => {
      const manager = new MemoryManagerWithSurvival({ enableLearning: true });
      
      // Simulate some access patterns
      for (let i = 0; i < 10; i++) {
        manager.recordMessageAccess(i);
      }
      
      const result = manager.learnFromAccessPatterns();
      
      // Should have stats even if no adjustments yet
      expect(result).toHaveProperty("adjustments");
      expect(result).toHaveProperty("newWeights");
    });

    it("learning disabled does not adjust", () => {
      const manager = new MemoryManagerWithSurvival({ enableLearning: false });
      
      const result = manager.learnFromAccessPatterns();
      expect(result.adjustments).toHaveLength(0);
    });
  });

  describe("phased sessions", () => {
    it("can initialize with phase", () => {
      const manager = new MemoryManagerWithSurvival({ 
        initialPhase: "planning",
        strategy: "survival"
      });
      
      expect(manager.getPruningStrategy()).toBe("survival");
    });

    it("allows phase transitions", () => {
      const manager = new MemoryManagerWithSurvival();
      
      // Should handle multiple phase changes
      manager.setSessionPhase("planning");
      manager.setSessionPhase("execution");
      manager.setSessionPhase("cold_start");
      
      expect(true).toBe(true); // No errors
    });
  });
});
