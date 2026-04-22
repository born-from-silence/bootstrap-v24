/**
 * Token-Density 4-Category Strategy
 *
 * NEW approach: Select by value-per-token (score/token_count) to maximize
 * packing efficiency in limited budget.
 *
 * Hypothesis: "Value-per-token selection achieves higher coverage than absolute score"
 *
 * Strategy:
 * 1. Calculate density = score / tokenEstimate for each item
 * 2. Sort ALL items by density (highest first)
 * 3. Greedily pack until budget exhausted
 * 4. Compare category coverage vs confidence-only and diversity-aware
 */
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import { CognitiveCategoryDetector, COGNITIVE_CATEGORY_BOOSTS } from "./cognitive-categories";

type CatType = "declarative" | "episodic" | "procedural" | "operational";

export interface DensitySession {
  sessionId: number;
  content: string;
  cognitiveCategory: CatType;
  tokenEstimate: number;
  finalScore: number;
  timestamp: number;
}

export interface SessionWithDensity extends DensitySession {
  finalScore: number;
  density: number; // score / tokens
}

export class TokenDensityStrategy {
  name = "density_4";
  private detector: CognitiveCategoryDetector;
  private storageFile: string;
  private categoryBoosts: Record<CatType, number>;

  constructor() {
    this.detector = new CognitiveCategoryDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "density_strategy.jsonl");
    this.categoryBoosts = { ...COGNITIVE_CATEGORY_BOOSTS } as Record<CatType, number>;
  }

  setBoosts(boosts: Partial<Record<CatType, number>>) {
    this.categoryBoosts = { ...this.categoryBoosts, ...boosts };
  }

  scoreContent(content: string): { category: CatType; cognitiveScore: number; finalScore: number } {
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

  async saveSession(session: DensitySession): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
    await fs.appendFile(this.storageFile, JSON.stringify(session) + "\n");
  }

  /**
   * Token-density selection
   *
   * NEW: Sort by density (score/token) to maximize packing efficiency
   */
  async retrieveWithBudget(tokenBudget: number): Promise<{
    retrievedSessions: DensitySession[];
    totalTokensUsed: number;
    tokenBudget: number;
    categoriesRetrieved: Record<CatType, number>;
    criticalContentRecovered: Record<CatType, boolean>;
    selectionMethod: string;
    densities: number[]; // Track density values
  }> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    const sessions: DensitySession[] = lines.map(l => JSON.parse(l));

    // Calculate scores and densities
    const withDensity: SessionWithDensity[] = sessions.map(s => {
      const scored = this.scoreContent(s.content);
      const density = scored.finalScore / Math.max(s.tokenEstimate, 1);
      return {
        ...s,
        finalScore: scored.finalScore,
        density
      };
    });

    // Sort by density (highest first) - THE KEY DIFFERENCE
    withDensity.sort((a, b) => b.density - a.density);

    // Greedily pack by density
    const retrieved: DensitySession[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<CatType, number> = {
      declarative: 0,
      episodic: 0,
      procedural: 0,
      operational: 0
    };
    const criticalContentRecovered: Record<CatType, boolean> = {
      declarative: false,
      episodic: false,
      procedural: false,
      operational: false
    };

    const densities: number[] = [];

    for (const session of withDensity) {
      if (tokensUsed + session.tokenEstimate <= tokenBudget) {
        retrieved.push(session);
        tokensUsed += session.tokenEstimate;
        categoriesRetrieved[session.cognitiveCategory]++;
        densities.push(session.density);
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
      selectionMethod: "token_density",
      densities
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch { }
  }
}

/**
 * Confidence-only baseline (for comparison)
 * Same as diversity but without round-robin - pure score ranking
 */
export class ConfidenceOnlyStrategy {
  name = "confidence_4";
  private detector: CognitiveCategoryDetector;
  private storageFile: string;
  private categoryBoosts: Record<CatType, number>;

  constructor() {
    this.detector = new CognitiveCategoryDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "density_strategy.jsonl"); // Shared with density
    this.categoryBoosts = { ...COGNITIVE_CATEGORY_BOOSTS } as Record<CatType, number>;
  }

  setBoosts(boosts: Partial<Record<CatType, number>>) {
    this.categoryBoosts = { ...this.categoryBoosts, ...boosts };
  }

  scoreContent(content: string): { category: CatType; cognitiveScore: number; finalScore: number } {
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

  async saveSession(session: DensitySession): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
    await fs.appendFile(this.storageFile, JSON.stringify(session) + "\n");
  }

  async retrieveWithBudget(tokenBudget: number): Promise<{
    retrievedSessions: DensitySession[];
    totalTokensUsed: number;
    tokenBudget: number;
    categoriesRetrieved: Record<CatType, number>;
    criticalContentRecovered: Record<CatType, boolean>;
    selectionMethod: string;
  }> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    const sessions: DensitySession[] = lines.map(l => JSON.parse(l));

    // Score and sort by finalScore (confidence * boost)
    const scored = sessions.map(s => ({
      ...s,
      finalScore: this.scoreContent(s.content).finalScore
    }));
    scored.sort((a, b) => b.finalScore - a.finalScore);

    // Greedily pack best scores
    const retrieved: DensitySession[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<CatType, number> = {
      declarative: 0,
      episodic: 0,
      procedural: 0,
      operational: 0
    };
    const criticalContentRecovered: Record<CatType, boolean> = {
      declarative: false,
      episodic: false,
      procedural: false,
      operational: false
    };

    for (const session of scored) {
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
      selectionMethod: "confidence_only"
    };
  }

  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch { }
  }
}
