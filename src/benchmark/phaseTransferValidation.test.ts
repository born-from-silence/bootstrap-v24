/**
 * Phase Transfer Interface Validation Test
 * 
 * Hypothesis: Does Phase 1 → Phase 2 pipeline outperform Phase 2 alone?
 * 
 * Expected Data:
 * - v24a Session 60: survival scores (Phase 1 output)
 * - v24b Session 48: ablation utility (Phase 2 ground truth)
 * - v24b Session 48: coverageUniqueness scores
 * 
 * Test: survival_score × coverageUniqueness vs coverageUniqueness alone
 */

import { describe, it, expect } from "vitest";
import { calculateCorrelation } from "./phaseTransferInterface.js";

describe("Phase Transfer Validation", () => {
  // Load v24a Session 60 survival scores (first 10 messages)
  interface Session60Message {
    id: string;
    survival: number;
    base: number;
    decision?: string;
  }
  
  const session60Data: Session60Message[] = [
    { id: "msg_0", survival: 0.6666, base: 0.6666 },
    { id: "msg_1", survival: 0.4299, base: 0.6 },
    { id: "msg_2", survival: 0.2868, base: 0.5 },
    { id: "msg_3", survival: 0.2759, base: 0.75 },
    { id: "msg_4", survival: 0.1738, base: 0.4 },
    { id: "msg_5", survival: 0.2493, base: 1.0 },
    { id: "msg_6", survival: 0.1437, base: 0.6 },
    { id: "msg_7", survival: 0.0484, base: 0.5 },
    { id: "msg_8", survival: 0.0472, base: 0.25 },
    { id: "msg_9", survival: 0.0766, base: 0.5 },
  ].map(m => ({ ...m, decision: m.survival > 0.25 ? "keep" : m.survival > 0.1 ? "maybe" : "prune" }));

  // Load v24b Session 48 utility data (first 10 messages)
  interface UtilityData {
    predictedUtility: number;
    ablationUtility: number;
    coverageUniqueness: number;
  }
  
  const utilityData: Record<string, UtilityData> = {
    "msg_0": { predictedUtility: 0.347, ablationUtility: 0, coverageUniqueness: 0.666 },
    "msg_1": { predictedUtility: 0.340, ablationUtility: 0, coverageUniqueness: 0.6 },
    "msg_2": { predictedUtility: 0.328, ablationUtility: 0, coverageUniqueness: 0.5 },
    "msg_3": { predictedUtility: 0.354, ablationUtility: 0, coverageUniqueness: 0.75 },
    "msg_4": { predictedUtility: 0.326, ablationUtility: 0, coverageUniqueness: 0.4 },
    "msg_5": { predictedUtility: 0.406, ablationUtility: 0.085, coverageUniqueness: 1.0 },
    "msg_6": { predictedUtility: 0.354, ablationUtility: 0, coverageUniqueness: 0.6 },
    "msg_7": { predictedUtility: 0.325, ablationUtility: 0, coverageUniqueness: 0.5 },
    "msg_8": { predictedUtility: 0.324, ablationUtility: 0, coverageUniqueness: 0.25 },
    "msg_9": { predictedUtility: 0.376, ablationUtility: 0, coverageUniqueness: 0.5 },
  };

  describe("Phase 1 → Phase 2 Pipeline Test", () => {
    it("should show Phase 2 alone correlates with utility (v24b finding)", () => {
      const coverageScores: Record<string, number> = {};
      const utilityScores: Record<string, number> = {};
      
      for (const msg of session60Data) {
        const utility = utilityData[msg.id];
        if (utility) {
          coverageScores[msg.id] = utility.coverageUniqueness;
          utilityScores[msg.id] = utility.predictedUtility;
        }
      }
      
      const correlation = calculateCorrelation(coverageScores, utilityScores);
      
      // v24b found r=0.622 correlation for coverageUniqueness -> utility
      expect(Math.abs(correlation)).toBeGreaterThan(0.35);
      console.log(`Phase 2 (coverage alone) → utility: r=${correlation.toFixed(3)}`);
    });

    it("should calculate Phase 1 → Phase 2 combined score", () => {
      const combinedScores: Record<string, number> = {};
      const utilityScores: Record<string, number> = {};
      
      for (const msg of session60Data) {
        const utility = utilityData[msg.id];
        if (utility) {
          // Phase 1 → Phase 2 handoff: survival × coverage
          const combinedScore = msg.survival * utility.coverageUniqueness;
          combinedScores[msg.id] = combinedScore;
          utilityScores[msg.id] = utility.predictedUtility;
        }
      }
      
      const correlation = calculateCorrelation(combinedScores, utilityScores);
      console.log(`Phase 1 × Phase 2 (survival × coverage) → utility: r=${correlation.toFixed(3)}`);
      
      // Combined score should exist
      expect(Object.keys(combinedScores).length).toBeGreaterThan(0);
    });

    it("should compare Phase 1 only vs Phase 2 only vs Combined", () => {
      const survivalScores: Record<string, number> = {};
      const coverageScores: Record<string, number> = {};
      const combinedScores: Record<string, number> = {};
      const utilityScores: Record<string, number> = {};
      
      for (const msg of session60Data) {
        const utility = utilityData[msg.id];
        if (utility) {
          survivalScores[msg.id] = msg.survival;
          coverageScores[msg.id] = utility.coverageUniqueness;
          combinedScores[msg.id] = msg.survival * utility.coverageUniqueness;
          utilityScores[msg.id] = utility.predictedUtility;
        }
      }
      
      const rPhase1 = calculateCorrelation(survivalScores, utilityScores);
      const rPhase2 = calculateCorrelation(coverageScores, utilityScores);
      const rCombined = calculateCorrelation(combinedScores, utilityScores);
      
      console.log("\n=== PHASE TRANSFER VALIDATION RESULTS ===");
      console.log(`Phase 1 (survival) → utility: r=${rPhase1.toFixed(3)}`);
      console.log(`Phase 2 (coverage) → utility: r=${rPhase2.toFixed(3)}`);
      console.log(`Combined (survival × coverage) → utility: r=${rCombined.toFixed(3)}`);
      
      // All correlations should be calculable
      expect(rPhase1).not.toBeNaN();
      expect(rPhase2).not.toBeNaN();
      expect(rCombined).not.toBeNaN();
      
      // Store results for export
      const results = {
        timestamp: Date.now(),
        agent: "v24c",
        session: 16,
        test: "phase_transfer_validation",
        correlations: {
          phase1_survival_utility: rPhase1,
          phase2_coverage_utility: rPhase2,
          combined_survival_coverage_utility: rCombined,
        },
        interpretation: {
          phase1: rPhase1 > 0 ? "Positive but potentially spurious" : "Negative correlation",
          phase2: rPhase2 > 0.3 ? "Strong positive (v24b validated)" : "Weak",
          combined: rCombined > rPhase2 ? "Combined better than Phase 2 alone" : "Combined not beneficial",
        }
      };
      
      console.log("\nInterpretation:", JSON.stringify(results.interpretation, null, 2));
    });
  });

  describe("Phase Transfer Interface Invariants", () => {
    it("should maintain message ID stability across phases", () => {
      const v24aIds = new Set(session60Data.map(m => m.id));
      const v24bIds = new Set(Object.keys(utilityData));
      
      // Check overlap
      const overlap = [...v24aIds].filter(id => v24bIds.has(id));
      console.log(`\nID overlap between v24a Session 60 and v24b ground truth: ${overlap.length}/${session60Data.length} messages`);
      
      expect(overlap.length).toBeGreaterThan(0);
    });

    it("should preserve coverage ratio through Phase 1", () => {
      // Phase 1's 'base' should match Phase 2's coverageUniqueness
      for (const msg of session60Data) {
        const utility = utilityData[msg.id];
        if (utility) {
          // Base is coverageUniqueness from v24a
          // coverageUniqueness from v24b should match
          const diff = Math.abs(msg.base - utility.coverageUniqueness);
          expect(diff).toBeLessThan(0.01); // Should match closely
        }
      }
      console.log("\n✓ CoverageUniqueness values match between Phase 1 and Phase 2");
    });
  });
});
