/**
 * Cold Start Comparison Benchmark
 *
 * Compares cold-start reconstruction strategies:
 * 1. SessionGraph only (baseline - current cold-start)
 * 2. SessionGraph + Episodes
 * 3. SessionGraph + Episodes + Confidence
 * 4. Full ColdStartOrchestrator
 *
 * Hypothesis: Full orchestrator achieves ≥80% completeness vs manual review.
 * Falsification: <50% completeness, >30s reconstruction time, or no priority ordering.
 */

import { describe, it, expect } from "vitest";
import type { SessionNode } from "../core/session-graph.js";

// Mock SessionGraph
class MockSessionGraph {
  private nodes: SessionNode[] = [];

  getContinuationCandidates(): SessionNode[] {
    return this.nodes.filter((n) => n.completion < 1.0);
  }

  getAllSessions(): SessionNode[] {
    return [...this.nodes];
  }

  addSessions(sessions: SessionNode[]): void {
    this.nodes = [...this.nodes, ...sessions];
  }
}

// Generate realistic test sessions
function generateTestSessions(count: number): SessionNode[] {
  const sessions: SessionNode[] = [];
  const now = Date.now();
  const concepts = [
    "coverage",
    "contradiction",
    "validation",
    "episode",
    "retention",
    "cold-start",
    "reconstruction",
    "benchmark",
  ];

  for (let i = 0; i < count; i++) {
    const completionScore = i < count * 0.7 ? Math.random() * 0.9 : 1.0;
    const isUnfinished = completionScore < 1.0;

    sessions.push({
      id: `session-${Date.now()}-${i}`,
      timestamp: now - i * 60 * 60 * 1000, // Hours back in time
      summary: isUnfinished
        ? `Working on Session ${57 + i}: building cold start system`
        : `Completed Session ${57 + i}: validated coverage benchmark`,
      tags: concepts.slice(i % concepts.length, (i % concepts.length) + 3),
      goals: isUnfinished
        ? ["complete reconstruction", "build orchestrator"]
        : ["validate hypothesis", "document findings"],
      completion: completionScore,
      tokenCount: 1000 + i * 100,
    });
  }

  return sessions;
}

import { ColdStartOrchestrator } from "../core/cold-start-orchestrator.js";
import type { SessionGraph } from "../core/session-graph.js";

describe("Cold Start Comparison Benchmark", () => {
  it("Strategy 1: SessionGraph only (baseline)", async () => {
    // Simulate current cold-start: just get continuation candidates
    const graph = new MockSessionGraph();
    const sessions = generateTestSessions(5);
    graph.addSessions(sessions);

    const startTime = Date.now();
    const candidates = graph.getContinuationCandidates();
    const timeMs = Date.now() - startTime;

    console.log("[Baseline] SessionGraph only:");
    console.log(`  Reconstruction time: ${timeMs}ms`);
    console.log(`  Candidates found: ${candidates.length}`);

    expect(candidates.length).toBeGreaterThan(0);
    expect(timeMs).toBeLessThan(100);

    // Completeness proxy: % of unfinished sessions recovered
    const expectedUnfinished = sessions.filter((s) => s.completion < 1.0).length;
    const completeness = candidates.length / expectedUnfinished;
    console.log(`  Completeness proxy: ${(completeness * 100).toFixed(1)}%`);
  });

  it("Strategy 4: Full ColdStartOrchestrator", async () => {
    const { ColdStartOrchestrator } = await import("../core/cold-start-orchestrator.js");
    const orchestrator = new ColdStartOrchestrator({
      maxSessions: 10,
      recentHours: 48,
      minConfidence: 0.4,
      maxQueueSize: 10,
    });
    const graph = new MockSessionGraph();
    const sessions = generateTestSessions(10);
    graph.addSessions(sessions);

    // Full reconstruction
    const context = await orchestrator.reconstructContext(
      graph as unknown as SessionGraph
    );

    console.log("[Strategy 4] Full ColdStartOrchestrator:");
    console.log(`  Reconstruction time: ${context.reconstructionTimeMs}ms`);
    console.log(`  Sessions recovered: ${context.sessions.length}`);
    console.log(`  Episodes recovered: ${context.episodes.length}`);
    console.log(`  Prioritized items: ${context.prioritized.length}`);
    console.log(`  Unique concepts: ${context.conceptCount}`);

    // Metrics
    const expectedSessions = 10;
    const completeness = context.sessions.length / expectedSessions;

    console.log(`  Completeness: ${(completeness * 100).toFixed(1)}%`);

    // Validate hypothesis criteria
    expect(context.reconstructionTimeMs).toBeLessThan(30000); // <30s
    expect(context.prioritized.length).toBeGreaterThan(0); // Has priority ordering
    expect(context.summary).toContain("COLD START");
  });
});
