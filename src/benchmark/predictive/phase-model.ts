/**
 * Phase Transition Model
 * 
 * Implements learned (or rule-based) phase transition probabilities.
 * In a production system, this would be trained on historical session data.
 * In the benchmark, we use handcrafted transitions validated against
 * typical task patterns.
 */

import type { PhaseTransitionModel } from "./types";

/** 
 * Hand-crafted transition model for benchmark.
 * Represents common task patterns learned from experience.
 */
export class LearnedPhaseModel implements PhaseTransitionModel {
  /**
   * Phase transitions for "Discovery-Implementation" tasks:
   * setup → explore → dead_end/exploit → integrate → complete
   */
  private transitions: Map<string, { phaseId: string; probability: number }[]> = new Map([
    ["setup", [
      { phaseId: "explore", probability: 0.7 },
      { phaseId: "exploit", probability: 0.2 },
      { phaseId: "dead_end", probability: 0.1 }
    ]],
    ["explore", [
      { phaseId: "exploit", probability: 0.5 },
      { phaseId: "dead_end", probability: 0.3 },
      { phaseId: "explore", probability: 0.2 } // Continue exploring
    ]],
    ["dead_end", [
      { phaseId: "explore", probability: 0.6 },
      { phaseId: "setup", probability: 0.3 }, // Restart
      { phaseId: "complete", probability: 0.1 } // Give up
    ]],
    ["exploit", [
      { phaseId: "integrate", probability: 0.8 },
      { phaseId: "exploit", probability: 0.2 } // Continue exploiting
    ]],
    ["integrate", [
      { phaseId: "complete", probability: 0.9 },
      { phaseId: "explore", probability: 0.1 } // Need more
    ]]
  ]);

  /**
   * Category relevance by phase.
   * Manually designed based on domain knowledge.
   */
  private phaseCategories: Map<string, string[]> = new Map([
    ["setup", ["context", "foundation"]],
    ["explore", ["insight", "context"]],
    ["dead_end", ["insight", "foundation"]], // Insights help avoid
    ["exploit", ["insight", "context"]],
    ["integrate", ["foundation", "insight"]], // Foundation bridges
    ["complete", ["context"]]
  ]);

  predictNextPhases(currentPhase: string): { phaseId: string; probability: number }[] {
    return this.transitions.get(currentPhase) ?? 
      [{ phaseId: "complete", probability: 1.0 }];
  }

  predictRelevantCategories(phaseId: string): string[] {
    return this.phaseCategories.get(phaseId) ?? ["context"];
  }
}

/**
 * "Oracle" model that knows ground truth.
 * Used to validate: can perfect prediction improve retention?
 * If oracle doesn't beat baseline, prediction isn't the problem.
 */
export class OraclePhaseModel implements PhaseTransitionModel {
  constructor(private groundTruth: Map<string, string[]>) {}

  predictNextPhases(currentPhase: string): { phaseId: string; probability: number }[] {
    const nextPhases = this.groundTruth.get(currentPhase) ?? [];
    return nextPhases.map(p => ({ phaseId: p, probability: 1.0 / nextPhases.length }));
  }

  predictRelevantCategories(_phaseId: string): string[] {
    // Oracle doesn't need to predict - uses ground truth
    return [];
  }
}
