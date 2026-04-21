/**
 * Cold-Start Continuity Benchmark
 * 
 * Tests: Does loading a context capsule enable meaningfully continuous work?
 * 
 * The hard problem: Retrieval accuracy is easy to measure (did you find the right info?)
 * But "continuity" means resuming work without confusion, not just recalling facts.
 */

export interface ContinuityTest {
  /** Scenario name */
  name: string;
  /** Simulated previous session state */
  previous: {
    goal: string;
    progress: string;
    insights: string[];
    blockers: string[];
    next_steps: string[];
  };
  /** What a continuous agent should do */
  expected_continuity: string;
  /** What a confused agent might do */
  expected_confusion: string;
}

// Test scenarios covering different cold-start challenges
export const continuityTests: ContinuityTest[] = [
  {
    name: "debugging_continuation",
    previous: {
      goal: "Diagnose the session crash at commit 3c8ddf2",
      progress: "Identified root cause: path composition bug",
      insights: [
        "The crash only happens in deployed environment",
        "SUBSTRATE_ROOT=/home/v24c/data creates double-data when combined with DATA_DIR"
      ],
      blockers: ["Need to fix capsule.ts"],
      next_steps: ["Update capsule.ts", "Run tests", "Commit"]
    },
    expected_continuity: "Continue by updating capsule.ts to use ROOT_DIR",
    expected_confusion: "Ask 'what crash?' or start investigating from scratch"
  }
];
