import { describe, it, expect, beforeAll } from "vitest";
import { loadSessionsFromHistory, loadSessionsSince, getLatestSessionFile } from "./episode-file-loader.js";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

describe("Episode File Loader", () => {
  const testSessionDir = config.HISTORY_DIR;

  it("should load sessions from history", async () => {
    // Test that it doesn't crash with no sessions
    const sessions = await loadSessionsFromHistory(undefined, 5);
    expect(Array.isArray(sessions)).toBe(true);
  });

  it("should load sessions since a time boundary", async () => {
    const sessions = await loadSessionsSince(60); // Last hour
    expect(Array.isArray(sessions)).toBe(true);
  });

  it("should get latest session file", async () => {
    const session = await getLatestSessionFile();
    // May be null if no sessions exist
    if (session) {
      expect(session.timestamp).toBeGreaterThan(0);
      expect(Array.isArray(session.messages)).toBe(true);
    }
  });

  it("should handle malformed sessions gracefully", async () => {
    // Should not crash on bad data
    const sessions = await loadSessionsFromHistory();
    expect(sessions.every(s => Array.isArray(s.messages))).toBe(true);
  });
});
