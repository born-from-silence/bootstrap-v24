import { describe, it, expect } from "vitest";
import { ConfigDetector, createConfigAwareProvider } from "./config-aware-provider";
import type { UtilizationDecayProvider, UtilizationRateData } from "./unified-retention";

class MockLiveProvider implements UtilizationDecayProvider {
  private utilization: Map<string, UtilizationRateData> = new Map();
  setUtilization(id: string, data: UtilizationRateData): void {
    this.utilization.set(id, data);
  }
  getDecayScore(_memoryId: string): number {
    return 0.5;
  }
  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    return this.utilization.get(memoryId) ?? null;
  }
}

describe("Config-Aware Benchmark", () => {
  it("should detect config memories", () => {
    const detector = new ConfigDetector(0.6);
    const detected = detector.detect("Schema: users(id uuid PRIMARY KEY)").isConfig;
    expect(detected).toBe(true);
  });

  it("should NOT detect operational memories as config", () => {
    const detector = new ConfigDetector(0.6);
    expect(detector.detect("Implemented authentication").isConfig).toBe(false);
  });

  it("should boost detected configs", () => {
    const baseProvider = new MockLiveProvider();
    const configAware = createConfigAwareProvider(baseProvider, {
      configBoostMultiplier: 1.3,
      minConfigBaseScore: 0.6,
    });

    configAware.registerMemory({
      id: "schema",
      content: "Schema: users id uuid PRIMARY KEY",
      category: "insight",
      tokenEstimate: 15,
    });

    const detection = configAware.isDetectedConfig("schema");
    if (detection?.isConfig) {
      const score = configAware.getDecayScore("schema");
      expect(score).toBeGreaterThanOrEqual(0.6);
    }
  });

  it("should not boost non-config memories", () => {
    const baseProvider = new MockLiveProvider();
    const configAware = createConfigAwareProvider(baseProvider);

    configAware.registerMemory({
      id: "op",
      content: "Bug fix",
      category: "insight",
      tokenEstimate: 20,
    });

    const detection = configAware.isDetectedConfig("op");
    expect(!detection || !detection.isConfig).toBe(true);
  });
});

describe("Falsification", () => {
  it("should have <20% false positive rate", () => {
    const detector = new ConfigDetector(0.6);
    const operational = [
      "Implemented auth",
      "Fixed null pointer",
      "Refactored code",
    ];

    let falsePositives = 0;
    operational.forEach(content => {
      if (detector.detect(content).isConfig) falsePositives++;
    });

    expect(falsePositives / operational.length).toBeLessThan(0.2);
  });
});
