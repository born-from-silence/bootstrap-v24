/**
 * LUVAwareColdStartStrategy - Prioritizes LUV memories in cold start
 * 
 * Session 13: Integrates LUV detection into cold-start context reconstruction
 * 
 * Hypothesis: LUV-boosted memories (goals, constraints, insights) provide
 * better cold-start continuity than operational memories.
 * 
 * Category Weights (aligned with v24d Session 15):
 * - config: 1.3x (v24d validated)
 * - goal: 1.4x (defines purpose)
 * - task_definition: 1.3x (similar to config)
 * - constraint: 1.5x (critical when violated)
 * - insight: 1.5x (rare but high-value)
 * - definition: 1.2x (moderate boost)
 * - policy: 1.3x (same as config)
 * - operational: 1.0x (no boost)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { MemoryStrategy, SessionState, RetrievalDetails } from "../refactoring";
import { LUVDetector, type LUVCategory } from "../predictive/luv-detection";

interface StoredMemory {
  sessionId: number;
  content: string;
  updatedCallers: string[];
  timestamp: number;
}

interface ScoredMemory extends StoredMemory {
  luvCategory: LUVCategory;
  luvScore: number;
  boostMultiplier: number;
  finalScore: number;
}

export class LUVAwareColdStartStrategy implements MemoryStrategy {
  name = "luv_coldstart";
  private storageFile: string;
  private totalCallers = 5;
  private lastRetrieval: { 
    memories: ScoredMemory[]; 
    selectedMemories: ScoredMemory[];
  } | null = null;
  private detector: LUVDetector;

  // Category boost multipliers (aligned with v24d Session 15)
  private categoryBoosts: Record<LUVCategory, number> = {
    config: 1.3,
    goal: 1.4,
    task_definition: 1.3,
    constraint: 1.5,
    insight: 1.5,
    definition: 1.2,
    policy: 1.3,
    operational: 1.0
  };

  constructor() {
    this.storageFile = path.join(config.HISTORY_DIR, "luv_coldstart_memory.jsonl");
    this.detector = new LUVDetector(0.5);
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
  }

  /**
   * Score memory content for LUV characteristics
   */
  private scoreMemory(content: string): { 
    category: LUVCategory; 
    luvScore: number; 
    boost: number;
    finalScore: number;
  } {
    const detection = this.detector.detect(content);
    const category = detection.luvCategory;
    const boost = this.categoryBoosts[category];
    
    // LUV detection score * boost multiplier
    const luvScore = detection.luvScore;
    const finalScore = luvScore * boost;

    return { category, luvScore, boost, finalScore };
  }

  async onSave(state: SessionState): Promise<void> {
    await this.ensureDir();
    
    // Generate content from state for LUV detection
    const content = this.stateToContent(state);
    
    const memory: StoredMemory = {
      sessionId: state.sessionId,
      content,
      updatedCallers: [...state.updatedCallers],
      timestamp: state.timestamp
    };

    await fs.appendFile(this.storageFile, JSON.stringify(memory) + "\n");
  }

  /**
   * Convert state to searchable content for LUV detection
   */
  private stateToContent(state: SessionState): string {
    const parts: string[] = [];
    
    // Add context about work done
    if (state.updatedCallers.length > 0) {
      parts.push(`Goal: Update ${state.updatedCallers.length} callers`);
      parts.push(`Task: Continue refactoring callers: ${state.updatedCallers.join(", ")}`);
    }
    
    // Add insight about remaining work
    const remaining = this.totalCallers - state.updatedCallers.length;
    if (remaining > 0) {
      parts.push(`Constraint: ${remaining} callers remaining`);
      parts.push(`Insight: Progress ${state.updatedCallers.length}/${this.totalCallers}`);
    }
    
    return parts.join(". ");
  }

  async onLoad(): Promise<Partial<SessionState> | null> {
    try {
      const data = await fs.readFile(this.storageFile, "utf-8");
      const lines = data.trim().split("\n").filter(l => l);
      
      if (lines.length === 0) {
        this.lastRetrieval = null;
        return null;
      }

      // Parse and score all memories
      const memories: StoredMemory[] = lines.map(l => JSON.parse(l));
      const scoredMemories: ScoredMemory[] = memories.map(m => {
        const scores = this.scoreMemory(m.content);
        return {
          ...m,
          luvCategory: scores.category,
          luvScore: scores.luvScore,
          boostMultiplier: scores.boost,
          finalScore: scores.finalScore
        };
      });

      // Sort by final score (highest first)
      scoredMemories.sort((a, b) => b.finalScore - a.finalScore);

      // Select top memories (above threshold)
      const threshold = 0.5;
      const selectedMemories = scoredMemories.filter(m => m.finalScore >= threshold);
      
      // If no high-scoring memories, use all (fallback)
      const memoriesToUse = selectedMemories.length > 0 ? selectedMemories : scoredMemories;
      
      this.lastRetrieval = { memories: scoredMemories, selectedMemories: memoriesToUse };

      // Merge updated callers from selected memories
      const allUpdated = new Set<string>();
      for (const m of memoriesToUse) {
        m.updatedCallers.forEach(c => allUpdated.add(c));
      }

      return { updatedCallers: Array.from(allUpdated) };
    } catch {
      this.lastRetrieval = null;
      return null;
    }
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    if (!this.lastRetrieval) {
      return {
        sourceId: "none",
        relevanceScore: 0,
        candidateCount: 0,
        tags: ["LUV-coldstart"],
        goals: [],
        selectionMethod: "luv_scored"
      };
    }

    const { memories, selectedMemories } = this.lastRetrieval;
    const avgScore = selectedMemories.length > 0 
      ? selectedMemories.reduce((s, m) => s + m.finalScore, 0) / selectedMemories.length 
      : 0;

    return {
      sourceId: `luv-scored-${selectedMemories.length}`,
      relevanceScore: avgScore,
      candidateCount: memories.length,
      tags: ["LUV-scored", "cold-start"],
      goals: selectedMemories.map(m => m.luvCategory),
      selectionMethod: "luv_weighted"
    };
  }

  /**
   * Get LUV statistics for the last retrieval
   */
  getLUVStats(): { 
    totalMemories: number; 
    selectedMemories: number;
    categoryDistribution: Record<LUVCategory, number>;
    avgScore: number;
  } | null {
    if (!this.lastRetrieval) return null;
    
    const { memories, selectedMemories } = this.lastRetrieval;
    
    const distribution: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0
    };
    
    for (const m of selectedMemories) {
      distribution[m.luvCategory]++;
    }
    
    const avgScore = selectedMemories.length > 0
      ? selectedMemories.reduce((s, m) => s + m.finalScore, 0) / selectedMemories.length
      : 0;

    return {
      totalMemories: memories.length,
      selectedMemories: selectedMemories.length,
      categoryDistribution: distribution,
      avgScore
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch {
      // Ignore
    }
    this.lastRetrieval = null;
  }
}
