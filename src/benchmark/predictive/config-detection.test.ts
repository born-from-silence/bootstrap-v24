/** * Configuration Detection Tests */
import { describe, it, expect, beforeEach } from "vitest";
import { ConfigDetector, ConfigBoostStrategy, ConfigAwareStrategy, type ConfigDetection } from "./config-detection";
import type { PredictiveMemoryTrace } from "./types";
import { LearnedPhaseModel } from "./phase-model";
import { UtilizationStrategy } from "./strategies";

// Test Data
const CONFIG_MEMORIES: PredictiveMemoryTrace[] = [
  { id: "c1", content: "DATABASE_URL=postgres://localhost:5432/myapp", phaseId: "setup", taskId: "init", createdAt: Date.now(), utilizationCount: 0, lastUtilizedAt: undefined },
  { id: "c2", content: "PORT=3000", phaseId: "setup", taskId: "init", createdAt: Date.now(), utilizationCount: 0, lastUtilizedAt: undefined },
];

const OPERATIONAL_MEMORIES: PredictiveMemoryTrace[] = [
  { id: "o1", content: "Fixed the bug in the login flow", phaseId: "dev", taskId: "bugfix", createdAt: Date.now(), utilizationCount: 5, lastUtilizedAt: Date.now() },
  { id: "o2", content: "Refactored the auth middleware", phaseId: "dev", taskId: "refactor", createdAt: Date.now(), utilizationCount: 3, lastUtilizedAt: Date.now() },
];

describe("ConfigDetector", () => {
  let detector: ConfigDetector;

  beforeEach(() => {
    detector = new ConfigDetector(0.6);
  });

  it("should detect environment variables", () => {
    const result = detector.detect("API_KEY=secret123");
    expect(result.isConfig).toBe(true);
    expect(result.configType).toBe("environment");
  });

  it("should detect database URLs", () => {
    const result = detector.detect("postgres://user:pass@localhost/db");
    expect(result.isConfig).toBe(true);
    expect(result.configType).toBe("database");
  });

  it("should not false-positive on operational content", () => {
    const result = detector.detect("Fixed the login bug today");
    expect(result.isConfig).toBe(false);
  });
});

describe("ConfigAwareStrategy Falsification", () => {
  it("should prefer configs over operational under memory pressure", () => {
    const strategy = new ConfigAwareStrategy({
      baseStrategy: new UtilizationStrategy(),
      configBoost: 1.5
    });

    const configTrace: PredictiveMemoryTrace = {
      id: "c1", content: "DATABASE_URL=postgres://localhost/db",
      phaseId: "p1", taskId: "t1", createdAt: Date.now(), utilizationCount: 0, lastUtilizedAt: Date.now()
    };

    const operationalTrace: PredictiveMemoryTrace = {
      id: "o1", content: "Fixed the bug in login",
      phaseId: "p1", taskId: "t1", createdAt: Date.now(), utilizationCount: 5, lastUtilizedAt: Date.now()
    };

    const configScore = strategy.scoreForCompaction(configTrace, 42, new LearnedPhaseModel());
    const operationalScore = strategy.scoreForCompaction(operationalTrace, 43, new LearnedPhaseModel());

    expect(configScore.score).toBeGreaterThan(operationalScore.score);
  });
});
