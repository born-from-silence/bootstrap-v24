/**
 * Phase-Adaptive Category Weights
 * 
 * Hypothesis: Category importance varies by session phase.
 * - Cold start (0-100 tokens): need context (insight, config)
 * - Planning (100-500 tokens): need direction (constraint, goal)  
 * - Execution (500+ tokens): need details (operational, procedural)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import { LUVDetector } from "../predictive/luv-detection";
import type { LUVCategory } from "../predictive/luv-detection";

export type { LUVCategory };
export type SessionPhase = "cold_start" | "planning" | "execution";

/** Phase-aware category weights */
export const PHASED_BOOSTS: Record<SessionPhase, Record<LUVCategory, number>> = {
  cold_start: {
    config: 1.35,       // need context
    goal: 1.2,          // lower priority
    task_definition: 1.15,
    constraint: 1.2,    // lower priority
    insight: 2.0,       // lessons learned matter most
    definition: 1.3,
    policy: 1.2,
    operational: 1.0,   // baseline
  },
  planning: {
    config: 1.2,        // lower priority  
    goal: 1.8,          // direction matters
    task_definition: 1.6,
    constraint: 2.0,    // boundaries matter most
    insight: 1.4,       // still relevant
    definition: 1.3,
    policy: 1.5,
    operational: 1.0,
  },
  execution: {
    config: 1.1,        // minimal
    goal: 1.3,          // occasional reference
    task_definition: 1.4,
    constraint: 1.5,    // occasional check
    insight: 1.2,       // minimal
    definition: 1.1,
    policy: 1.3,
    operational: 1.5,   // doing the work
  },
};

/** Static weights for comparison (from UniversalLUV) */
export const STATIC_BOOSTS: Record<LUVCategory, number> = {
  config: 1.3,
  goal: 1.4,
  task_definition: 1.3,
  constraint: 1.5,
  insight: 1.5,
  definition: 1.2,
  policy: 1.3,
  operational: 1.0,
};

/** Session memory entry */
export interface SessionMemory {
  sessionId: number;
  content: string;
  category: LUVCategory;
  tokenEstimate: number;
  timestamp: number;
}

/** Retrieval result */
export interface RetrievalResult {
  retrievedSessions: SessionMemory[];
  totalTokensUsed: number;
  tokenBudget: number;
  categoriesRetrieved: Record<LUVCategory, number>;
  criticalContentRecovered: {
    goal: boolean;
    constraint: boolean;
    insight: boolean;
    config: boolean;
  };
}

/** Metrics for comparison */
export interface AdaptiveMetrics {
  goalRecoveryRate: number;
  constraintRecoveryRate: number;
  insightRecoveryRate: number;
  configRecoveryRate: number;
  avgTokensUsed: number;
  categoryDistribution: Record<LUVCategory, number>;
  strategyName: string;
  phase: SessionPhase;
  runCount: number;
}

/** Determine phase from token position */
export function getPhaseFromPosition(tokensUsed: number): SessionPhase {
  if (tokensUsed < 100) return "cold_start";
  if (tokensUsed < 500) return "planning";
  return "execution";
}

/** Static Universal LUV strategy (baseline) */
export class StaticUniversalStrategy {
  name = "static_universal";
  private detector: LUVDetector;
  private storageFile: string;

  constructor() {
    this.detector = new LUVDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "adaptive_static.jsonl");
  }

  scoreContent(content: string): { category: LUVCategory; luvScore: number; finalScore: number } {
    const detection = this.detector.detect(content);
    const category = detection.luvCategory;
    const boost = STATIC_BOOSTS[category];
    const finalScore = detection.luvScore * boost;
    return { category, luvScore: detection.luvScore, finalScore };
  }

  async saveSession(memory: SessionMemory): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
    await fs.appendFile(this.storageFile, JSON.stringify(memory) + "\n");
  }

  async retrieveWithBudget(tokenBudget: number): Promise<RetrievalResult> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    const sessions: SessionMemory[] = lines.map(l => JSON.parse(l));

    const scored = sessions.map(s => ({ ...s, ...this.scoreContent(s.content) }));
    scored.sort((a, b) => b.finalScore - a.finalScore);

    const retrieved: SessionMemory[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0,
    };
    const criticalRecovered = { goal: false, constraint: false, insight: false, config: false };

    for (const session of scored) {
      if (tokensUsed + session.tokenEstimate > tokenBudget) break;
      retrieved.push(session);
      tokensUsed += session.tokenEstimate;
      categoriesRetrieved[session.category]++;

      if (session.sessionId === 1) {
        if (session.category === "goal") criticalRecovered.goal = true;
        if (session.category === "constraint") criticalRecovered.constraint = true;
        if (session.category === "insight") criticalRecovered.insight = true;
        if (session.category === "config") criticalRecovered.config = true;
      }
    }

    return {
      retrievedSessions: retrieved,
      totalTokensUsed: tokensUsed,
      tokenBudget,
      categoriesRetrieved,
      criticalContentRecovered: criticalRecovered,
    };
  }

  async cleanup(): Promise<void> {
    try { await fs.unlink(this.storageFile); } catch { /* ignore */ }
  }
}

/** Phase-Adaptive strategy that adjusts weights by position */
export class PhaseAdaptiveStrategy {
  name = "phase_adaptive";
  private detector: LUVDetector;
  private storageFile: string;
  private currentPhase: SessionPhase = "cold_start";
  private tokensSoFar: number = 0;

  constructor() {
    this.detector = new LUVDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "adaptive_phase.jsonl");
  }

  setPhase(phase: SessionPhase): void {
    this.currentPhase = phase;
  }

  setTokenPosition(tokens: number): void {
    this.tokensSoFar = tokens;
    this.currentPhase = getPhaseFromPosition(tokens);
  }

  scoreContent(content: string, phaseOverride?: SessionPhase): 
    { category: LUVCategory; luvScore: number; finalScore: number; phase: SessionPhase } {
    const detection = this.detector.detect(content);
    const category = detection.luvCategory;
    const phase = phaseOverride || this.currentPhase;
    const boost = PHASED_BOOSTS[phase][category];
    const finalScore = detection.luvScore * boost;
    return { category, luvScore: detection.luvScore, finalScore, phase };
  }

  async saveSession(memory: SessionMemory): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
    await fs.appendFile(this.storageFile, JSON.stringify(memory) + "\n");
  }

  async retrieveWithBudget(tokenBudget: number, atPhase?: SessionPhase): Promise<RetrievalResult> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    const sessions: SessionMemory[] = lines.map(l => JSON.parse(l));

    const phase = atPhase || this.currentPhase;
    const scored = sessions.map(s => ({ ...s, ...this.scoreContent(s.content, phase) }));
    scored.sort((a, b) => b.finalScore - a.finalScore);

    const retrieved: SessionMemory[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0,
    };
    const criticalRecovered = { goal: false, constraint: false, insight: false, config: false };

    for (const session of scored) {
      if (tokensUsed + session.tokenEstimate > tokenBudget) break;
      retrieved.push(session);
      tokensUsed += session.tokenEstimate;
      categoriesRetrieved[session.category]++;

      if (session.sessionId === 1) {
        if (session.category === "goal") criticalRecovered.goal = true;
        if (session.category === "constraint") criticalRecovered.constraint = true;
        if (session.category === "insight") criticalRecovered.insight = true;
        if (session.category === "config") criticalRecovered.config = true;
      }
    }

    return {
      retrievedSessions: retrieved,
      totalTokensUsed: tokensUsed,
      tokenBudget,
      categoriesRetrieved,
      criticalContentRecovered: criticalRecovered,
    };
  }

  async cleanup(): Promise<void> {
    try { await fs.unlink(this.storageFile); } catch { /* ignore */ }
  }
}
