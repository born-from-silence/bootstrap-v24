import { describe, it, expect, beforeEach } from "vitest";
import { FairGraphConfidenceBenchmark } from "./graph-confidence-benchmark-v2.js";
import * as fs from "fs";

describe("FairGraphConfidenceBenchmark", () => {
  const testDir = "/tmp/test-fair-benchmark";

  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  it("should run all four strategies", { timeout: 30000 }, async () => {
    const benchmark = new FairGraphConfidenceBenchmark(testDir);
    const results = await benchmark.runBenchmark();

    expect(results.size).toBe(4);
    expect(results.has("confidence")).toBe(true);
    expect(results.has("connectivity")).toBe(true);
    expect(results.has("combined")).toBe(true);
    expect(results.has("recency")).toBe(true);
  });

  it("should return valid metrics for each strategy", { timeout: 30000 }, async () => {
    const benchmark = new FairGraphConfidenceBenchmark(testDir);
    const results = await benchmark.runBenchmark();

    for (const [strategy, result] of results) {
      expect(result.strategy).toBe(strategy.toUpperCase());
      expect(result.precisionAt5).toBeGreaterThanOrEqual(0);
      expect(result.precisionAt5).toBeLessThanOrEqual(1);
      expect(result.coverageOfOptimal).toBeGreaterThanOrEqual(0);
      expect(result.coverageOfOptimal).toBeLessThanOrEqual(1);
      expect(result.paretoCount).toBeGreaterThanOrEqual(0);
      expect(result.paretoCount).toBeLessThanOrEqual(5);
      expect(result.alignmentScore).toBeGreaterThanOrEqual(0);
      expect(result.alignmentScore).toBeLessThanOrEqual(1);
    }
  });

  it("combined should capture Pareto sessions", { timeout: 30000 }, async () => {
    const benchmark = new FairGraphConfidenceBenchmark(testDir);
    const results = await benchmark.runBenchmark();

    const combined = results.get("combined")!;
    const confidence = results.get("confidence")!;
    const connectivity = results.get("connectivity")!;

    // Combined should be competitive on Pareto count
    expect(combined.paretoCount).toBeGreaterThanOrEqual(
      Math.min(confidence.paretoCount, connectivity.paretoCount)
    );
  });
});
