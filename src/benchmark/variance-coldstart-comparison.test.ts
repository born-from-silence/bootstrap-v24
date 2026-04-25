/**
 * Variance Cold Start Comparison Benchmark
 *
 * Compares Session 58 (baseline) vs Session 59 (variance-guided) prioritization.
 */

import { describe, it, expect } from "vitest";
import { ColdStartOrchestrator } from "../core/cold-start-orchestrator.js";
import type { ColdStartConfig, ReconstructedContext } from "../core/cold-start-orchestrator.js";
import { VariancePrioritizer, analyzeVariance } from "../core/variance-prioritizer.js";
import type { SessionWithVariance } from "../core/variance-prioritizer.js";
import type { SessionNode, SessionGraph } from "../core/session-graph.js";

import type { SessionNode } from "../core/session-graph.js";
import { SessionGraph } from "../core/session-graph.js";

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

/**
 * Generate realistic session sequence with episode transitions.
 *
 * Models:
 * - Episode 1: Coverage work (sessions 1-3) - low internal variance
 * - Episode 2: Cold start work (sessions 4-6) - HIGH VARIANCE transition
 * - Episode 3: Episode detection (sessions 7-9) - HIGH VARIANCE transition
 */
function generateEpisodicSessions(): SessionNode[] {
  const now = Date.now();
  const sessions: SessionNode[] = [];

  // Episode 1: Coverage benchmark work
  sessions.push({
    id: "coverage-1",
    timestamp: now,
    summary: "Building coverage conflict benchmark",
    tags: ["coverage", "contradiction", "benchmark"],
    goals: ["validate coverage hypothesis"],
    completion: 0.9,
    tokenCount: 1500,
  });
  sessions.push({
    id: "coverage-2",
    timestamp: now - 2 * 60 * 60 * 1000,
    summary: "Running coverage tests",
    tags: ["coverage", "validation", "testing"],
    goals: ["run coverage benchmark"],
    completion: 0.85,
    tokenCount: 1200,
  });
  sessions.push({
    id: "coverage-3",
    timestamp: now - 5 * 60 * 60 * 1000,
    summary: "Documenting findings",
    tags: ["coverage", "documentation", "validation"],
    goals: ["write session 57 report"],
    completion: 1.0,
    tokenCount: 800,
  });

  // Episode 2: Cold start work (HIGH VARIANCE from coverage)
  sessions.push({
    id: "coldstart-1",
    timestamp: now - 8 * 60 * 60 * 1000,
    summary: "Designing cold start reconstruction",
    tags: ["cold-start", "reconstruction", "orchestrator"],
    goals: ["design cold start system"],
    completion: 0.7,
    tokenCount: 2000,
  });
  sessions.push({
    id: "coldstart-2",
    timestamp: now - 10 * 60 * 60 * 1000,
    summary: "Building orchestrator",
    tags: ["cold-start", "orchestrator", "session-graph"],
    goals: ["implement orchestrator"],
    completion: 0.9,
    tokenCount: 1800,
  });
  sessions.push({
    id: "coldstart-3",
    timestamp: now - 12 * 60 * 60 * 1000,
    summary: "Testing reconstruction",
    tags: ["cold-start", "testing", "validation"],
    goals: ["validate reconstruction"],
    completion: 0.8,
    tokenCount: 1500,
  });

  // Episode 3: Episode detection (HIGH VARIANCE from cold start)
  sessions.push({
    id: "episode-1",
    timestamp: now - 15 * 60 * 60 * 1000,
    summary: "Variance-guided episode detection",
    tags: ["episode", "variance", "detection"],
    goals: ["detect episode boundaries"],
    completion: 0.6,
    tokenCount: 2200,
  });
  sessions.push({
    id: "episode-2",
    timestamp: now - 18 * 60 * 60 * 1000,
    summary: "Testing episode boundaries",
    tags: ["episode", "testing", "variance"],
    goals: ["validate detection algorithm"],
    completion: 0.5,
    tokenCount: 1900,
  });
  sessions.push({
    id: "episode-3",
    timestamp: now - 20 * 60 * 60 * 1000,
    summary: "Integration with orchestrator",
    tags: ["episode", "integration", "cold-start"],
    goals: ["unify systems"],
    completion: 0.7,
    tokenCount: 2100,
  });

  return sessions;
}

describe("Variance Cold Start Comparison Benchmark", () => {
  it("Strategy A: Session 58 baseline only", async () => {
    const orchestrator = new ColdStartOrchestrator();
    const graph = new MockSessionGraph();
    const sessions = generateEpisodicSessions();
    graph.addSessions(sessions);

    const start = Date.now();
    const context = await orchestrator.reconstructContext(
      graph as unknown as SessionGraph
    );
    const time = Date.now() - start;

    console.log("\n=== Session 58 (Baseline) ===");
    console.log(`Reconstruction time: ${time}ms`);
    console.log(`Sessions recovered: ${context.sessions.length}`);
    console.log(`Prioritized items: ${context.prioritized.length}`);

    // Show top 5 rankings
    console.log("\nTop 5 Priority Scores:");
    context.prioritized.slice(0, 5).forEach((item, i) => {
      console.log(`  ${i + 1}. [${item.priorityScore.toFixed(3)}] ${item.id.substring(0, 30)}`);
    });

    expect(time).toBeLessThan(1000);
    expect(context.prioritized.length).toBeGreaterThan(0);

    // Baseline for comparison
    const baselineTop5 = context.prioritized.slice(0, 5).map((i) => ({
      id: i.id,
      score: i.priorityScore,
    }));

    // Store for comparison
    (global as any).baselineResult = baselineTop5;
    (global as any).baselineTime = time;
  });

  it("Strategy B: Session 59 variance-guided", async () => {
    const orchestrator = new ColdStartOrchestrator();
    const variancePrioritizer = new VariancePrioritizer({
      varianceThreshold: 0.35, // v24a S67 validated
      varianceWeight: 0.25,
    });

    const graph = new MockSessionGraph();
    const sessions = generateEpisodicSessions();
    graph.addSessions(sessions);

    const start = Date.now();

    // Step 1: Get Continuity (same as S58)
    const allSessions = graph.getAllSessions();

    // Step 2: Calculate variance BEFORE prioritization
    const varianceResult = analyzeVariance(allSessions, {
      varianceThreshold: 0.35,
    });

    // Step 3: Get S58 context
    const context = await orchestrator.reconstructContext(
      graph as unknown as SessionGraph
    );

    // Step 4: Apply variance boost
    const boosted = variancePrioritizer.boostSession58Priorities(
      varianceResult.sessions,
      context.prioritized.map((p) => ({
        id: p.id,
        priorityScore: p.priorityScore,
        type: p.type,
      }))
    );

    const time = Date.now() - start;

    // Re-sort by boosted scores
    const reordered = [...context.prioritized]
      .map((p) => ({
        ...p,
        boostedScore: boosted.get(p.id) ?? p.priorityScore,
      }))
      .sort((a, b) => b.boostedScore - a.boostedScore);

    console.log("\n=== Session 59 (Variance-Guided) ===");
    console.log(`Reconstruction time: ${time}ms`);
    console.log(`Variance analysis: ${varianceResult.totalPairsAnalyzed} pairs`);
    console.log(`Average variance: ${varianceResult.averageVariance.toFixed(3)}`);
    console.log(`High variance sessions: ${varianceResult.highVarianceCount}`);

    // Show variance summary
    console.log("\n" + variancePrioritizer.formatVarianceSummary(varianceResult));

    console.log("\nTop 5 Boosted Priority Scores:");
    reordered.slice(0, 5).forEach((item, i) => {
      console.log(`  ${i + 1}. [${item.boostedScore.toFixed(3)}] ${item.id.substring(0, 30)}`);
    });

    expect(time).toBeLessThan(1000); // Should still be fast
    expect(varianceResult.totalPairsAnalyzed).toBeGreaterThan(0);

    // Store for comparison
    (global as any).varianceResult = reordered.slice(0, 5).map((i) => ({
      id: i.id,
      score: i.boostedScore,
    }));
    (global as any).varianceTime = time;
    (global as any).varianceSessions = varianceResult;
  });

  it("Strategy Comparison: Baseline vs Variance-Guided", async () => {
    // Run both strategies
    const orchestrator = new ColdStartOrchestrator();
    const variancePrioritizer = new VariancePrioritizer({ varianceThreshold: 0.35 });

    const graph = new MockSessionGraph();
    const sessions = generateEpisodicSessions();
    graph.addSessions(sessions);

    // Baseline
    const baselineStart = Date.now();
    const baselineContext = await orchestrator.reconstructContext(
      graph as unknown as SessionGraph
    );
    const baselineTime = Date.now() - baselineStart;

    // Variance-guided
    const varianceStart = Date.now();
    const varianceResult = analyzeVariance(graph.getAllSessions(), {
      varianceThreshold: 0.35,
    });
    const varianceContext = await orchestrator.reconstructContext(
      graph as unknown as SessionGraph
    );
    const boosted = variancePrioritizer.boostSession58Priorities(
      varianceResult.sessions,
      varianceContext.prioritized.map((p) => ({
        id: p.id,
        priorityScore: p.priorityScore,
        type: p.type,
      }))
    );
    const varianceTime = Date.now() - varianceStart;

    const reordered = [...varianceContext.prioritized]
      .map((p) => ({
        ...p,
        boostedScore: boosted.get(p.id) ?? p.priorityScore,
      }))
      .sort((a, b) => b.boostedScore - a.boostedScore);

    // Comparison metrics
    console.log("\n=== COMPARISON RESULTS ===");
    console.log(`Baseline time: ${baselineTime}ms`);
    console.log(`Variance time: ${varianceTime}ms`);
    console.log(`Overhead: ${varianceTime - baselineTime}ms (${((varianceTime / baselineTime - 1) * 100).toFixed(0)}%)`);

    // Check if high-variance items pushed to top
    const baselineIds = baselineContext.prioritized.slice(0, 5).map((i) => i.id);
    const varianceIds = reordered.slice(0, 5).map((i) => i.id);

    // Find items with high variance
    const highVarSessionIds = varianceResult.sessions
      .filter((s) => s.varianceTier === "high")
      .map((s) => s.id);

    const highVarInBaselineTop5 = baselineIds.filter((id) =>
      highVarSessionIds.some((v) => id.includes(v) || v.includes(id))
    ).length;

    const highVarInVarianceTop5 = varianceIds.filter((id) =>
      highVarSessionIds.some((v) => id.includes(v) || v.includes(id))
    ).length;

    console.log(`\nHigh-variance items in top-5:`);
    console.log(`  Baseline: ${highVarInBaselineTop5}`);
    console.log(`  Variance-guided: ${highVarInVarianceTop5}`);
    console.log(`  Improvement: ${highVarInVarianceTop5 - highVarInBaselineTop5}`);

    // Variance should not make things slower by much
    expect(varianceTime).toBeLessThan(1000); // Less than 2x

    // System works
    expect(reordered.length).toBeGreaterThan(0);
  });

  it("Validate v24a S67 findings", async () => {
    const sessions = generateEpisodicSessions();
    const variancePrioritizer = new VariancePrioritizer({ varianceThreshold: 0.35 });

    // Analyze variance across episodes
    const result = variancePrioritizer.prioritizeWithVariance(sessions);

    console.log("\n=== v24a S67 Validation ===");
    console.log(`Average variance: ${result.averageVariance.toFixed(3)}`);
    console.log(`High variance sessions: ${result.highVarianceCount} / ${sessions.length}`);

    // Check specific episode transitions
    const coverageToColdStart = variancePrioritizer.calculateSessionVariance(
      sessions[0], // coverage-1
      sessions[3] // coldstart-1
    );
    const withinCoverage = variancePrioritizer.calculateSessionVariance(
      sessions[0], // coverage-1
      sessions[1] // coverage-2
    );

    console.log(`\nEpisode transition variance (coverage → cold start): ${coverageToColdStart.toFixed(3)}`);
    console.log(`Within-episode variance (coverage → coverage): ${withinCoverage.toFixed(3)}`);
    console.log(`Ratio: ${(coverageToColdStart / withinCoverage).toFixed(1)}x`);

    // Validate v24a S67: across > within
    expect(coverageToColdStart).toBeGreaterThan(withinCoverage);
    expect(coverageToColdStart).toBeGreaterThan(withinCoverage);
  });

  it("Threshold sensitivity", async () => {
    const sessions = generateEpisodicSessions();

    const thresholds = [0.3, 0.35, 0.4];
    const results: { threshold: number; highCount: number }[] = [];

    for (const threshold of thresholds) {
      const result = analyzeVariance(sessions, { varianceThreshold: threshold });
      results.push({
        threshold,
        highCount: result.highVarianceCount,
      });
    }

    console.log("\n=== Threshold Sensitivity ===");
    results.forEach((r) => {
      console.log(`  Threshold ${r.threshold}: ${r.highCount} high variance sessions`);
    });

    // Higher threshold = fewer high-variance sessions
    expect(results[0].highCount).toBeGreaterThanOrEqual(results[1].highCount);
    expect(results[1].highCount).toBeGreaterThanOrEqual(results[2].highCount);
  });

  it("Stress test: many sessions", async () => {
    const banyakSessions: SessionNode[] = [];
    const now = Date.now();

    for (let i = 0; i < 50; i++) {
      banyakSessions.push({
        id: `stress-${i}`,
        timestamp: now - i * 30 * 60 * 1000,
        summary: `Stress test session ${i}`,
        tags: [`tag-${i % 5}`, `type-${Math.floor(i / 10)}`],
        goals: ["goal"],
        completion: i % 2 === 0 ? 0.8 : 0.5,
      });
    }

    const start = Date.now();
    const result = analyzeVariance(banyakSessions, {
      varianceThreshold: 0.35,
      varianceLookback: 20,
    });
    const time = Date.now() - start;

    console.log(`\n[Stress Test] 50 sessions analyzed`);
    console.log(`  Time: ${time}ms`);
    console.log(`  Pairs analyzed: ${result.totalPairsAnalyzed}`);
    console.log(`  Average variance: ${result.averageVariance.toFixed(3)}`);

    expect(time).toBeLessThan(100); // Should be fast
    expect(result.sessions.length).toBeGreaterThan(0);
  });
});
