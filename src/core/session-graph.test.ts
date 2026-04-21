import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SessionGraph, type SessionNode, type SessionEdge } from "./session-graph";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

describe("SessionGraph", () => {
  let graph: SessionGraph;
  let tempDir: string;

  beforeEach(async () => {
    // Create temp directory for test data
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "session-graph-test-"));
    
    graph = new SessionGraph();
    // Override baseDir for testing (accessing private fields)
    (graph as any).baseDir = path.join(tempDir, "session-graph");
    (graph as any).sessionsFile = path.join((graph as any).baseDir, "sessions.jsonl");
    (graph as any).edgesFile = path.join((graph as any).baseDir, "edges.jsonl");
    
    await graph.init();
  });

  afterEach(async () => {
    // Cleanup temp directory
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("should initialize with empty state", () => {
    const stats = graph.getStats();
    expect(stats.nodes).toBe(0);
    expect(stats.edges).toBe(0);
  });

  it("should add sessions and link them temporally", async () => {
    const session1: SessionNode = {
      id: "session_1",
      timestamp: 1000,
      summary: "Testing session graph",
      tags: ["test", "memory"],
      goals: ["build session graph"],
      completion: 0.5,
      tokenCount: 100,
      filePath: "/test/session1.json",
    };

    const session2: SessionNode = {
      id: "session_2",
      timestamp: 2000,
      summary: "Continuing work",
      tags: ["test", "iteration"],
      goals: ["test links"],
      completion: 0.8,
      tokenCount: 150,
      filePath: "/test/session2.json",
    };

    await graph.addSession(session1);
    await graph.addSession(session2);

    const stats = graph.getStats();
    expect(stats.nodes).toBe(2);
    expect(stats.edges).toBe(1); // temporal link
    expect(stats.avgConnect).toBe(0.5);
  });

  it("should retrieve continuation candidates", async () => {
    await graph.addSession({
      summary: "Finished work",
      tags: ["complete"],
      goals: [],
      completion: 1.0,
      tokenCount: 100,
      filePath: "/test/1.json",
      id: "s1",
      timestamp: 1000,
    });

    await graph.addSession({
      summary: "Unfinished exploration",
      tags: ["memory", "saliency"],
      goals: ["test pruning strategies"],
      completion: 0.3,
      tokenCount: 200,
      filePath: "/test/2.json",
      id: "s2",
      timestamp: 2000,
    });

    const candidates = graph.getContinuationCandidates();
    expect(candidates).toHaveLength(1);
    expect(candidates[0].id).toBe("s2");
  });

  it("should find sessions by theme", async () => {
    await graph.addSession({
      summary: "Working on memory systems",
      tags: ["memory", "research"],
      goals: ["understand forgetting"],
      completion: 0.5,
      tokenCount: 100,
      filePath: "/test/1.json",
      id: "s1",
      timestamp: 1000,
    });

    await graph.addSession({
      summary: "Graph theory exploration",
      tags: ["graphs", "algorithms"],
      goals: ["build associations"],
      completion: 0.4,
      tokenCount: 100,
      filePath: "/test/2.json",
      id: "s2",
      timestamp: 2000,
    });

    const memorySessions = graph.findByTheme("memory", 5);
    expect(memorySessions).toHaveLength(1);
    expect(memorySessions[0].id).toBe("s1");

    const graphSessions = graph.findByTheme("graph", 5);
    expect(graphSessions).toHaveLength(1);
    expect(graphSessions[0].id).toBe("s2");
  });

  it("should traverse graph relationships", async () => {
    // Create three sessions with explicit thematic links
    const s1 = await graph.addSession({
      summary: "Session one",
      tags: ["topic-a"],
      goals: ["goal-1"],
      completion: 0.5,
      tokenCount: 100,
      filePath: "/test/1.json",
      id: "s1",
      timestamp: 1000,
    });

    const s2 = await graph.addSession({
      summary: "Session two",
      tags: ["topic-a", "topic-b"],
      goals: ["goal-1"],
      completion: 0.6,
      tokenCount: 100,
      filePath: "/test/2.json",
      id: "s2",
      timestamp: 2000,
    });

    const s3 = await graph.addSession({
      summary: "Session three",
      tags: ["topic-b"],
      goals: ["goal-2"],
      completion: 0.7,
      tokenCount: 100,
      filePath: "/test/3.json",
      id: "s3",
      timestamp: 3000,
    });

    // Add thematic edge between s1 and s2
    await graph.addEdge({
      from: s1.id,
      to: s2.id,
      type: "thematic",
      strength: 0.9,
      context: "shared topic-a"
    });

    // Add goal edge between s2 and s3
    await graph.addEdge({
      from: s2.id,
      to: s3.id,
      type: "goal",
      strength: 0.8,
      context: "common pursuit"
    });

    // Traverse from s1
    const related = graph.traverse({
      startId: s1.id,
      depth: 2,
      types: ["thematic", "goal", "temporal"],
      minStrength: 0.5,
    });

    // Should find s2 and s3
    expect(related.length).toBeGreaterThan(0);
    const foundIds = related.map(n => n.id).sort();
    expect(foundIds).toContain(s2.id);
  });

  it("should get temporal chain around session", async () => {
    for (let i = 1; i <= 5; i++) {
      await graph.addSession({
        summary: `Session ${i}`,
        tags: ["timeline"],
        goals: [],
        completion: 1.0,
        tokenCount: 50,
        filePath: `/test/${i}.json`,
        id: `s${i}`,
        timestamp: i * 1000,
      });
    }

    const chain = graph.getSessionChain("s3", 2, 1);
    expect(chain).toHaveLength(4); // s1, s2, s3, s4
    expect(chain[0].id).toBe("s1");
    expect(chain[3].id).toBe("s4");
  });

  it("should survive reinitialization", async () => {
    await graph.addSession({
      summary: "Pre-reload session",
      tags: ["persistence"],
      goals: ["test reload"],
      completion: 0.5,
      tokenCount: 100,
      filePath: "/test/session.json",
      id: "s1",
      timestamp: 1000,
    });

    // Create new graph instance (simulating cold start)
    const graph2 = new SessionGraph();
    (graph2 as any).baseDir = (graph as any).baseDir;
    (graph2 as any).sessionsFile = (graph as any).sessionsFile;
    (graph2 as any).edgesFile = (graph as any).edgesFile;
    await graph2.init();

    const stats = graph2.getStats();
    expect(stats.nodes).toBe(1);
    
    const sessions = graph2.getAllSessions();
    expect(sessions[0].summary).toBe("Pre-reload session");
  });
});
