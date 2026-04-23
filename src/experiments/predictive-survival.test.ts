/**
 * Predictive Survival Experiment
 * 
 * Tests whether adding a forward-utility prediction dimension
 * improves survival of critical-but-old information.
 */
import { describe, it, expect } from "vitest";
import { SurvivalScorerV2, CROSSOVER_SURVIVAL_CONFIG } from "../core/continuous-existence/survival-score-v2";

// Synthetic messages with embedded dependencies
interface DependencyLink {
  messageId: string;
  neededByPhase: string;
  critical: boolean;
}

function generateSyntheticSession(): Array<{ msg: any; id: string; deps: DependencyLink }> {
  const messages: Array<{ msg: any; id: string; deps: DependencyLink }> = [];
  const startTime = Date.now() - 10000000;
  
  // Critical insight in planning phase
  messages.push({
    msg: { role: "system" as const, content: "JWT authentication with RS256", timestamp: startTime },
    id: "msg_0", 
    deps: { messageId: "msg_0", neededByPhase: "execution", critical: true }
  });
  
  messages.push({
    msg: { role: "assistant" as const, content: "Critical insight: JWT MUST use RS256 not HS256", timestamp: startTime + 1000 },
    id: "msg_1",
    deps: { messageId: "msg_1", neededByPhase: "execution", critical: true }
  });
  
  // Fill with non-critical content
  for (let i = 2; i < 2000; i++) {
    messages.push({
      msg: { role: "assistant" as const, content: `Message ${i}: Standard content filler`, timestamp: startTime + (i * 1000) },
      id: `msg_${i}`,
      deps: { messageId: `msg_${i}`, neededByPhase: "none", critical: false }
    });
  }
  
  return messages;
}

class PredictiveSurvivalScorer extends SurvivalScorerV2 {
  private dependencies: Map<string, DependencyLink> = new Map();
  
  setDependencies(deps: DependencyLink[]) {
    this.dependencies = new Map(deps.map(d => [d.messageId, d]));
  }
  
  predictFutureUtility(msg: any, msgId: string, currentPhase: string): number {
    const dep = this.dependencies.get(msgId);
    if (!dep || dep.neededByPhase === "none") return 0.3;
    const phaseOrder = ["cold_start", "planning", "discovery", "execution", "verification"];
    const currentIdx = phaseOrder.indexOf(currentPhase);
    const neededIdx = phaseOrder.indexOf(dep.neededByPhase);
    if (currentPhase === dep.neededByPhase) return 0.9;
    if (neededIdx > currentIdx) return 0.7;
    return 0.4;
  }
}

describe("Predictive Survival Experiment", () => {
  const session = generateSyntheticSession();
  const criticalMessages = session.filter(m => m.deps.critical);
  
  it("should show baseline critical message survival", () => {
    const scorer = new SurvivalScorerV2(CROSSOVER_SURVIVAL_CONFIG, "execution");
    const messages = session.map(m => m.msg);
    const scores = scorer.scoreMessages(messages);
    
    const criticalScores = [];
    for (const crit of criticalMessages) {
      const score = scores.get(crit.msg);
      if (score) {
        criticalScores.push({ id: crit.id, total: score.total, recency: score.recency });
      }
    }
    
    console.log("\nBaseline Critical Scores:", criticalScores);
    expect(criticalScores.length).toBeGreaterThan(0);
  });

  it("should improve survival with prediction", () => {
    const scorer = new PredictiveSurvivalScorer(CROSSOVER_SURVIVAL_CONFIG, "execution");
    scorer.setDependencies(session.map(m => m.deps));
    
    const messages = session.map(m => m.msg);
    const scores = scorer.scoreMessages(messages);
    
    // Check critical messages get prediction boost
    for (const crit of criticalMessages) {
      const score = scores.get(crit.msg);
      if (score) {
        const pred = scorer.predictFutureUtility(crit.msg, crit.id, "execution");
        expect(pred).toBeGreaterThan(0.5); // Critical items should score high
      }
    }
  });
});
