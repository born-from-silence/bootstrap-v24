/**
 * Diversity-Aware 4-Category Strategy
 * 
 * New approach: Ensure coverage across all 4 categories
 * rather than pure confidence-based competition.
 * 
 * Hypothesis: "Diversity-aware selection improves category coverage"
 * 
 * Strategy: 
 * 1. Apply category boosts
 * 2. Sort within categories
 * 3. Round-robin select from each category
 * 4. Fall back to confidence ranking for remaining budget
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import { 
  CognitiveCategoryDetector, 
  COGNITIVE_CATEGORY_BOOSTS 
} from "./cognitive-categories";

type CatType = "declarative" | "episodic" | "procedural" | "operational";

export interface DiversitySession {
  sessionId: number;
  content: string;
  cognitiveCategory: CatType;
  tokenEstimate: number;
  finalScore: number;
  timestamp: number;
}

export class DiversityAwareStrategy {
  name = "diversity_4";
  private detector: CognitiveCategoryDetector;
  private storageFile: string;
  private categoryBoosts: Record<CatType, number>;
  
  // New: Track category quotas
  private minPerCategory: number = 1;

  constructor() {
    this.detector = new CognitiveCategoryDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "diversity_strategy.jsonl");
    this.categoryBoosts = { ...COGNITIVE_CATEGORY_BOOSTS } as Record<CatType, number>;
  }

  setBoosts(boosts: Partial<Record<CatType, number>>) {
    this.categoryBoosts = { ...this.categoryBoosts, ...boosts };
  }

  scoreContent(content: string): { 
    category: CatType; 
    cognitiveScore: number; 
    finalScore: number 
  } {
    const detection = this.detector.detect(content);
    const detectedCat = detection.category as CatType;
    const boost = this.categoryBoosts[detectedCat];
    const finalScore = detection.confidence * boost;
    return {
      category: detectedCat,
      cognitiveScore: detection.confidence,
      finalScore
    };
  }

  async saveSession(session: DiversitySession): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
    await fs.appendFile(this.storageFile, JSON.stringify(session) + "\n");
  }

  /**
   * Diversity-aware retrieval
   * 
   * New: Round-robin selection to ensure category coverage
   */
  async retrieveWithBudget(tokenBudget: number): Promise<{
    retrievedSessions: DiversitySession[];
    totalTokensUsed: number;
    tokenBudget: number;
    categoriesRetrieved: Record<CatType, number>;
    criticalContentRecovered: Record<CatType, boolean>;
    selectionMethod: string;
  }> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    const sessions: DiversitySession[] = lines.map(l => JSON.parse(l));

    // Score and categorize
    type SessionWithScore = DiversitySession & { finalScore: number };
    const byCategory: Record<CatType, SessionWithScore[]> = {
      declarative: [],
      episodic: [],
      procedural: [],
      operational: []
    };

    for (const session of sessions) {
      const scored = this.scoreContent(session.content);
      byCategory[scored.category].push({
        ...session,
        finalScore: scored.finalScore
      });
    }

    // Sort each category by score
    for (const cat of Object.keys(byCategory) as CatType[]) {
      byCategory[cat].sort((a, b) => b.finalScore - a.finalScore);
    }

    // NEW: Diversity-aware selection
    const retrieved: DiversitySession[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<CatType, number> = {
      declarative: 0, episodic: 0, procedural: 0, operational: 0
    };
    const criticalContentRecovered: Record<CatType, boolean> = {
      declarative: false, episodic: false, procedural: false, operational: false
    };

    // Phase 1: Round-robin diversity selection (ensure coverage)
    let round = 0;
    while (tokensUsed < tokenBudget) {
      let anyAdded = false;
      
      for (const cat of Object.keys(byCategory) as CatType[]) {
        // Pick best remaining from this category
        const available = byCategory[cat].filter(s => 
          !retrieved.some(r => r.sessionId === s.sessionId && r.content === s.content)
        );
        
        if (available.length > 0 && round < this.minPerCategory) {
          const best = available[0]!;
          if (tokensUsed + best.tokenEstimate <= tokenBudget) {
            retrieved.push(best);
            tokensUsed += best.tokenEstimate;
            categoriesRetrieved[cat]++;
            if (best.sessionId === 1) {
              criticalContentRecovered[cat] = true;
            }
            anyAdded = true;
          }
        }
      }
      
      round++;
      if (!anyAdded) break;
    }

    // Phase 2: Fill remaining budget with best scores
    const allRemaining = Object.values(byCategory)
      .flat()
      .filter(s => !retrieved.some(r => r.sessionId === s.sessionId && r.content === s.content))
      .sort((a, b) => b.finalScore - a.finalScore);

    for (const session of allRemaining) {
      if (tokensUsed + session.tokenEstimate <= tokenBudget) {
        retrieved.push(session);
        tokensUsed += session.tokenEstimate;
        categoriesRetrieved[session.cognitiveCategory]++;
        if (session.sessionId === 1) {
          criticalContentRecovered[session.cognitiveCategory] = true;
        }
      }
    }

    return {
      retrievedSessions: retrieved,
      totalTokensUsed: tokensUsed,
      tokenBudget,
      categoriesRetrieved,
      criticalContentRecovered,
      selectionMethod: "diversity_aware"
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch { }
  }
}
