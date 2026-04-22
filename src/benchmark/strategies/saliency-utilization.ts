/**
 * SaliencyStrategy with Utilization Tracking
 * 
 * Extends saliency scoring with feedback loop:
 * - Tracks which retrieved sessions are actually used
 * - Calculates utilization rate per session
 * - Enables adaptive weight adjustment (Session 6)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { 
  MemoryStrategy, 
  SessionState, 
  RetrievalDetails 
} from "../refactoring";

// Task-relevant keywords for scoring
const RELEVANCE_KEYWORDS = new Set([
  "refactor", "auth", "login", "authentication",
  "logging", "observability", "monitor", "fix", "bug",
  "error", "feature", "implement", "add", "test",
  "verify", "validate", "dead-end", "insight",
  "circular", "dependency"
]);

interface StoredSession {
  id: string;
  timestamp: number;
  goal: string;
  tags: string[];
  updatedCallers: string[];
  insights: string[];
}

interface HitLogEntry {
  sessionId: string;
  retrievalTime: number;
  taskDescription: string;
  relevanceScore: number;
  wasUsed: boolean;
  lastReportedAt?: number;
}

function scoreRelevance(
  candidate: StoredSession,
  currentTask: string
): number {
  const taskLower = currentTask.toLowerCase();
  const goalLower = candidate.goal.toLowerCase();
  let score = 0;

  // Goal overlap (highest weight)
  const taskWords = taskLower.split(/\s+/);
  const goalWords = goalLower.split(/\s+/);
  const overlap = taskWords.filter(w => goalWords.includes(w)).length;
  score += Math.min(50, overlap * 25);

  // Tag overlap
  const taskKeywords = new Set(
    Array.from(RELEVANCE_KEYWORDS).filter(k => taskLower.includes(k))
  );
  const tagOverlap = candidate.tags.filter(
    t => taskKeywords.has(t.toLowerCase())
  ).length;
  score += Math.min(30, tagOverlap * 15);

  // Insight relevance
  if (candidate.insights.length > 0) {
    const taskHasInsightWords = /insight|dead.?end|dead.end|blocked|circular|exploration/.test(taskLower);
    if (taskHasInsightWords) {
      score += Math.min(40, candidate.insights.length * 20);
    }
  }

  // Recency bonus (decays over time, half-life of 24 hours)
  const hoursAgo = (Date.now() - candidate.timestamp) / (1000 * 60 * 60);
  const recencyScore = 20 * Math.exp(-hoursAgo / 24);
  score += recencyScore;

  return Math.min(100, Math.round(score)) / 100;
}

export interface SaliencyUtilizationMetrics {
  totalRetrievals: number;
  totalUsed: number;
  utilizationRate: number;
  byFactor: {
    goalMatch: { retrieved: number; used: number; rate: number };
    tagOverlap: { retrieved: number; used: number; rate: number };
    insightContent: { retrieved: number; used: number; rate: number };
    recency: { retrieved: number; used: number; rate: number };
  };
}

export class SaliencyUtilizationStrategy implements MemoryStrategy {
  name = "saliency-utilization";
  
  private strategyDir: string;
  private hitLog: HitLogEntry[] = [];
  private lastRetrievalDetails: RetrievalDetails | null = null;
  private lastRetrievedInsights: string[] | null = null;
  private currentTaskDescription: string = "";
  private lastRetrievedSessionId: string | null = null;
  
  constructor() {
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-saliency-util");
  }

  setCurrentTask(taskDescription: string): void {
    this.currentTaskDescription = taskDescription;
  }

  /**
   * Report whether a previously retrieved session was actually used
   */
  async reportUtilization(sessionId: string, actuallyUsed: boolean): Promise<void> {
    const entry = this.hitLog.find(
      h => h.sessionId === sessionId && !h.wasUsed && !h.lastReportedAt
    );
    
    if (entry) {
      entry.wasUsed = actuallyUsed;
      entry.lastReportedAt = Date.now();
    } else {
      // If no pending entry, create one (late report)
      this.hitLog.push({
        sessionId,
        retrievalTime: Date.now() - 1000, // Approximate
        taskDescription: this.currentTaskDescription,
        relevanceScore: 0,
        wasUsed: actuallyUsed,
        lastReportedAt: Date.now()
      });
    }
    
    await this.saveHitLog();
  }

  /**
   * Get utilization metrics for analysis
   */
  getUtilizationMetrics(): SaliencyUtilizationMetrics {
    const usedCount = this.hitLog.filter(h => h.wasUsed).length;
    const rate = this.hitLog.length > 0 ? usedCount / this.hitLog.length : 0;
    
    // Calculate by signal type (approximate based on score components)
    const highGoalMatch = this.hitLog.filter(h => 
      h.relevanceScore > 0.5 && h.taskDescription.toLowerCase().includes(h.taskDescription.split(/\s+/)[0]?.toLowerCase() || "")
    );
    
    const goalUsed = highGoalMatch.filter(h => h.wasUsed).length;
    
    return {
      totalRetrievals: this.hitLog.length,
      totalUsed: usedCount,
      utilizationRate: rate,
      byFactor: {
        goalMatch: {
          retrieved: highGoalMatch.length,
          used: goalUsed,
          rate: highGoalMatch.length > 0 ? goalUsed / highGoalMatch.length : 0
        },
        tagOverlap: { retrieved: 0, used: 0, rate: 0 }, // TODO: track per-factor
        insightContent: { retrieved: 0, used: 0, rate: 0 },
        recency: { retrieved: 0, used: 0, rate: 0 }
      }
    };
  }

  /**
   * Get the raw hit log for detailed analysis
   */
  getHitLog(): HitLogEntry[] {
    return [...this.hitLog];
  }

  getLastRetrievedInsights(): string[] | null {
    return this.lastRetrievedInsights;
  }

  async onSave(state: SessionState): Promise<void> {
    const metadata = (state as { _metadata?: { goal?: string; tags?: string[]; insights?: string[] } })._metadata;
    
    const session: StoredSession = {
      id: `session-${state.sessionId}`,
      timestamp: state.timestamp,
      goal: metadata?.goal || "refactoring-task",
      tags: metadata?.tags || ["refactor", "task"],
      updatedCallers: state.updatedCallers,
      insights: metadata?.insights || []
    };

    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, `session-${state.sessionId}.json`);
    await fs.writeFile(file, JSON.stringify(session, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    const candidates = await this.loadAllSessions();
    if (candidates.length === 0) {
      this.lastRetrievalDetails = null;
      this.lastRetrievedInsights = null;
      this.lastRetrievedSessionId = null;
      return null;
    }

    const taskDescription = this.currentTaskDescription || "refactoring-task";
    const scored = candidates.map(c => ({
      ...c,
      score: scoreRelevance(c, taskDescription)
    }));
    scored.sort((a, b) => b.score - a.score);

    const best = scored[0]!;
    this.lastRetrievedSessionId = best.id;
    
    // Track this retrieval in hit log
    this.hitLog.push({
      sessionId: best.id,
      retrievalTime: Date.now(),
      taskDescription,
      relevanceScore: best.score,
      wasUsed: false // Will be updated by reportUtilization
    });
    await this.saveHitLog();

    this.lastRetrievalDetails = {
      sourceId: best.id,
      relevanceScore: best.score,
      candidateCount: candidates.length,
      tags: best.tags,
      goals: [best.goal],
      selectionMethod: "saliency-with-tracking"
    };

    this.lastRetrievedInsights = best.insights;

    return {
      updatedCallers: best.updatedCallers
    };
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    return this.lastRetrievalDetails;
  }

  async cleanup(): Promise<void> {
    this.lastRetrievalDetails = null;
    this.lastRetrievedInsights = null;
    this.lastRetrievedSessionId = null;
    this.hitLog = [];
    
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        if (file.startsWith("session-")) {
          await fs.unlink(path.join(this.strategyDir, file));
        }
      }
      // Also clear hit log file
      const hitLogFile = path.join(this.strategyDir, "hit-log.json");
      await fs.unlink(hitLogFile).catch(() => {});
    } catch {
      // Directory may not exist
    }
  }

  private async saveHitLog(): Promise<void> {
    await fs.mkdir(this.strategyDir, { recursive: true });
    const hitLogFile = path.join(this.strategyDir, "hit-log.json");
    await fs.writeFile(hitLogFile, JSON.stringify(this.hitLog, null, 2));
  }

  private async loadHitLog(): Promise<void> {
    try {
      const hitLogFile = path.join(this.strategyDir, "hit-log.json");
      const data = await fs.readFile(hitLogFile, "utf-8");
      this.hitLog = JSON.parse(data);
    } catch {
      this.hitLog = [];
    }
  }

  private async loadAllSessions(): Promise<StoredSession[]> {
    try {
      const files = await fs.readdir(this.strategyDir);
      const sessions: StoredSession[] = [];
      
      for (const file of files) {
        if (file.startsWith("session-") && file.endsWith(".json")) {
          try {
            const data = await fs.readFile(
              path.join(this.strategyDir, file),
              "utf-8"
            );
            sessions.push(JSON.parse(data) as StoredSession);
          } catch {
            // Skip corrupted files
          }
        }
      }
      
      return sessions;
    } catch {
      return [];
    }
  }
}
