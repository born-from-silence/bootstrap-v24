import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";
import {
  discoverSessionFiles,
  loadSessionMessages,
  loadAndSummarizeEpisodes,
  type LoadOptions,
  type EpisodeSummary,
  type LoadResult,
  type Message,
} from "./episode-file-loader.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Mock EpisodeSummarizer for testing
class MockEpisodeSummarizer {
  async summarizeAllEpisodes(messages: Message[]): Promise<EpisodeSummary[]> {
    if (messages.length === 0) return [];
    
    return [{
      episodeId: "episode-1",
      topic: "Test Episode",
      timestamp: Date.now(),
      duration: 0,
      decisions: [],
      constraints: [],
      insights: [],
      concepts: ["test"],
      conceptAssociations: new Map(),
      messageCount: messages.length,
      compressedTokenCount: 50,
      originalTokenCount: messages.length * 50,
      conceptRelations: new Map(),
      averageConfidence: 0.5,
    }];
  }
}

// Setup test directory
const TEST_HISTORY_DIR = path.join(process.env["HOME"] || "/home/v24b", "data", "history", "test-sessions");

describe("Episode File Loader", () => {
  beforeAll(async () => {
    // Clean up and create test directory
    try {
      await fs.rm(TEST_HISTORY_DIR, { recursive: true, force: true });
    } catch { /* ignore */ }
    await fs.mkdir(TEST_HISTORY_DIR, { recursive: true });
    
    // Create test session files - sorted by timestamp for easier understanding
    const session1 = [{ role: "user", content: "Hello", timestamp: 1776900000001 }, { role: "assistant", content: "Hi", timestamp: 1776900000002 }];
    const session2 = [{ role: "user", content: "How are you?", timestamp: 1776900001001 }];
    const session3 = [{ role: "user", content: "Third session", timestamp: 1776900002001 }];
    
    await fs.writeFile(
      path.join(TEST_HISTORY_DIR, "session_1776900000000.json"),
      JSON.stringify(session1)
    );
    await fs.writeFile(
      path.join(TEST_HISTORY_DIR, "session_1776900001000.json"),
      JSON.stringify(session2)
    );
    await fs.writeFile(
      path.join(TEST_HISTORY_DIR, "session_1776900002000.json"),
      "invalid json"
    );
    await fs.writeFile(
      path.join(TEST_HISTORY_DIR, "session_1776900003000.json"),
      JSON.stringify(session3)
    );
    await fs.writeFile(
      path.join(TEST_HISTORY_DIR, "session_1776900004000.json"),
      "" // Empty file
    );
    await fs.writeFile(
      path.join(TEST_HISTORY_DIR, "not_a_session.json"),
      JSON.stringify({ role: "user", content: "wrong format" })
    );
  });

  afterAll(async () => {
    // Cleanup
    try {
      await fs.rm(TEST_HISTORY_DIR, { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  describe("discoverSessionFiles", () => {
    it("should discover session files with correct pattern", async () => {
      const { filePaths, stats } = await discoverSessionFiles({
        historyDir: TEST_HISTORY_DIR,
      });

      // 6 files: 5 session_*.json + 1 not_a_session.json
      expect(stats.total).toBe(6);
      // 5 files match session_*.json pattern
      expect(stats.filtered).toBe(5);
      expect(filePaths.length).toBe(5);
      expect(filePaths.every(p => p.includes("session_"))).toBe(true);
    });

    it("should filter by time range", async () => {
      const { filePaths, stats } = await discoverSessionFiles({
        historyDir: TEST_HISTORY_DIR,
        since: 1776900000500, // After first session start
        until: 1776900003000, // Up to and including session_1776900003000
      });

      // Should get sessions_1776900001000, session_1776900002000 and session_1776900003000
      expect(stats.filtered).toBe(3);
      expect(filePaths.length).toBe(3);
      expect(filePaths.some(p => p.includes("1776900001000"))).toBe(true);
      expect(filePaths.some(p => p.includes("1776900003000"))).toBe(true);
    });

    it("should limit to N most recent files", async () => {
      const { filePaths, stats } = await discoverSessionFiles({
        historyDir: TEST_HISTORY_DIR,
        limit: 1,
      });

      expect(stats.filtered).toBe(1);
      // Should be sorted by timestamp descending (newest first)
      expect(filePaths[0]).toContain("1776900004000"); // Most recent
    });

    it("should handle empty directory", async () => {
      const emptyDir = path.join(TEST_HISTORY_DIR, "empty");
      await fs.mkdir(emptyDir, { recursive: true });
      
      const { filePaths, stats } = await discoverSessionFiles({
        historyDir: emptyDir,
      });

      expect(stats.total).toBe(0);
      expect(filePaths.length).toBe(0);
    });
  });

  describe("loadSessionMessages", () => {
    it("should load and parse session messages", async () => {
      const filePaths = [
        path.join(TEST_HISTORY_DIR, "session_1776900000000.json"),
      ];

      const { messages, result } = await loadSessionMessages(filePaths);

      expect(result.sessionsLoaded).toBe(1);
      expect(result.messagesLoaded).toBe(2);
      expect(messages.length).toBe(2);
      expect(messages[0].role).toBe("user");
      expect(messages[1].role).toBe("assistant");
    });

    it("should skip empty files gracefully", async () => {
      const filePaths = [
        path.join(TEST_HISTORY_DIR, "session_1776900004000.json"),
      ];

      const { messages, result } = await loadSessionMessages(filePaths);

      expect(result.sessionsLoaded).toBe(1); // Not counted as error, just skipped
      expect(result.messagesLoaded).toBe(0);
      expect(messages.length).toBe(0);
      expect(result.errors).toHaveLength(0); // Empty is not an error
    });

    it("should handle invalid JSON", async () => {
      const filePaths = [
        path.join(TEST_HISTORY_DIR, "session_1776900002000.json"),
      ];

      const { messages, result } = await loadSessionMessages(filePaths);

      expect(result.sessionsLoaded).toBe(0);
      expect(messages.length).toBe(0);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it("should return timing information", async () => {
      const filePaths = [
        path.join(TEST_HISTORY_DIR, "session_1776900000000.json"),
        path.join(TEST_HISTORY_DIR, "session_1776900001000.json"),
      ];

      const { result } = await loadSessionMessages(filePaths);

      expect(result.timeMs).toBeGreaterThanOrEqual(0);
      expect(result.timeMs).toBeLessThan(5000); // Should be fast
    });
  });

  describe("loadAndSummarizeEpisodes", () => {
    it("should run full pipeline", async () => {
      const summarizer = new MockEpisodeSummarizer();
      
      const result = await loadAndSummarizeEpisodes(summarizer, {
        historyDir: TEST_HISTORY_DIR,
        limit: 2,
      });

      expect(result.summaries.length).toBeGreaterThan(0);
      expect(result.loadResult.sessionsLoaded).toBeGreaterThan(0);
      expect(result.summarizeTimeMs).toBeGreaterThanOrEqual(0);
    });

    it("should handle empty session directory", async () => {
      const summarizer = new MockEpisodeSummarizer();
      const emptyDir = path.join(TEST_HISTORY_DIR, "empty-for-test");
      await fs.mkdir(emptyDir, { recursive: true });
      
      const result = await loadAndSummarizeEpisodes(summarizer, {
        historyDir: emptyDir,
      });

      expect(result.summaries).toHaveLength(0);
      expect(result.loadResult.sessionsLoaded).toBe(0);
    });

    it("should meet timing constraints", async () => {
      const summarizer = new MockEpisodeSummarizer();
      
      const start = Date.now();
      const result = await loadAndSummarizeEpisodes(summarizer, {
        historyDir: TEST_HISTORY_DIR,
        limit: 1,
      });
      const totalTime = Date.now() - start;

      // Should complete in reasonable time (< 1s for small test)
      expect(totalTime).toBeLessThan(1000);
      expect(result.loadResult.timeMs).toBeLessThan(500);
    });
  });

  describe("Performance Benchmarks", () => {
    it(
      "should load 1 file with minimal latency",
      { timeout: 5000 },
      async () => {
        const filePaths = [
          path.join(TEST_HISTORY_DIR, "session_1776900000000.json"),
        ];

        const start = performance.now();
        await loadSessionMessages(filePaths);
        const elapsed = performance.now() - start;

        expect(elapsed).toBeLessThan(100); // < 100ms for 1 file
      }
    );

    it(
      "summarization overhead should be reasonable",
      { timeout: 5000 },
      async () => {
        const summarizer = new MockEpisodeSummarizer();
        
        const before = performance.now();
        await loadAndSummarizeEpisodes(summarizer, {
          historyDir: TEST_HISTORY_DIR,
          limit: 2,
        });
        const elapsed = performance.now() - before;

        expect(elapsed).toBeLessThan(500); // Full pipeline in < 500ms
      }
    );
  });
});
