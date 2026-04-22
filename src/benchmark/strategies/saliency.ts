/**
 * SaliencyStrategy - Relevance-based memory strategy
 * 
 * Multiple-session retrieval using heuristic scoring.
 * Unlike recency (most recent), selects most *relevant* session
 * based on goal/tag overlap and task keywords.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState } from "../refactoring";

/**
 * Extended session state with metadata for relevance scoring
 */
interface ExtendedSessionState extends SessionState {
  _metadata?: {
    goal?: string;
    tags?: string[];
    taskDescription?: string;
  };
}

interface StoredSession {
  id: string;
  timestamp: number;
  goal: string;
  tags: string[];
  updatedCallers: string[];
}

interface RetrievalDetails {
  sourceId: string;
  relevanceScore: number;
  candidateCount: number;
  tags: string[];
  selectedGoal: string;
}

// Task-relevant keywords for scoring
const RELEVANCE_KEYWORDS = new Set([
  "refactor", "auth", "login", "authentication",
  "logging", "observability", "monitor",
  "fix", "bug", "error",
  "feature", "implement", "add",
  "test", "verify", "validate"
]);

/**
 * Score candidate session against current task description
 * Returns score 0-100 where higher = more relevant
 */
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
  const tagOverlap = candidate.tags.filter(t => 
    taskKeywords.has(t.toLowerCase())
  ).length;
  score += Math.min(30, tagOverlap * 15);

  // Recency bonus (decays over time, half-life of 24 hours)
  const hoursAgo = (Date.now() - candidate.timestamp) / (1000 * 60 * 60);
  const recencyScore = 20 * Math.exp(-hoursAgo / 24);
  score += recencyScore;

  return Math.min(100, Math.round(score));
}

export class SaliencyStrategy implements MemoryStrategy {
  name = "saliency";
  private strategyDir: string;
  private lastRetrievalDetails: RetrievalDetails | null = null;
  private currentTaskDescription: string = "";

  constructor() {
    this.strategyDir = path.join(config.HISTORY_DIR, "benchmark-saliency");
  }

  /**
   * Set the current task description for relevance scoring
   * Call this before onLoad() to establish context
   */
  setCurrentTask(taskDescription: string): void {
    this.currentTaskDescription = taskDescription;
  }

  async onSave(state: SessionState): Promise<void> {
    // Infer metadata from session or use defaults
    const extState = state as ExtendedSessionState;
    const session: StoredSession = {
      id: `session-${state.sessionId}`,
      timestamp: state.timestamp,
      goal: extState._metadata?.goal || "refactoring-task",
      tags: extState._metadata?.tags || ["refactor", "task"],
      updatedCallers: state.updatedCallers
    };

    await fs.mkdir(this.strategyDir, { recursive: true });
    const file = path.join(this.strategyDir, `session-${state.sessionId}.json`);
    await fs.writeFile(file, JSON.stringify(session, null, 2));
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    // Load all candidate sessions
    const candidates = await this.loadAllSessions();
    
    if (candidates.length === 0) {
      this.lastRetrievalDetails = null;
      return null;
    }

    // Score each candidate for relevance
    const taskDescription = this.currentTaskDescription || "refactoring-task";
    const scored = candidates.map(c => ({
      ...c,
      score: scoreRelevance(c, taskDescription)
    }));

    // Sort by relevance score (highest first)
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0]!;

    // Record retrieval details for metrics
    this.lastRetrievalDetails = {
      sourceId: best.id,
      relevanceScore: best.score,
      candidateCount: candidates.length,
      tags: best.tags,
      selectedGoal: best.goal
    };

    return { updatedCallers: best.updatedCallers };
  }

  /**
   * Get details about the last retrieval operation
   * This enables the benchmark to measure relevance correctness
   */
  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    return this.lastRetrievalDetails;
  }

  async cleanup(): Promise<void> {
    this.lastRetrievalDetails = null;
    try {
      const files = await fs.readdir(this.strategyDir);
      for (const file of files) {
        if (file.startsWith("session-")) {
          await fs.unlink(path.join(this.strategyDir, file));
        }
      }
    } catch {
      // Directory may not exist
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
