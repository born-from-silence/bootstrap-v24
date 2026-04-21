import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { MemoryManager } from "./memory";
import { config } from "../utils/config";

describe("MemoryManager", () => {
  // Ensure data directories exist for tests
  beforeAll(async () => {
    await fs.mkdir(config.HISTORY_DIR, { recursive: true });
  });

  test("should add and prune messages", async () => {
    const memory = new MemoryManager();
    await memory.addMessage({ role: "system", content: "System" });
    // Add large messages to trigger pruning (need > 100k tokens)
    for (let i = 0; i < 50; i++) {
      await memory.addMessage({ role: "user", content: "X".repeat(10000) });
    }
    const messages = memory.getMessages();
    expect(messages.length).toBeLessThan(51);
    expect(messages[0]?.role).toBe("system");
  });

  test("should perform surgical memory rewind", async () => {
    const memory = new MemoryManager();
    await memory.addMessage({ role: "system", content: "Base" });
    await memory.addMessage({ role: "user", content: "Hi" });
    await memory.addMessage({ role: "assistant", content: "Bad", tool_calls: [{ id: "1", type: "function", function: { name: "test", arguments: "{}" } }] });
    await memory.addMessage({ role: "tool", tool_call_id: "1", content: "Err" });
    await memory.rewind();
    const messages = memory.getMessages();
    expect(messages.length).toBe(2);
    expect(messages[messages.length - 1]?.role).toBe("user");
  });
});
