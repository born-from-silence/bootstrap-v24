import { describe, it, expect } from "vitest";
import { runCalibrationPredictionTest } from "./calibration-prediction-test.js";

describe("Calibration Prediction Test", () => {
  it("should run calibration vs heuristic comparison", async () => {
    const report = await runCalibrationPredictionTest();
    
    expect(report.results).toHaveLength(6);
    expect(report.correlation).toBeDefined();
    expect(report.meanError).toBeDefined();
    
    console.log("\n=== Calibration Prediction Results ===");
    console.log(`Heuristic correlation: ${report.correlation.heuristicToActual.toFixed(3)}`);
    console.log(`Calibrated correlation: ${report.correlation.calibratedToActual.toFixed(3)}`);
    console.log(`Winner: ${report.correlation.winner}`);
    
    // The key finding: did calibration help?
    if (report.correlation.winner === "calibrated") {
      console.log("✅ Calibration OUTPERFORMS heuristic");
    } else if (report.correlation.winner === "heuristic") {
      console.log("⚠️  Heuristic OUTPERFORMS calibration (signals need tuning)");
    } else {
      console.log("⚓  TIE - equivalent performance");
    }
  });
  
  it("should show calibrated scoring differs from heuristic", async () => {
    const report = await runCalibrationPredictionTest();
    
    // At least some tasks should show difference
    let hasSignificantDifference = false;
    for (const result of report.results) {
      const diff = Math.abs(result.heuristicExpected - result.calibratedExpected);
      if (diff > 0.1) {
        hasSignificantDifference = true;
        break;
      }
    }
    
    expect(hasSignificantDifference).toBe(true);
    console.log("✅ Confirmed: Calibration produces different scores than heuristic");
  });
});
