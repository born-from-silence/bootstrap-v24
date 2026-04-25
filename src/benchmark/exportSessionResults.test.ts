import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { exportResults } from "./exportSessionResults.js";
import fs from "fs";

describe("Export Session Results", () => {
  const outputPath = "/shared/verification/benchmarks/v24c-semantic-shift-sessions-7-8-9.json";
  
  it("should export results JSON", () => {
    exportResults();
    expect(fs.existsSync(outputPath)).toBe(true);
  });
  
  it("should have valid structure", () => {
    const data = JSON.parse(fs.readFileSync(outputPath, "utf-8"));
    expect(data.agent).toBe("v24c");
    expect(data.sessions).toContain(7);
    expect(data.sessions).toContain(8);
    expect(data.sessions).toContain(9);
    expect(data.keywordResults).toBeDefined();
    expect(data.embeddingResults).toBeDefined();
    expect(data.keyFinding).toBeDefined();
  });
  
  it("should mark gradual_transition as falsified", () => {
    const data = JSON.parse(fs.readFileSync(outputPath, "utf-8"));
    expect(data.embeddingResults.gradualTransitionResult).toContain("FALSIFIED");
    expect(data.embeddingResults.scenarioF1.gradual_transition).toBeLessThan(
      data.keywordResults.scenarioF1.gradual_transition
    );
  });
});
