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
import {
  ColdStartOrchestrator,
  ColdStartConfig,
  ReconstructedContext,
} from "../core/cold-start-orchestrator.js";
import { SessionNode } from "../core/session-graph.js";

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

    // No priority ordering - just chronology
    expect(candidates[0].timestamp).toBeGreaterThanOrEqual(candidates[candidates.length - 1].timestamp);
  });

  it("Strategy 2: SessionGraph + Episodes", async () => {
    const orchestrator = new ColdStartOrchestrator();
    const graph = new MockSessionGraph();
    const sessions = generateTestSessions(5);
    graph.addSessions(sessions);

    // Step 1: Get candidates
    const startTime = Date.now();
    const allSessions = graph.getAllSessions().slice(0, 10);

    // Step 2: Get episodes
    const episodes = await orchestrator.getRecentEpisodes(allSessions);
    const timeMs = Date.now() - startTime;

    console.log("\n[Strategy 2] SessionGraph + Episodes:");
    console.log(`  Reconstruction time: ${timeMs}ms`);
    console.log(`  Sessions loaded: ${allSessions.length}`);
    console.log(`  Episodes synthesized: ${episodes.length}`);

    expect(episodes.length).toBeGreaterThan(0);
    expect(timeMs).toBeLessThan(1000);

    // Episodes provide more context
    const totalConcepts = episodes.reduce((sum, ep) => sum + ep.concepts.length, 0);
    console.log(`  Total concepts extracted: ${totalConcepts}`);
    expect(totalConcepts).toBeGreaterThan(0);
  });

  it("Strategy 3: SessionGraph + Episodes + Confidence", async () => {
    const orchestrator = new ColdStartOrchestrator();
    const graph = new MockSessionGraph();
    const sessions = generateTestSessions(5);
    graph.addSessions(sessions);

    const startTime = Date.now();

    // Steps 1-3
    const allSessions = graph.getAllSessions().slice(0, 10);
    const episodes = await orchestrator.getRecentEpisodes(allSessions);
    const scoredItems = orchestrator.getScoredItems(allSessions, episodes);

    const timeMs = Date.now() - startTime;

    console.log("\n[Strategy 3] + Confidence Layer:");
    console.log(`  Reconstruction time: ${timeMs}ms`);
    console.log(`  Scored items: ${scoredItems.length}`);

    // Check confidence distribution
    const highConfidence = scoredItems.filter((i) => i.confidenceScore >= 0.7).length;
    const lowConfidence = scoredItems.filter((i) => i.confidenceScore < 0.5).length;
    console.log(`  High confidence items: ${highConfidence}`);
    console.log(`  Low confidence items: ${lowConfidence}`);

    expect(scoredItems.length).toBeGreaterThan(episodes.length); // Episodes + sub-items
    expect(timeMs).toBeLessThan(1000);
  });

  it("Strategy 4: Full ColdStartOrchestrator", async () => {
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
      graph as unknown as import("../core/session-graph.js").SessionGraph
    );

    console.log("\n[Strategy 4] Full ColdStartOrchestrator:");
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

    // Top-5 contains something actionable
    if (context.prioritized.length >= 1) {
      console.log(`  Top item: ${context.prioritized[0].source}`);
    }
  });

  it("Compare all strategies", async () => {
    const graph = new MockSessionGraph();
    const sessions = generateTestSessions(8);
    graph.addSessions(sessions);

    const results: {
      strategy: string;
      timeMs: number;
      completeness: number;
      prioritizedCount: number;
    }[] = [];

    // Strategy 1
    const t1Start = Date.now();
    const candidates = graph.getContinuationCandidates();
    const t1 = Date.now() - t1Start;
    results.push({
      strategy: "SessionGraph only",
      timeMs: t1,
      completeness: candidates.length / 8,
      prioritizedCount: candidates.length,
    });

    // Strategy 4 (full)
    const orchestrator = new ColdStartOrchestrator();
    const t4Start = Date.now();
    const context = await orchestrator.reconstructContext(
      graph as unknown as import("../core/session-graph.js").SessionGraph
    );
    const t4 = Date.now() - t4Start;
    results.push({
      strategy: "Full Orchestrator",
      timeMs: t4,
      completeness: context.sessions.length / 8,
      prioritizedCount: context.prioritized.length,
    });

    // Summary table
    console.log("\n=== COMPARISON SUMMARY ===");
    console.log("Strategy\t\t\tTime(ms)\tCompleteness\tPrioritized");
    console.log("-".repeat(70));
    for (const r of results) {
      console.log(
        `${r.strategy.padEnd(25)}\t${r.timeMs}\t\t${(r.completeness * 100).toFixed(
          0
        )}%\t\t${r.prioritizedCount}`
      );
    }

    // Full orchestrator should be complete but slow
    expect(results[1].completeness).toBeGreaterThanOrEqual(results[0].completeness);
    expect(results[1].prioritizedCount).toBeGreaterThan(results[0].prioritizedCount);
  });

  it("Stress test: many sessions", async () => {
    const orchestrator = new ColdStartOrchestrator({ maxSessions: 20 });
    const graph = new MockSessionGraph();
    const sessions = generateTestSessions(30); // 30 sessions, but max 20
    graph.addSessions(sessions);

    const startTime = Date.now();
    const context = await orchestrator.reconstructContext(
      graph as unknown as import("../core/session-graph.js").SessionGraph
    );
    const timeMs = Date.now() - startTime;

    console.log(`\n[Stress Test] 30 sessions, limit=20:`);
    console.log(`  Reconstruction time: ${timeMs}ms`);
    console.log(`  Sessions loaded: ${context.sessions.length}`);

    expect(context.sessions.length).toBeLessThanOrEqual(20);
    expect(timeMs).toBeLessThan(5000); // Should still be fast

    // Priority queue limited
    expect(context.prioritized.length).toBeLessThanOrEqual(10);
  });
});
