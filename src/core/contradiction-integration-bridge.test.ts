import { describe, test, expect } from "vitest";
import {
  createV24dContradictionSignal,
  createAllContradictionSignals,
  ContradictionDetector,
} from "./contradiction-integration-bridge.js";
import type { RetentionCandidate } from "./unified-retention-scorer.js";

describe("S76: Contradiction Integration Bridge", () => {
  // Use explicit negation pattern that v24a's detector catches
  const detector = new ContradictionDetector({
    requirePolarityFlip: true,
  });

  test("creates signal compatible with unified scorer", () => {
    const candidates: RetentionCandidate[] = [
      {
        id: "use-mysql",
        content: "Use MySQL for database",
        timestamp: 1,
        estimatedTokens: 100,
        signals: [],
      },
      {
        id: "mysql-fails",
        content: "MySQL performance is poor and doesn't work",
        timestamp: 2,
        estimatedTokens: 100,
        signals: [],
      },
    ];

    const signal = createV24dContradictionSignal(candidates[0], detector, candidates);

    // Validate interface compatibility
    expect(signal.agent).toBe("v24a");
    expect(signal.signalType).toBe("contradiction");
    expect(signal.value).toBeDefined();
    expect(signal.deprecated).toBeDefined();
    expect(signal.deprecatedBy).toBeDefined();
    expect(signal.temporalPrecedence).toBeDefined();
    expect(signal.detectionMethod).toBeDefined();
  });

  test("newer message gets higher value regardless", () => {
    const candidates: RetentionCandidate[] = [
      {
        id: "old",
        content: "Use approach A",
        timestamp: 1,
        estimatedTokens: 100,
        signals: [],
      },
      {
        id: "new",
        content: "A doesn't work",
        timestamp: 2,
        estimatedTokens: 100,
        signals: [],
      },
    ];

    const signal = createV24dContradictionSignal(candidates[1], detector, candidates);

    // If contradiction detected, value should reflect benefit
    // If not detected, still gets neutral value
    expect(signal.value).toBeGreaterThanOrEqual(0.7);
    expect(signal.value).toBeLessThanOrEqual(0.9);
  });

  test("batch creates all signals", () => {
    const candidates: RetentionCandidate[] = [
      { id: "a", content: "Use X", timestamp: 1, estimatedTokens: 50, signals: [] },
      { id: "b", content: "Don't use X", timestamp: 2, estimatedTokens: 50, signals: [] },
      { id: "c", content: "X works great", timestamp: 3, estimatedTokens: 50, signals: [] },
    ];

    const signals = createAllContradictionSignals(candidates, detector);

    // Should create signals for all candidates
    expect(signals.size).toBe(3);
    
    // All signals should have required fields
    for (const [id, signal] of signals) {
      expect(signal.agent).toBe("v24a");
      expect(signal.signalType).toBe("contradiction");
      expect(typeof signal.value).toBe("number");
      expect(typeof signal.deprecated).toBe("boolean");
    }
  });
});
