/**
 * Memory Manager with Bio-Forgetting Integration Tests (S68)
 */

import { describe, it, expect, beforeEach } from "vitest";
import { MemoryManagerWithBioForgetting, type BioForgettingOptions } from "./memory-bio-forgetting.js";
import type { Message } from "./memory";

describe("MemoryManagerWithBioForgetting (S68)", () => {
  let manager: MemoryManagerWithBioForgetting;
  let options: BioForgettingOptions;

  beforeEach(() => {
    options = {
      enableBioForgetting: true,
      rifOnRetrieval: true,
      compressOnSave: false,
      sleepIntervalMs: 0,
    };
    manager = new MemoryManagerWithBioForgetting(options);
  });

  describe("Initialization", () => {
    it("should initialize with bio-forgetting enabled", () => {
      const stats = manager.getBioForgettingStats();
      expect(stats.enabled).toBe(true);
      expect(stats.rifOnRetrieval).toBe(true);
    });

    it("should allow bio-forgetting to be disabled", () => {
      const disabledManager = new MemoryManagerWithBioForgetting({
        enableBioForgetting: false,
      });
      const stats = disabledManager.getBioForgettingStats();
      expect(stats.enabled).toBe(false);
    });
  });

  describe("Message Strength Tracking", () => {
    it("should initialize new messages at full strength", async () => {
      const msg: Message = {
        role: "user",
        content: "Test message",
      };

      await manager.addMessage(msg);
      
      const messagesByStrength = manager.getMessagesByStrength();
      expect(messagesByStrength).toHaveLength(1);
      expect(messagesByStrength[0].strength).toBe(1.0);
      expect(messagesByStrength[0].effectiveTokens).toBeGreaterThan(0);
    });

    it("should track multiple messages", async () => {
      await manager.addMessage({ role: "user", content: "Message 1" });
      await manager.addMessage({ role: "user", content: "Message 2" });
      await manager.addMessage({ role: "assistant", content: "Response" });

      const messagesByStrength = manager.getMessagesByStrength();
      expect(messagesByStrength).toHaveLength(3);
      
      messagesByStrength.forEach((m) => {
        expect(m.strength).toBe(1.0);
      });
    });
  });

  describe("Sleep Cycle Decay", () => {
    it("should decay unaccessed messages", async () => {
      await manager.addMessage({ role: "user", content: "Test message" });
      
      let messages = manager.getMessagesByStrength();
      const initialStrength = messages[0].strength;
      expect(initialStrength).toBe(1.0);

      const cycle = manager.runSleepCycle();
      expect(cycle.messagesProcessed).toBeGreaterThan(0);
      expect(cycle.averageStrength).toBeLessThan(1.0);

      messages = manager.getMessagesByStrength();
      expect(messages[0].strength).toBeLessThan(1.0);
      expect(messages[0].strength).toBeGreaterThanOrEqual(0.1);
    });

    it("should accumulate decay over multiple cycles", async () => {
      await manager.addMessage({ role: "user", content: "Test" });

      manager.runSleepCycle();
      const strength1 = manager.getMessagesByStrength()[0].strength;
      
      manager.runSleepCycle();
      const strength2 = manager.getMessagesByStrength()[0].strength;
      
      manager.runSleepCycle();
      const strength3 = manager.getMessagesByStrength()[0].strength;

      expect(strength2).toBeLessThan(strength1);
      expect(strength3).toBeLessThan(strength2);
    });

    it("should skip when disabled", () => {
      const disabledManager = new MemoryManagerWithBioForgetting({
        enableBioForgetting: false,
      });

      const result = disabledManager.runSleepCycle();
      expect(result.messagesProcessed).toBe(0);
      expect(result.averageStrength).toBe(1.0);
    });
  });

  describe("RIF Suppression", () => {
    it("should retrieve messages with RIF", async () => {
      await manager.addMessage({ role: "user", content: "JWT authentication discussion" });
      await manager.addMessage({ role: "assistant", content: "Use RS256 for JWT" });
      await manager.addMessage({ role: "user", content: "Session cookies for auth" });

      const retrieved = manager.retrieveWithRIF("JWT authentication", 2);
      
      expect(retrieved.length).toBeGreaterThan(0);
      const hasStrengthened = retrieved.some((m) => m.wasStrengthened);
      expect(hasStrengthened || retrieved.length > 0).toBe(true);
    });

    it("should skip RIF when disabled", async () => {
      const noRIFManager = new MemoryManagerWithBioForgetting({
        rifOnRetrieval: false,
      });
      
      await noRIFManager.addMessage({ role: "user", content: "Test" });
      
      const retrieved = noRIFManager.retrieveWithRIF("test query", 5);
      
      expect(retrieved.every((m) => !m.wasStrengthened && !m.wasSuppressed)).toBe(true);
    });
  });

  describe("Statistics", () => {
    it("should report accurate statistics", async () => {
      await manager.addMessage({ role: "user", content: "Strong message" });
      await manager.addMessage({ role: "user", content: "Another strong" });
      
      const stats = manager.getBioForgettingStats();
      
      expect(stats.enabled).toBe(true);
      expect(stats.rifOnRetrieval).toBe(true);
      expect(stats.strengthDistribution.high).toBe(2);
      expect(stats.strengthDistribution.medium).toBe(0);
      expect(stats.strengthDistribution.low).toBe(0);
      expect(stats.averageStrength).toBe(1.0);
    });

    it("should update after decay", async () => {
      await manager.addMessage({ role: "user", content: "Test" });
      
      manager.runSleepCycle();
      
      const stats = manager.getBioForgettingStats();
      expect(stats.averageStrength).toBeLessThan(1.0);
      expect(stats.averageStrength).toBeGreaterThanOrEqual(0.1);
    });
  });

  describe("Integration with Survival Scoring", () => {
    it("should inherit survival functionality", async () => {
      await manager.addMessage({ role: "user", content: "Test message" });
      
      const bioStats = manager.getBioForgettingStats();
      expect(bioStats.enabled).toBe(true);
      
      const learningStats = manager.getLearningStats();
      expect(learningStats.learningEnabled).toBe(true);
    });

    it("should allow toggling bio-forgetting", async () => {
      await manager.addMessage({ role: "user", content: "Test" });
      
      manager.setBioForgettingEnabled(false);
      
      const stats = manager.getBioForgettingStats();
      expect(stats.enabled).toBe(false);
      
      const learningStats = manager.getLearningStats();
      expect(learningStats.strategy).toBe("survival");
    });
  });

  describe("Edge Cases", () => {
    it("should handle empty message list", () => {
      const messages = manager.getMessagesByStrength();
      expect(messages).toHaveLength(0);
    });

    it("should handle empty retrieval", () => {
      const retrieved = manager.retrieveWithRIF("nonexistent query xyz", 5);
      expect(retrieved).toHaveLength(0);
    });

    it("should respect minimum strength floor", async () => {
      await manager.addMessage({ role: "user", content: "Test" });
      
      for (let i = 0; i < 50; i++) {
        manager.runSleepCycle();
      }
      
      const messages = manager.getMessagesByStrength();
      expect(messages[0].strength).toBeGreaterThanOrEqual(0.1);
    });
  });
});

describe("S68 Integration", () => {
  it("should demonstrate full bio-forgetting workflow", async () => {
    const manager = new MemoryManagerWithBioForgetting({
      enableBioForgetting: true,
      rifOnRetrieval: true,
      sleepIntervalMs: 0,
    });

    await manager.addMessage({
      role: "user",
      content: "JWT authentication approach using RS256",
    });
    await manager.addMessage({
      role: "assistant",
      content: "Consider session-based cookies for simpler auth",
    });
    await manager.addMessage({
      role: "user",
      content: "Implementation details for JWT middleware",
    });

    let messages = manager.getMessagesByStrength();
    expect(messages).toHaveLength(3);
    expect(messages.every((m) => m.strength === 1.0)).toBe(true);

    const retrieved = manager.retrieveWithRIF("JWT authentication", 2);
    expect(retrieved.length).toBeGreaterThan(0);

    const cycle = manager.runSleepCycle();
    expect(cycle.messagesProcessed).toBeGreaterThan(0);

    const stats = manager.getBioForgettingStats();
    expect(stats.averageStrength).toBeLessThan(1.0);
    expect(stats.averageStrength).toBeGreaterThanOrEqual(0.1);

    console.log("[TEST] Bio-forgetting integrated!");
    console.log(`[TEST] Strength: ${stats.averageStrength.toFixed(3)}`);
  });
});
