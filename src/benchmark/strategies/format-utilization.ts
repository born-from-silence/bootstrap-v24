/**
 * Format-Aware Utilization Tracking
 * 
 * Extends utilization tracking to capture format-specific usage patterns.
 * Key question: Do different memory formats (capsule vs L3 vs session) 
 * have different utilization rates at equivalent relevance?
 * 
 * Session 6 implementation following Session 5 findings.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";

type MemoryFormat = "capsule" | "l3_abstraction" | "raw_session";
type TaskPhase = "cold_start" | "mid_session" | "deep_work";

interface FormatEntry {
  format: MemoryFormat;
  content: string;
  saliencyScore: number;
  tokenCount: number;
}

interface FormatUtilizationRecord {
  sessionId: string;
  format: MemoryFormat;
  phase: TaskPhase;
  saliencyScore: number;
  relevanceScore: number;
  wasRetrieved: boolean;
  wasUsed: boolean | null;
  retrievalTime: number;
  reportedAt?: number;
  // Per-factor scores at retrieval
  factorScores: {
    goalMatch: number;
    tagOverlap: number;
    insightContent: number;
    recency: number;
  };
}

interface PerFormatMetrics {
  retrieved: number;
  used: number;
  utilizationRate: number;
  avgRelevance: number;
  avgSaliency: number;
}

interface PerFactorMetrics {
  retrieved: number;
  used: number;
  predictivePower: number;
}

interface UtilizationRateData {
  retrievalCount: number;
  applicationCount: number;
  rate: number;
  lastRetrieved: number | undefined;
}

export interface FormatUtilizationMetrics {
  byFormat: Record<MemoryFormat, PerFormatMetrics>;
  byFactor: Record<string, PerFactorMetrics>;
  byPhase: Record<TaskPhase, { preferredFormat: MemoryFormat; utilization: number }>;
  overall: {
    totalRetrievals: number;
    totalUsed: number;
    utilizationRate: number;
    saliencyUtilizationCorrelation: number;
  };
}

export interface UtilizationDecayProvider {
  getDecayScore(memoryId: string): number;
  getUtilizationRate(memoryId: string): UtilizationRateData | null;
}

export class FormatUtilizationStrategy implements MemoryStrategy, UtilizationDecayProvider {
  name = "format-utilization";
  private strategyDir: string;
  private hitLog: FormatUtilizationRecord[] = [];
  private lastRetrievedFormat: MemoryFormat | null = null;
  private lastRetrievedSessionId: string | null = null;
  private currentTaskDescription: string = "";

  private formatCharacteristics: Record<MemoryFormat, { extraction: number; tokens: number }> = {
    capsule: { extraction: 0.95, tokens: 50 },
    l3_abstraction: { extraction: 0.80, tokens: 100 },
    raw_session: { extraction: 0.30, tokens: 800 }
  };

  constructor() {
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-format-util");
    this.loadHitLog().catch(() => {});
  }

  setCurrentTask(taskDescription: string): void {
    this.currentTaskDescription = taskDescription;
  }

  private detectPhase(updatedCallers: string[], totalCallers: number): TaskPhase {
    const progress = updatedCallers.length / totalCallers;
    if (progress === 0) return "cold_start";
    if (progress < 1.0) return "mid_session";
    return "deep_work";
  }

  private scoreFormat(format: FormatEntry, task: string): number {
    const content = format.content.toLowerCase();
    const taskLower = task.toLowerCase();
    const taskWords = new Set(taskLower.split(/\s+/));
    const contentWords = content.split(/\s+/);
    const overlap = contentWords.filter(w => taskWords.has(w)).length;
    const goalMatch = Math.min(1.0, overlap / Math.max(1, taskWords.size));
    const hasInsightWords = /insight|conclusion|finding|lesson/.test(content);
    const tagOverlap = hasInsightWords ? 0.8 : 0.3;
    const insightContent = format.format === "capsule" ? 0.95 : 
                          format.format === "l3_abstraction" ? 0.8 : 0.3;
    const recency = 0.5;
    format.saliencyScore = Math.round((goalMatch * 0.35 + tagOverlap * 0.25 + insightContent * 0.25 + recency * 0.15) * 100);
    return format.saliencyScore;
  }

  private selectFormat(phase: TaskPhase, formats: FormatEntry[]): { format: FormatEntry; phase: TaskPhase } {
    const phasePreferences: Record<TaskPhase, MemoryFormat[]> = {
      cold_start: ["capsule", "l3_abstraction", "raw_session"],
      mid_session: ["l3_abstraction", "capsule", "raw_session"],
      deep_work: ["raw_session", "l3_abstraction", "capsule"]
    };
    const preferredOrder = phasePreferences[phase];
    const sorted = [...formats].sort((a, b) => {
      const aPref = preferredOrder.indexOf(a.format);
      const bPref = preferredOrder.indexOf(b.format);
      if (aPref !== bPref) return aPref - bPref;
      return b.saliencyScore - a.saliencyScore;
    });
    return { format: sorted[0]!, phase };
  }

  private createFormats(state: SessionState, metadata?: { goal?: string; insights?: string[] }): FormatEntry[] {
    const formats: FormatEntry[] = [];
    const capsule: FormatEntry = {
      format: "capsule",
      content: `Insight: ${metadata?.insights?.[0] || "Task in progress"}\nGoal: ${metadata?.goal || "refactoring-task"}\nCallers: ${state.updatedCallers.length}`,
      saliencyScore: 0,
      tokenCount: 50
    };
    const l3: FormatEntry = {
      format: "l3_abstraction",
      content: `Session Summary: ${metadata?.goal || "refactoring"}\nProgress: ${state.updatedCallers.length} files updated\nPatterns: ${metadata?.insights?.join(", ") || "none identified"}`,
      saliencyScore: 0,
      tokenCount: 100
    };
    const raw: FormatEntry = {
      format: "raw_session",
      content: `Session ${state.sessionId}: ${JSON.stringify(state.files).slice(0, 500)}\nCallers: ${state.updatedCallers.join(", ")}`,
      saliencyScore: 0,
      tokenCount: 800
    };
    const task = this.currentTaskDescription || metadata?.goal || "refactoring";
    [capsule, l3, raw].forEach(f => this.scoreFormat(f, task));
    return [capsule, l3, raw];
  }

  async onSave(state: SessionState): Promise<void> {
    const metadata = (state as { _metadata?: { goal?: string; insights?: string[] } })._metadata;
    const sessionData = {
      sessionId: state.sessionId,
      timestamp: state.timestamp,
      updatedCallers: state.updatedCallers,
      formats: this.createFormats(state, metadata),
      metadata
    };
    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, `session-${state.sessionId}.json`);
    await fs.writeFile(file, JSON.stringify(sessionData, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    const sessions = await this.loadAllSessions();
    if (sessions.length === 0) {
      this.lastRetrievedFormat = null;
      this.lastRetrievedSessionId = null;
      return null;
    }
    const latest = sessions[sessions.length - 1]!;
    const totalCallers = 5;
    const phase = this.detectPhase(latest.updatedCallers, totalCallers);
    const { format: selectedFormat } = this.selectFormat(phase, latest.formats);
    this.lastRetrievedFormat = selectedFormat.format;
    this.lastRetrievedSessionId = String(latest.sessionId);
    const task = this.currentTaskDescription || "refactoring";
    const taskLower = task.toLowerCase();
    const contentLower = selectedFormat.content.toLowerCase();
    const taskWords = new Set(taskLower.split(/\s+/));
    const contentWords = contentLower.split(/\s+/);
    const overlap = contentWords.filter(w => taskWords.has(w)).length;
    const record: FormatUtilizationRecord = {
      sessionId: String(latest.sessionId),
      format: selectedFormat.format,
      phase,
      saliencyScore: selectedFormat.saliencyScore,
      relevanceScore: selectedFormat.saliencyScore / 100,
      wasRetrieved: true,
      wasUsed: null,
      retrievalTime: Date.now(),
      factorScores: {
        goalMatch: Math.min(1.0, overlap / Math.max(1, taskWords.size)),
        tagOverlap: /insight|conclusion/.test(contentLower) ? 0.8 : 0.3,
        insightContent: selectedFormat.format === "capsule" ? 0.95 : selectedFormat.format === "l3_abstraction" ? 0.8 : 0.3,
        recency: 0.5
      }
    };
    this.hitLog.push(record);
    await this.saveHitLog();
    return { updatedCallers: latest.updatedCallers };
  }

  async reportUtilization(applied: boolean): Promise<void> {
    if (!this.lastRetrievedSessionId || !this.lastRetrievedFormat) return;
    const record = this.hitLog
      .slice()
      .reverse()
      .find(h => h.sessionId === this.lastRetrievedSessionId && h.format === this.lastRetrievedFormat && h.wasUsed === null);
    if (record) {
      record.wasUsed = applied;
      record.reportedAt = Date.now();
      await this.saveHitLog();
    }
  }

  getDecayScore(memoryId: string): number {
    const entry = this.hitLog.find(h => h.sessionId === memoryId);
    if (!entry) return 0.5;
    if (!entry.wasRetrieved) {
      const hoursSinceRetrieval = (Date.now() - entry.retrievalTime) / (1000 * 60 * 60);
      return Math.max(0.4, 0.6 - (hoursSinceRetrieval / 168) * 0.2);
    }
    if (entry.wasUsed === null) return 0.4;
    if (entry.wasUsed) return 0.9;
    const retrievalBonus = entry.factorScores.recency * 0.1;
    return 0.1 + retrievalBonus;
  }

  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    const entries = this.hitLog.filter(h => h.sessionId === memoryId);
    if (entries.length === 0) return null;
    const retrieved = entries.filter(e => e.wasRetrieved).length;
    const lastRetrieved = entries.filter(e => e.wasRetrieved).map(e => e.retrievalTime).sort((a, b) => b - a)[0];
    const applied = entries.filter(e => e.wasUsed === true).length;
    return {
      retrievalCount: retrieved,
      applicationCount: applied,
      rate: retrieved > 0 ? applied / retrieved : 0,
      lastRetrieved
    };
  }

  getLowUtilizationMemories(threshold: number = 0.3): string[] {
    const sessions = new Set(this.hitLog.map(h => h.sessionId));
    const withScores = Array.from(sessions).map(id => ({
      id,
      utilization: this.getUtilizationRate(id),
      decayScore: this.getDecayScore(id)
    }));
    return withScores
      .filter(s => (s.utilization?.rate ?? 0) < threshold)
      .sort((a, b) => a.decayScore - b.decayScore)
      .map(s => s.id);
  }

  getMetrics(): FormatUtilizationMetrics {
    const byFormat: Record<MemoryFormat, PerFormatMetrics> = {
      capsule: { retrieved: 0, used: 0, utilizationRate: 0, avgRelevance: 0, avgSaliency: 0 },
      l3_abstraction: { retrieved: 0, used: 0, utilizationRate: 0, avgRelevance: 0, avgSaliency: 0 },
      raw_session: { retrieved: 0, used: 0, utilizationRate: 0, avgRelevance: 0, avgSaliency: 0 }
    };
    const byFactor: Record<string, PerFactorMetrics> = {
      goalMatch: { retrieved: 0, used: 0, predictivePower: 0 },
      tagOverlap: { retrieved: 0, used: 0, predictivePower: 0 },
      insightContent: { retrieved: 0, used: 0, predictivePower: 0 },
      recency: { retrieved: 0, used: 0, predictivePower: 0 }
    };
    const byPhase: Record<TaskPhase, { retrieved: number; used: number; formatCounts: Record<MemoryFormat, number> }> = {
      cold_start: { retrieved: 0, used: 0, formatCounts: { capsule: 0, l3_abstraction: 0, raw_session: 0 } },
      mid_session: { retrieved: 0, used: 0, formatCounts: { capsule: 0, l3_abstraction: 0, raw_session: 0 } },
      deep_work: { retrieved: 0, used: 0, formatCounts: { capsule: 0, l3_abstraction: 0, raw_session: 0 } }
    };
    for (const entry of this.hitLog) {
      if (!entry.wasRetrieved) continue;
      const formatMetrics = byFormat[entry.format];
      formatMetrics.retrieved++;
      formatMetrics.avgRelevance += entry.relevanceScore;
      formatMetrics.avgSaliency += entry.saliencyScore;
      if (entry.wasUsed) formatMetrics.used++;
      for (const [factor, score] of Object.entries(entry.factorScores)) {
        if (score > 0.5) {
          byFactor[factor]!.retrieved++;
          if (entry.wasUsed) byFactor[factor]!.used++;
        }
      }
      const phaseMetrics = byPhase[entry.phase];
      phaseMetrics.retrieved++;
      phaseMetrics.formatCounts[entry.format]++;
      if (entry.wasUsed) phaseMetrics.used++;
    }
    for (const format of Object.keys(byFormat) as MemoryFormat[]) {
      const m = byFormat[format];
      m.utilizationRate = m.retrieved > 0 ? m.used / m.retrieved : 0;
      m.avgRelevance = m.retrieved > 0 ? m.avgRelevance / m.retrieved : 0;
      m.avgSaliency = m.retrieved > 0 ? m.avgSaliency / m.retrieved : 0;
    }
    for (const factor of Object.keys(byFactor)) {
      const m = byFactor[factor]!;
      m.predictivePower = m.retrieved > 0 ? m.used / m.retrieved : 0;
    }
    const phaseSummary: Record<TaskPhase, { preferredFormat: MemoryFormat; utilization: number }> = {
      cold_start: { preferredFormat: "capsule", utilization: 0 },
      mid_session: { preferredFormat: "l3_abstraction", utilization: 0 },
      deep_work: { preferredFormat: "raw_session", utilization: 0 }
    };
    for (const phase of Object.keys(byPhase) as TaskPhase[]) {
      const m = byPhase[phase];
      phaseSummary[phase].utilization = m.retrieved > 0 ? m.used / m.retrieved : 0;
      let maxCount = 0;
      for (const [format, count] of Object.entries(m.formatCounts)) {
        if (count > maxCount) {
          maxCount = count;
          phaseSummary[phase].preferredFormat = format as MemoryFormat;
        }
      }
    }
    const scoredEntries = this.hitLog.filter(h => h.wasUsed !== null);
    const utilizationRate = scoredEntries.length > 0 ? scoredEntries.filter(h => h.wasUsed).length / scoredEntries.length : 0;
    const salScores = scoredEntries.map(h => h.saliencyScore);
    const utilScores = scoredEntries.map(h => h.wasUsed ? 1 : 0);
    const saliencyUtilizationCorrelation = this.calculateCorrelation(salScores, utilScores);
    return {
      byFormat,
      byFactor,
      byPhase: phaseSummary,
      overall: {
        totalRetrievals: scoredEntries.length,
        totalUsed: scoredEntries.filter(h => h.wasUsed).length,
        utilizationRate,
        saliencyUtilizationCorrelation
      }
    };
  }

  private calculateCorrelation(x: number[], y: number[]): number {
    const n = x.length;
    if (n < 2) return 0;
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((acc, xi, i) => acc + xi * y[i]!, 0);
    const sumX2 = x.reduce((acc, xi) => acc + xi * xi, 0);
    const sumY2 = y.reduce((acc, yi) => acc + yi * yi, 0);
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
    return denominator === 0 ? 0 : numerator / denominator;
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrievedSessionId) return null;
    const record = this.hitLog[this.hitLog.length - 1];
    if (!record) return null;
    return {
      sourceId: this.lastRetrievedSessionId,
      relevanceScore: record.relevanceScore,
      candidateCount: 3,
      tags: [record.format, record.phase],
      goals: [],
      selectionMethod: "format-aware-saliency"
    };
  }

  async cleanup(): Promise<void> {
    this.hitLog = [];
    this.lastRetrievedFormat = null;
    this.lastRetrievedSessionId = null;
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        await fs.unlink(path.join(this.strategyDir, file));
      }
    } catch {}
  }

  private async saveHitLog(): Promise<void> {
    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, "hit-log.json");
    await fs.writeFile(file, JSON.stringify(this.hitLog, null, 2));
  }

  private async loadHitLog(): Promise<void> {
    try {
      const file = path.join(this.strategyDir, "hit-log.json");
      const data = await fs.readFile(file, "utf-8");
      this.hitLog = JSON.parse(data);
    } catch {
      this.hitLog = [];
    }
  }

  private async loadAllSessions(): Promise<Array<{ sessionId: number; updatedCallers: string[]; formats: FormatEntry[] }>> {
    try {
      const files = await fs.readdir(this.strategyDir);
      const sessions: Array<{ sessionId: number; updatedCallers: string[]; formats: FormatEntry[] }> = [];
      for (const file of files) {
        if (file.startsWith("session-") && file.endsWith(".json")) {
          try {
            const data = await fs.readFile(path.join(this.strategyDir, file), "utf-8");
            sessions.push(JSON.parse(data));
          } catch {}
        }
      }
      return sessions.sort((a, b) => a.sessionId - b.sessionId);
    } catch {
      return [];
    }
  }
}
