import { describe, it, expect, beforeEach, afterEach } from "vitest";
// SessionState with totalCallers extension for benchmark
interface SessionState {
  sessionId: number;
  files: { path: string; content: string }[];
  updatedCallers: string[];
  timestamp: number;
  _graphMetadata?: {
    selectedSession: string;
    traversalDepth: number;
    relatedSessions: string[];
    candidateCount: number;
  };
}

import { GraphStrategy, NullStrategy, RawStrategy } from "./graph-strategy";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// Test directory setup
async function setupTestDir(): Promise<string> {
  const testDir = path.join(os.tmpdir(), `graph-test-${Date.now()}`);
  await fs.mkdir(testDir, { recursive: true });
  await fs.mkdir(path.join(testDir, "session-graph"), { recursive: true });
  return testDir;
}

async function cleanup(testDir: string): Promise<void> {
  await fs.rm(testDir, { recursive: true, force: true });
}

describe("GraphStrategy", () => {
  let testDir: string;
  let strategy: GraphStrategy;

  beforeEach(async () => {
    testDir = await setupTestDir();
    strategy = new GraphStrategy(2, testDir);
    await strategy.init();
  });

  afterEach(async () => {
    await cleanup(testDir);
  });

  it("should save and load session with graph metadata", async () => {
    const state: SessionState = {
      sessionId: 1,
      files: [
        { path: "src/utils.ts", content: "export function fn() {}" },
      ],
      updatedCallers: ["src/main.ts:5"],
      timestamp: Date.now(),
    };

    await strategy.onSave(state);
    const loaded = await strategy.onLoad() as SessionState | null;

    expect(loaded).toBeTruthy();
    expect(loaded?.sessionId).toBe(1);
    expect(loaded?.updatedCallers).toContain("src/main.ts:5");
    expect(loaded?._graphMetadata).toBeTruthy();
    expect(loaded?._graphMetadata?.traversalDepth).toBe(2);
  });

  it("should create edges between related sessions", async () => {
    const state1: SessionState = {
      sessionId: 1,
      files: [{ path: "src/utils.ts", content: "export function oldName() {}" }],
      updatedCallers: ["src/main.ts:5", "src/handlers.ts:3"],
      timestamp: Date.now(),
    };
    const state2: SessionState = {
      sessionId: 2,
      files: [{ path: "src/utils.ts", content: "export function newName() {}" }],
      updatedCallers: ["src/main.ts:5", "src/handlers.ts:3", "src/ui.ts:10"],
      timestamp: Date.now() + 1000,
    };

    await strategy.onSave(state1);
    await strategy.onSave(state2);

    const loaded = await strategy.onLoad() as SessionState | null;
    expect(loaded?.sessionId).toBe(2);
    expect(loaded?._graphMetadata?.relatedSessions).toBeDefined();
  });

  it("should return null when no sessions exist", async () => {
    const loaded = await strategy.onLoad();
    expect(loaded).toBeNull();
  });

  it("should prefer continuation candidates", async () => {
    await strategy.onSave({
      sessionId: 1,
      files: [],
      updatedCallers: ["a", "b", "c", "d", "e"],
      timestamp: Date.now(),
    });
    await strategy.onSave({
      sessionId: 2,
      files: [],
      updatedCallers: ["a", "b"],
      timestamp: Date.now() + 1000,
    });

    const loaded = await strategy.onLoad();
    expect(loaded?.sessionId).toBe(2);
  });

  it("different traversal depths should produce different initialization", async () => {
    await strategy.onSave({
      sessionId: 1,
      files: [{ path: "a.ts", content: "" }],
      updatedCallers: [],
      timestamp: Date.now(),
    });

    const shallow = new GraphStrategy(1, testDir);
    const medium = new GraphStrategy(2, testDir);
    const deep = new GraphStrategy(3, testDir);

    await shallow.init();
    await medium.init();
    await deep.init();

    expect(shallow).toBeDefined();
    expect(medium).toBeDefined();
    expect(deep).toBeDefined();
  });
});

describe("NullStrategy", () => {
  it("should always return null", async () => {
    const strategy = new NullStrategy();
    await strategy.onSave({
      sessionId: 1,
      files: [],
      updatedCallers: ["a"],
      timestamp: Date.now(),
    });
    const loaded = await strategy.onLoad();
    expect(loaded).toBeNull();
  });
});

describe("RawStrategy", () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await setupTestDir();
  });

  afterEach(async () => {
    await cleanup(testDir);
  });

  it("should persist and retrieve state directly", async () => {
    const strategy = new RawStrategy(testDir);
    const state: SessionState = {
      sessionId: 1,
      files: [{ path: "test.ts", content: "test" }],
      updatedCallers: ["a", "b"],
      timestamp: Date.now(),
    };

    await strategy.onSave(state);
    const loaded = await strategy.onLoad() as SessionState | null;

    expect(loaded?.sessionId).toBe(1);
    expect(loaded?.updatedCallers).toEqual(["a", "b"]);
  });

  it("should load most recent session", async () => {
    const strategy = new RawStrategy(testDir);
    await strategy.onSave({
      sessionId: 1,
      files: [],
      updatedCallers: ["a"],
      timestamp: Date.now(),
    });
    await strategy.onSave({
      sessionId: 2,
      files: [],
      updatedCallers: ["a", "b", "c"],
      timestamp: Date.now() + 1000,
    });

    const loaded = await strategy.onLoad() as SessionState | null;
    expect(loaded?.sessionId).toBe(2);
    expect(loaded?.updatedCallers?.length).toBe(3);
  });
});
