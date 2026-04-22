/**
 * HybridStrategy - Phase-aware format selection
 * 
 * Key Insight (Session 7): Format determines application rate
 *   - Capsules: 95% extraction, 95% application
 *   - L3 abstractions: 80% extraction, 81% application  
 *   - Full sessions: 30% extraction, 29% application
 * 
 * Current strategies fail because they use ONE format.
 * Hybrid stores multiple formats, retrieves based on task phase.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails, SourceFile } from "../refactoring";

interface StoredFormat {
  format: "capsule" | "l3_abstraction" | "raw_session";
  content: unknown;
  tokenCount: number;
  extractionProbability: number; // From Session 7 results
  timestamp: number;
}

interface HybridMemory {
  sessionId: number;
  formats: StoredFormat[];
  updatedCallers: string[];
  totalCallers: number;
  timestamp: number;
}

interface RetrievalRecord {
  sessionId: number;
  phase: "cold_start" | "mid_session" | "deep_work";
  formatSelected: string;
  wasApplied: boolean | null;
  timestamp: number;
}

export class HybridStrategy implements MemoryStrategy {
  name = "hybrid";
  private storageFile: string;
  private logFile: string;
  private totalCallers = 5;
  private lastRetrieval: { sessionId: number; format: string; phase: string } | null = null;
  private retrievalHistory: RetrievalRecord[] = [];
  
  // Format characteristics from Session 7
  private formatCharacteristics: Record<string, { extraction: number; tokens: number; bestPhase: string }> = {
    capsule: { extraction: 0.95, tokens: 50, bestPhase: "cold_start" },
    l3_abstraction: { extraction: 0.80, tokens: 100, bestPhase: "mid_session" },
    raw_session: { extraction: 0.30, tokens: 800, bestPhase: "deep_work" }
  };

  constructor() {
    this.storageFile = path.join(config.HISTORY_DIR, "hybrid_memory.jsonl");
    this.logFile = path.join(config.HISTORY_DIR, "hybrid_retrievals.jsonl");
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
  }

  /**
   * Phase detection: infer task phase from progress state
   * This is the key innovation - we detect phase, not query for relevance
   */
  private detectPhase(updatedCallers: string[]): "cold_start" | "mid_session" | "deep_work" {
    const progress = updatedCallers.length / this.totalCallers;
    
    if (progress === 0) {
      return "cold_start";      // Just started → Need signal clarity
    } else if (progress < 1.0) {
      return "mid_session";     // In progress → Need context + insight
    } else {
      return "deep_work";       // Review/Debug → Need full context
    }
  }

  /**
   * Format selection: Choose format based on detected phase
   * Matches format extraction probability to phase needs
   */
  private selectFormat(phase: "cold_start" | "mid_session" | "deep_work"): string {
    const phasePreferences: Record<string, string[]> = {
      cold_start: ["capsule", "l3_abstraction", "raw_session"],   // Max extraction
      mid_session: ["l3_abstraction", "capsule", "raw_session"],  // Balance
      deep_work: ["raw_session", "l3_abstraction", "capsule"]     // Full context
    };
    
    return phasePreferences[phase][0]!;
  }

  /**
   * Store multiple formats on save
   * Creates semantic "views" of the same session at different granularities
   */
  async onSave(state: SessionState): Promise<void> {
    await this.ensureDir();

    const sessionId = state.sessionId;
    const updatedCount = state.updatedCallers.length;
    const remainingCount = this.totalCallers - updatedCount;

    // Build capsule: high-value insights only
    const capsuleContent = {
      insight: `Completed ${updatedCount}/${this.totalCallers} callers`,
      nextSteps: remainingCount > 0 ? `Update ${remainingCount} remaining` : "Complete",
      keyFinding: updatedCount > 0 ? "Progress made on refactoring" : "Starting task"
    };

    // Build L3 abstraction: structured summary
    const l3Content = {
      summary: `Refactoring session ${sessionId}: ${updatedCount} callers updated`,
      progress: updatedCount / this.totalCallers,
      patterns: ["rename-function", "update-callers"],
      status: remainingCount > 0 ? "partial" : "complete"
    };

    // Raw session: full state (using files as SourceFile array)
    const filesRecord: Record<string, string> = {};
    if (Array.isArray(state.files)) {
      for (const sf of state.files as SourceFile[]) {
        filesRecord[sf.path] = sf.content.slice(0, 500);
      }
    } else if (state.files && typeof state.files === 'object') {
      // Handle object case
      for (const [path, content] of Object.entries(state.files as Record<string, unknown>)) {
        if (typeof content === 'string') {
          filesRecord[path] = content.slice(0, 500);
        } else if (content && typeof content === 'object') {
          const sf = content as { path?: string; content?: string };
          if (sf.content) {
            filesRecord[path] = sf.content.slice(0, 500);
          }
        }
      }
    }

    const rawContent = {
      files: filesRecord,
      updatedCallers: state.updatedCallers,
      timestamp: state.timestamp
    };

    const memory: HybridMemory = {
      sessionId,
      formats: [
        {
          format: "capsule",
          content: capsuleContent,
          tokenCount: 50,
          extractionProbability: 0.95,
          timestamp: state.timestamp
        },
        {
          format: "l3_abstraction",
          content: l3Content,
          tokenCount: 100,
          extractionProbability: 0.80,
          timestamp: state.timestamp
        },
        {
          format: "raw_session",
          content: rawContent,
          tokenCount: 500, // Simulated
          extractionProbability: 0.30,
          timestamp: state.timestamp
        }
      ],
      updatedCallers: [...state.updatedCallers],
      totalCallers: this.totalCallers,
      timestamp: state.timestamp
    };

    await fs.appendFile(this.storageFile, JSON.stringify(memory) + "\n");
  }

  /**
   * Load format based on detected phase
   * The key: detect phase from state, then retrieve matching format
   */
  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const data = await fs.readFile(this.storageFile, "utf-8");
      const lines = data.trim().split("\n").filter(l => l);
      if (lines.length === 0) return null;

      // Parse all stored memories
      const memories: HybridMemory[] = lines.map(l => JSON.parse(l));
      const latest = memories[memories.length - 1]!;

      // Detect phase from progress
      const phase = this.detectPhase(latest.updatedCallers);
      
      // Select format for this phase
      const formatName = this.selectFormat(phase);
      const format = latest.formats.find(f => f.format === formatName);
      
      if (!format) return null;

      this.lastRetrieval = {
        sessionId: latest.sessionId,
        format: formatName,
        phase: phase
      };

      // Log the retrieval
      const record: RetrievalRecord = {
        sessionId: latest.sessionId,
        phase,
        formatSelected: formatName,
        wasApplied: null, // To be reported later
        timestamp: Date.now()
      };
      this.retrievalHistory.push(record);
      await fs.appendFile(this.logFile, JSON.stringify(record) + "\n");

      return { updatedCallers: [...latest.updatedCallers] };
    } catch {
      return null;
    }
  }

  /**
   * Report whether the retrieved format was actually applied
   * This enables per-format utilization tracking (like v24b's work)
   */
  async reportUtilization(applied: boolean): Promise<void> {
    if (this.retrievalHistory.length === 0) return;
    
    const lastRecord = this.retrievalHistory[this.retrievalHistory.length - 1]!;
    lastRecord.wasApplied = applied;
    
    // Update log file (simplification: append corrected record)
    await fs.appendFile(this.logFile, JSON.stringify({
      ...lastRecord,
      wasApplied: applied,
      _type: "utilization_update"
    }) + "\n");
  }

  /**
   * Get per-format utilization metrics
   * Answers: which format gets used most?
   */
  async getFormatUtilization(): Promise<Record<string, { retrieved: number; applied: number; rate: number }>> {
    const metrics: Record<string, { retrieved: number; applied: number; rate: number }> = {};
    
    // Initialize all formats
    for (const format of ["capsule", "l3_abstraction", "raw_session"]) {
      metrics[format] = { retrieved: 0, applied: 0, rate: 0 };
    }

    // Aggregate from history
    for (const record of this.retrievalHistory) {
      const format = record.formatSelected;
      if (!metrics[format]) continue;
      
      metrics[format]!.retrieved++;
      if (record.wasApplied) {
        metrics[format]!.applied++;
      }
    }

    // Calculate rates
    for (const format in metrics) {
      const m = metrics[format]!;
      m.rate = m.retrieved > 0 ? m.applied / m.retrieved : 0;
    }

    return metrics;
  }

  /**
   * Get per-phase accuracy
   * Answers: did we select the right format for each phase?
   */
  async getPhaseAccuracy(): Promise<Record<string, { correct: number; total: number; accuracy: number }>> {
    // Simplified: assume "applied" means correct selection
    const accuracies: Record<string, { correct: number; total: number; accuracy: number }> = {};
    
    for (const record of this.retrievalHistory) {
      const phase = record.phase;
      if (!accuracies[phase]) {
        accuracies[phase] = { correct: 0, total: 0, accuracy: 0 };
      }
      
      accuracies[phase]!.total++;
      if (record.wasApplied) {
        accuracies[phase]!.correct++;
      }
    }

    for (const phase in accuracies) {
      const a = accuracies[phase]!;
      a.accuracy = a.total > 0 ? a.correct / a.total : 0;
    }

    return accuracies;
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrieval) {
      return {
        sourceId: "none",
        relevanceScore: 0,
        candidateCount: 0,
        tags: ["hybrid"],
        goals: [],
        selectionMethod: "phase-based"
      };
    }

    const formatInfo = this.formatCharacteristics[this.lastRetrieval.format];
    return {
      sourceId: `session-${this.lastRetrieval.sessionId}`,
      relevanceScore: formatInfo?.extraction || 0.5,
      candidateCount: 3, // 3 formats available
      tags: [this.lastRetrieval.format, this.lastRetrieval.phase],
      goals: [],
      selectionMethod: `hybrid_phase:${this.lastRetrieval.phase}_format:${this.lastRetrieval.format}`
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch {}
    try {
      await fs.unlink(this.logFile);
    } catch {}
    this.lastRetrieval = null;
    this.retrievalHistory = [];
  }
}
