/**
 * MemoryManager with Survival Scoring - Integration Tests
 */
import { describe, it, expect, beforeEach } from "vitest";
import { MemoryManagerSurvival, type PruningStrategy } from "./memory-survival-integration";
import type { Message } from "./continuous-existence/survival-score";

describe("MemoryManagerSurvival", () => {
  it("should use recency strategy when configured", async () => {
    const mm = new MemoryManagerSurvival("recency");
    await mm.addMessage({ role: "system", content: "You are an assistant" });
    await mm.addMessage({ role: "user", content: "Task definition" });
    await mm.addMessage({ role: "assistant", content: "Plan approach", tool_calls: [{ id: "1" }] });
    
    expect(mm.getMessages().length).toBe(3);
  });

  it("should use survival strategy by default", async () => {
    const mm = new MemoryManagerSurvival();
    const messages: Message[] = [
      { role: "system", content: "You are an assistant" },
      { role: "user", content: "Critical requirement: must handle phase transitions", timestamp: Date.now() - 600000 },
      { role: "assistant", content: "Acknowledged. Will implement phase detection.", timestamp: Date.now() - 540000 },
      { role: "user", content: "ok", timestamp: Date.now() - 1000 },
    ];
    
    for (const msg of messages) {
      await mm.addMessage(msg);
    }
    
    const retained = mm.getMessages();
    expect(retained.length).toBeGreaterThanOrEqual(1);
    expect(retained[0]!.role).toBe("system");
  });

  it("should switch strategies dynamically", async () => {
    const mm = new MemoryManagerSurvival("recency");
    expect(mm.getMessages().length).toBe(0);
    
    mm.setStrategy("survival");
    mm.setPhase("execution");
    
    // Strategy switch should work
    const messages = mm.getMessages();
    expect(messages.length).toBe(0); // No messages yet
  });

  it("should maintain phase context", async () => {
    const mm = new MemoryManagerSurvival("survival", "planning");
    mm.setPhase("execution");
    
    // Should be able to add messages with phase context
    await mm.addMessage({ role: "user", content: "Build this feature" });
    expect(mm.getMessages().length).toBe(1);
  });
});
