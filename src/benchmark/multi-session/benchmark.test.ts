import { describe, it, expect } from "vitest";
import { MultiSessionBenchmark } from "./benchmark";
import { SaliencyStrategy } from "../strategies/saliency";
import { RecencyStrategy } from "../strategies/recency";
import type { SessionState } from "../refactoring";

describe("MultiSessionBenchmark", () => {
  it("should run complete benchmark", async () => {
    const benchmark = new MultiSessionBenchmark();
    const report = await benchmark.run();

    expect(report.timestamp).toBeGreaterThan(0);
    expect(report.priorSessions).toHaveLength(2);
    expect(report.results).toHaveLength(2);
  });

  it("should demonstrate saliency advantage over recency", async () => {
    // Setup: 2 sessions with different goals
    // Session 1: "auth-refactor" (relevant to current task)
    // Session 2: "add-logging" (irrelevant, but more recent)
    
    const saliency = new SaliencyStrategy();
    const recency = new RecencyStrategy();

    const now = Date.now();

    const authSession: SessionState = {
      sessionId: 1,
      timestamp: now - 7200000,
      files: [],
      updatedCallers: ["src/auth.ts:1"],
      _metadata: {
        goal: "refactor-authentication",
        tags: ["auth", "refactor"]
      }
    };

    const loggingSession: SessionState = {
      sessionId: 2,
      timestamp: now - 3600000,
      files: [],
      updatedCallers: ["src/logger.ts:1"],
      _metadata: {
        goal: "add-logging",
        tags: ["logging"]
      }
    };

    // Save both to saliency
    await saliency.onSave(authSession);
    await saliency.onSave(loggingSession);

    // Save both to recency (last write wins)
    await recency.onSave(authSession);
    await recency.onSave(loggingSession);

    // Current task: continue auth work
    saliency.setCurrentTask("Continue authentication refactoring");
    
    // Saliency: should select auth session (correct)
    const salResult = await saliency.onLoad();
    const salDetails = await saliency.getLastRetrievalDetails();
    
    // Recency: only has logging session (wrong - overwritten auth)
    const recResult = await recency.onLoad();

    // Verify: Saliency considers 2 candidates, recency only has 1
    expect(salDetails?.candidateCount).toBe(2);
    
    // Saliency should select auth (based on goal overlap)
    expect(salDetails?.selectedGoal).toContain("auth");
    expect(salResult?.updatedCallers?.[0]).toContain("auth");
    
    // Recency only has logging (overwrote auth)
    expect(recResult?.updatedCallers?.[0]).toContain("logger");

    console.log("Saliency:");
    console.log(`  Candidates: ${salDetails?.candidateCount}`);
    console.log(`  Selected: ${salDetails?.selectedGoal}`);
    console.log(`  Relevance: ${salDetails?.relevanceScore}/100`);
    
    console.log("\nRecency:");
    console.log(`  Only has: logging session (auth was overwritten)`);
    console.log(`  Retrieved: logging session (irrelevant)`);

    await saliency.cleanup();
    await recency.cleanup();
  });
});
