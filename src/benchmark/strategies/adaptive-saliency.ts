/**
 * Adaptive Saliency Weight Learning
 * 
 * Learns factor weights based on actual utilization outcomes.
 * Key question: Do learned weights outperform fixed weights?
 * 
 * Hypothesis: Weights that correlate with actual utilization
 * predict future utilization better than hand-tuned weights.
 * 
 * Session 7: Tests v24a's predictive scoring fit with factor learning.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";

interface FactorWeights {
  goalMatch: number;
  insightContent: number;
  tagOverlap: number;
  recency: number;
}

interface FactorScores {
  goalMatch: number;
  tagOverlap: number;
  insightContent: number;
  recency: number;
}

interface LearningRecord {
  sessionId: string;
  timestamp: number;
  factorScores: FactorScores;
  saliencyScore: number;
  wasRetrieved: boolean;
  wasUsed: boolean | null;
  predictedBy: string[];
}

interface WeightUpdate {
  factor: keyof FactorWeights;
  oldWeight: number;
  newWeight: number;
  reason: string;
}

interface AdaptiveMetrics {
  currentWeights: FactorWeights;
  weightHistory: WeightUpdate[];
  perFactorAccuracy: Record<string, { correct: number; total: number; accuracy: number }>;
  totalSessions: number;
  retrievalToUtilizationRate: number;
}

const DEFAULT_WEIGHTS: FactorWeights = {
  goalMatch: 0.4,
  insightContent: 0.3,
  tagOverlap: 0.2,
  recency: 0.1,
};

const MIN_WEIGHT = 0.05;
const MAX_WEIGHT = 0.6;
const LEARNING_RATE = 0.02;
const PREDICTION_THRESHOLD = 0.5;

export class AdaptiveSaliencyStrategy implements MemoryStrategy {
  name = "adaptive-saliency";
  private strategyDir: string;
  private learningLog: LearningRecord[] = [];
  private weights: FactorWeights = { ...DEFAULT_WEIGHTS };
  private weightHistory: WeightUpdate[] = [];
  private currentTaskDescription: string = "";
  private currentTaskTags: string[] = [];
  private lastRetrievedSessionId: string | null = null;

  constructor() {
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-adaptive-saliency");
    this.loadData().catch(() => {});
  }

  async setTaskContext(description: string, tags: string[]): Promise<void> {
    this.currentTaskDescription = description.toLowerCase();
    this.currentTaskTags = tags.map(t => t.toLowerCase());
  }

  scoreContent(content: string): { score: number; factorScores: FactorScores } {
    const factorScores = this.calculateFactorScores(content);
    const score = this.weightedScore(factorScores);
    return { score, factorScores };
  }

  async store(session: SessionState): Promise<void> {
    const sessionFile = path.join(
      this.strategyDir,
      `session-${session.sessionId}.json`
    );
    await fs.mkdir(this.strategyDir, { recursive: true });

    const fullContent = JSON.stringify(session);
    const { score, factorScores } = this.scoreContent(fullContent);

    const data = {
      sessionId: session.sessionId,
      timestamp: session.timestamp,
      saliencyScore: score,
      factorScores,
      callers: session.updatedCallers,
    };

    await fs.writeFile(sessionFile, JSON.stringify(data, null, 2));

    this.learningLog.push({
      sessionId: session.sessionId.toString(),
      timestamp: Date.now(),
      factorScores,
      saliencyScore: score,
      wasRetrieved: false,
      wasUsed: null,
      predictedBy: this.getPredictingFactors(factorScores),
    });
  }

  async retrieve(query: string, _maxResults?: number): Promise<SessionState[]> {
    const sessions = await this.loadAllSessions();
    this.currentTaskDescription = query.toLowerCase();

    const scored = sessions.map(s => {
      const { score, factorScores } = this.scoreContent(JSON.stringify(s));
      return { session: s, score, factorScores };
    });

    scored.sort((a, b) => b.score - a.score);
    
    const topResult = scored[0];
    if (topResult) {
      this.lastRetrievedSessionId = topResult.session.sessionId.toString();
      
      const logEntry = this.learningLog.find(
        l => l.sessionId === this.lastRetrievedSessionId && !l.wasRetrieved
      );
      if (logEntry) {
        logEntry.wasRetrieved = true;
      }
    }

    return scored.slice(0, 3).map(s => ({
      sessionId: s.session.sessionId,
      timestamp: s.session.timestamp,
      updatedCallers: s.session.callers,
      files: [],
    }));
  }

  async onSave(_state: SessionState): Promise<void> {
    await this.saveData();
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    await this.loadData();
    return null;
  }

  async reportApplied(applied: boolean): Promise<void> {
    if (!this.lastRetrievedSessionId) return;

    const record = this.learningLog.find(
      h => h.sessionId === this.lastRetrievedSessionId && 
           h.wasRetrieved && 
           h.wasUsed === null
    );

    if (record) {
      record.wasUsed = applied;
      await this.learnFromOutcome(record);
      await this.saveData();
    }
  }

  private async learnFromOutcome(record: LearningRecord): Promise<void> {
    if (record.wasUsed === null) return;

    for (const factor of Object.keys(this.weights) as (keyof FactorWeights)[]) {
      const predictedUse = record.predictedBy.includes(factor);
      
      let update = 0;
      if (predictedUse && record.wasUsed) {
        update = LEARNING_RATE;
      } else if (predictedUse && !record.wasUsed) {
        update = -LEARNING_RATE * 2;
      } else if (!predictedUse && !record.wasUsed) {
        update = LEARNING_RATE * 0.5;
      } else {
        update = -LEARNING_RATE * 0.5;
      }

      if (update !== 0) {
        const oldWeight = this.weights[factor];
        const newWeight = Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, oldWeight + update));
        
        if (newWeight !== oldWeight) {
          this.weights[factor] = newWeight;
          this.weightHistory.push({
            factor,
            oldWeight,
            newWeight,
            reason: `${predictedUse ? 'predicted' : 'no-pred'} → ${record.wasUsed ? 'used' : 'unused'}`,
          });
        }
      }
    }

    this.normalizeWeights();
  }

  private normalizeWeights(): void {
    const sum = Object.values(this.weights).reduce((a, b) => a + b, 0);
    if (sum > 0) {
      for (const key of Object.keys(this.weights) as (keyof FactorWeights)[]) {
        this.weights[key] = parseFloat((this.weights[key] / sum).toFixed(4));
      }
    }
  }

  getFactorAccuracy(): Record<string, { correct: number; total: number; accuracy: number }> {
    const stats: Record<string, { correct: number; total: number }> = {
      goalMatch: { correct: 0, total: 0 },
      insightContent: { correct: 0, total: 0 },
      tagOverlap: { correct: 0, total: 0 },
      recency: { correct: 0, total: 0 },
    };

    for (const record of this.learningLog) {
      if (record.wasUsed === null) continue;

      for (const factor of Object.keys(stats)) {
        const predicted = record.predictedBy.includes(factor);
        const actual = record.wasUsed;
        
        const correct = predicted === actual;
        stats[factor]!.total++;
        if (correct) stats[factor]!.correct++;
      }
    }

    const result: Record<string, { correct: number; total: number; accuracy: number }> = {};
    for (const [factor, data] of Object.entries(stats)) {
      result[factor] = {
        correct: data.correct,
        total: data.total,
        accuracy: data.total > 0 ? data.correct / data.total : 0,
      };
    }

    return result;
  }

  getMetrics(): AdaptiveMetrics {
    const completedRecords = this.learningLog.filter(r => r.wasUsed !== null);
    const usedCount = completedRecords.filter(r => r.wasUsed).length;
    const retrievalCount = completedRecords.filter(r => r.wasRetrieved).length;

    return {
      currentWeights: { ...this.weights },
      weightHistory: this.weightHistory.slice(-20),
      perFactorAccuracy: this.getFactorAccuracy(),
      totalSessions: this.learningLog.length,
      retrievalToUtilizationRate: retrievalCount > 0 ? usedCount / retrievalCount : 0,
    };
  }

  private calculateFactorScores(content: string): FactorScores {
    const contentLower = content.toLowerCase();
    const words = new Set(contentLower.split(/\s+/));

    const goalWords = new Set(this.currentTaskDescription.split(/\s+/));
    const goalOverlap = [...words].filter(w => goalWords.has(w)).length;
    const goalMatch = Math.min(1, goalOverlap / Math.max(1, goalWords.size));

    const insightMarkers = [
      "therefore", "conclusion", "finding", "hypothesis", "insight",
      "discovered", "realized", "noted", "observed", "result", "analysis"
    ];
    const insightCount = insightMarkers.filter(m => contentLower.includes(m)).length;
    const insightContent = Math.min(1, insightCount / 3);

    const tagOverlap = this.currentTaskTags.length > 0
      ? this.currentTaskTags.filter(t => contentLower.includes(t)).length / this.currentTaskTags.length
      : 0;

    const timestampMatch = contentLower.match(/"timestamp":\s*(\d+)/);
    const recency = timestampMatch 
      ? Math.max(0, 1 - (Date.now() - parseInt(timestampMatch[1])) / (1000 * 60 * 60 * 24 * 7))
      : 0.5;

    return { goalMatch, insightContent, tagOverlap, recency };
  }

  private weightedScore(factors: FactorScores): number {
    return (
      factors.goalMatch * this.weights.goalMatch +
      factors.insightContent * this.weights.insightContent +
      factors.tagOverlap * this.weights.tagOverlap +
      factors.recency * this.weights.recency
    );
  }

  private getPredictingFactors(scores: FactorScores): string[] {
    const predicting: string[] = [];
    for (const [factor, score] of Object.entries(scores)) {
      if (score > PREDICTION_THRESHOLD) {
        predicting.push(factor);
      }
    }
    return predicting;
  }

  private async saveData(): Promise<void> {
    await fs.mkdir(this.strategyDir, { recursive: true });
    
    await fs.writeFile(
      path.join(this.strategyDir, "learning-log.json"),
      JSON.stringify(this.learningLog, null, 2)
    );
    
    await fs.writeFile(
      path.join(this.strategyDir, "weights.json"),
      JSON.stringify({
        current: this.weights,
        history: this.weightHistory,
      }, null, 2)
    );
  }

  private async loadData(): Promise<void> {
    try {
      const weightsFile = path.join(this.strategyDir, "weights.json");
      const weightsData = await fs.readFile(weightsFile, "utf-8");
      const parsed = JSON.parse(weightsData);
      this.weights = parsed.current;
      this.weightHistory = parsed.history || [];
    } catch {
      this.weights = { ...DEFAULT_WEIGHTS };
    }

    try {
      const logFile = path.join(this.strategyDir, "learning-log.json");
      const logData = await fs.readFile(logFile, "utf-8");
      this.learningLog = JSON.parse(logData);
    } catch {
      this.learningLog = [];
    }
  }

  private async loadAllSessions(): Promise<Array<{ sessionId: number; callers: string[]; timestamp: number }>> {
    try {
      const files = await fs.readdir(this.strategyDir);
      const sessions: Array<{ sessionId: number; callers: string[]; timestamp: number }> = [];
      
      for (const file of files) {
        if (file.startsWith("session-") && file.endsWith(".json")) {
          try {
            const data = await fs.readFile(path.join(this.strategyDir, file), "utf-8");
            const parsed = JSON.parse(data);
            sessions.push({
              sessionId: parsed.sessionId,
              callers: parsed.callers,
              timestamp: parsed.timestamp,
            });
          } catch {}
        }
      }
      
      return sessions.sort((a, b) => a.sessionId - b.sessionId);
    } catch {
      return [];
    }
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrievedSessionId) return null;
    const record = this.learningLog[this.learningLog.length - 1];
    if (!record) return null;
    
    return {
      sourceId: this.lastRetrievedSessionId,
      relevanceScore: record.saliencyScore,
      candidateCount: 3,
      tags: Object.entries(record.factorScores)
        .filter(([, v]) => v > 0.5)
        .map(([k]) => k),
      goals: [],
      selectionMethod: "adaptive-saliency",
    };
  }

  async cleanup(): Promise<void> {
    this.learningLog = [];
    this.weightHistory = [];
    this.weights = { ...DEFAULT_WEIGHTS };
    this.lastRetrievedSessionId = null;
    
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        await fs.unlink(path.join(this.strategyDir, file));
      }
    } catch {}
  }
}

export function compareStrategies(
  fixedMetrics: { retrievalCount: number; usedCount: number },
  adaptiveMetrics: { retrievalCount: number; usedCount: number }
): {
  fixedConversionRate: number;
  adaptiveConversionRate: number;
  improvement: number;
  winner: string;
} {
  const fixedRate = fixedMetrics.retrievalCount > 0 
    ? fixedMetrics.usedCount / fixedMetrics.retrievalCount 
    : 0;
  const adaptiveRate = adaptiveMetrics.retrievalCount > 0 
    ? adaptiveMetrics.usedCount / adaptiveMetrics.retrievalCount 
    : 0;
  
  const improvement = fixedRate > 0 ? ((adaptiveRate - fixedRate) / fixedRate) * 100 : 0;
  
  return {
    fixedConversionRate: parseFloat(fixedRate.toFixed(4)),
    adaptiveConversionRate: parseFloat(adaptiveRate.toFixed(4)),
    improvement: parseFloat(improvement.toFixed(2)),
    winner: adaptiveRate > fixedRate ? "adaptive" : fixedRate > adaptiveRate ? "fixed" : "tie",
  };
}
