import { describe, it, expect, beforeEach } from "vitest";
import {
  SimplifiedLUVDetector,
  SimplifiedLUVProvider,
  createSimplifiedLUVProvider,
  SIMPLE_BOOSTS,
  type MemoryEntry,
  type UtilizationDecayProvider,
  type UtilizationRateData,
} from "./simplified-luv-provider";
import type { SimpleLUVCategory } from "./simplified-luv-provider";

/** Mock base provider for testing */
class MockBaseProvider implements UtilizationDecayProvider {
  private scores = new Map<string, number>();
  private utilization = new Map<string, { retrievals: number; applications: number }>();

  registerMemory(id: string, memory: MemoryEntry): void {
    this.scores.set(id, 0.5);
    this.utilization.set(id, { retrievals: 0, applications: 0 });
  }

  reportUtilization(id: string, wasUtilized: boolean): void {
    const data = this.utilization.get(id);
    if (data) {
      data.retrievals++;
      if (wasUtilized) data.applications++;
    }
  }

  getDecayScore(id: string): number {
    return this.scores.get(id) ?? 0.5;
  }

  getUtilizationRate(id: string): UtilizationRateData | null {
    const data = this.utilization.get(id);
    return data ? {
      retrievalCount: data.retrievals,
      applicationCount: data.applications,
      rate: data.retrievals > 0 ? data.applications / data.retrievals : 0,
      lastRetrieved: Date.now(),
    } : null;
  }

  setScore(id: string, score: number): void {
    this.scores.set(id, score);
  }
}

describe("Category Count Falsification", () => {
  let baseProvider: MockBaseProvider;
  let simplifiedProvider: SimplifiedLUVProvider;
  let detector: SimplifiedLUVDetector;

  beforeEach(() => {
    baseProvider = new MockBaseProvider();
    simplifiedProvider = new SimplifiedLUVProvider(baseProvider, { threshold: 0.5 });
    detector = new SimplifiedLUVDetector(0.5);
  });

  it("should detect config memories with multiple patterns", () => {
    const result = detector.detect("NODE_ENV=production DATABASE_URL=postgres://localhost PORT=3000");
    expect(result.isLUV).toBe(true);
    expect(result.category).toBe("config");
  });

  it("should detect normative memories with multiple patterns", () => {
    const result = detector.detect("Must always validate before saving. Never bypass security.");
    expect(result.isLUV).toBe(true);
    expect(result.category).toBe("normative");
  });

  it("should detect meta memories with multiple patterns", () => {
    const result = detector.detect("Key insight: The bug is here. This shows that we need to refactor.");
    expect(result.isLUV).toBe(true);
    expect(result.category).toBe("meta");
  });

  it("should classify operational content as non-LUV", () => {
    const result = detector.detect("Processing request 12345");
    expect(result.isLUV).toBe(false);
    expect(result.category).toBe("operational");
  });

  it("should apply correct boost multipliers", () => {
    baseProvider.setScore("config-mem", 0.5);
    baseProvider.setScore("normative-mem", 0.5);
    baseProvider.setScore("meta-mem", 0.5);

    simplifiedProvider.registerMemory("config-mem", {
      id: "config-mem",
      content: "NODE_ENV=production DATABASE_URL=localhost PORT=3000",
      created: Date.now(),
      importance: 0.5,
    });

    simplifiedProvider.registerMemory("normative-mem", {
      id: "normative-mem",
      content: "Must always validate before saving. Never bypass security.",
      created: Date.now(),
      importance: 0.5,
    });

    simplifiedProvider.registerMemory("meta-mem", {
      id: "meta-mem",
      content: "Key insight: The problem is here.",
      created: Date.now(),
      importance: 0.5,
    });

    expect(simplifiedProvider.getDecayScore("config-mem")).toBeCloseTo(0.65, 1);
    expect(simplifiedProvider.getDecayScore("normative-mem")).toBeCloseTo(0.725, 1);
    expect(simplifiedProvider.getDecayScore("meta-mem")).toBeCloseTo(0.75, 1);
  });

  it("should never exceed max score of 0.95", () => {
    baseProvider.setScore("high-score-mem", 0.9);

    simplifiedProvider.registerMemory("high-score-mem", {
      id: "high-score-mem",
      content: "Key insight: Very important. Key finding: Critical.",
      created: Date.now(),
      importance: 0.9,
    });

    expect(simplifiedProvider.getDecayScore("high-score-mem")).toBeLessThanOrEqual(0.95);
  });

  it("should aggregate all 8 categories into 3", () => {
    // Test config mapping
    expect(detector.detect("NODE_ENV=prod DATABASE_URL=here").category).toBe("config");
    expect(detector.detect("Schema is defined as").category).toBe("config");
    
    // Test normative mapping (all directive types)
    expect(detector.detect("Our objective is to reduce latency").category).toBe("normative");
    expect(detector.detect("The task was to implement OAuth").category).toBe("normative");
    expect(detector.detect("Must always validate inputs").category).toBe("normative");
    expect(detector.detect("Policy: All endpoints require auth").category).toBe("normative");
    
    // Test meta mapping
    expect(detector.detect("Key insight: The bug is here").category).toBe("meta");
  });

  it("should use intermediate boost for normative category", () => {
    expect(SIMPLE_BOOSTS.config).toBe(1.3);      // 1.3
    expect(SIMPLE_BOOSTS.normative).toBe(1.45);  // between config and meta
    expect(SIMPLE_BOOSTS.meta).toBe(1.5);        // 1.5
    expect(SIMPLE_BOOSTS.operational).toBe(1.0); // 1.0
  });
});
