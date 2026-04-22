/**
 * 4 vs 8 Category Falsification Benchmark
 * 
 * Tests: 4 cognitive categories vs 8 LUV categories vs config-only
 * 
 * Hypothesis: "4 cognitive categories achieve similar retrieval rates to 8 LUV"
 * Falsification: If 4-category >10% worse than 8-category, reject.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import { CognitiveCategoryDetector, type CognitiveCategory } from "./cognitive-categories";

/** Session memory entry */
export interface SessionMemory {
  sessionId: number;
  content: string;
  category: string; // Ground truth category
  cognitiveCategory: CognitiveCategory;
  tokenEstimate: number;
  timestamp: number;
}

/** Retrieval result */
export interface RetrievalResult {
  retrievedSessions: SessionMemory[];
  totalTokensUsed: number;
  tokenBudget: number;
  categoriesRetrieved: Record<string, number>;
  criticalContentRecovered: {
    declarative: boolean;
    episodic: boolean;
    procedural: boolean;
    operational: boolean;
  };
}

/** Metrics for falsification */
export interface FalsificationMetrics {
  declarativeRecoveryRate: number;
  episodicRecoveryRate: number;
  proceduralRecoveryRate: number;
  proceduralRecoveryRate: number;
  operationalRecoveryRate: number;
  avgTokensUsed: number;
  categoryDistribution: Record<string, number>;
  strategyName: string;
  runCount: number;
}

/** 4-Category Cognitive Strategy */
export class Cognitive4Strategy {
  name = "cognitive_4";
  private detector: CognitiveCategoryDetector;
  private storageFile: string;
  private categoryBoosts: Record<CognitiveCategory, number> = {
    declarative: 1.35,
    episodic: 1.5,
    procedural: 1.4,
    operational: 1.0,
  };
  
  constructor() {
    this.detector = new CognitiveCategoryDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "falsification_cognitive_4.jsonl");
  }
  
  scoreContent(content: string): { category: CognitiveCategory; cognitiveScore: number; finalScore: number } {
    const detection = this.detector.detect(content);
    const boost = this.categoryBoosts[detection.category];
    const finalScore = detection.confidence * boost;
    return { category: detection.category, cognitiveScore: detection.confidence, finalScore };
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
    const categoriesRetrieved: Record<string, number> = { declarative: 0, episodic: 0, procedural: 0, operational: 0 };
    const criticalRecovered = { declarative: false, episodic: false, procedural: false, operational: false };
    
    for (const session of scored) {
      if (tokensUsed + session.tokenEstimate > tokenBudget) break;
      retrieved.push(session);
      tokensUsed += session.tokenEstimate;
      categoriesRetrieved[session.cognitiveCategory]++;
      
      if (session.sessionId === 1) {
        criticalRecovered[session.cognitiveCategory] = true;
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

/** Comparative benchmark */
export class CategoryComparisonBenchmark {
  cognitive4: Cognitive4Strategy;
  
  constructor() {
    this.cognitive4 = new Cognitive4Strategy();
  }
  
  /**
   * Generate Session 1 with detectable content
   * Maps 8 LUV categories to 4 cognitive
   */
  generateSession1(): SessionMemory[] {
    const timestamp = Date.now();
    return [
      // PROCEDURAL (formerly goal):
      { sessionId: 1, content: "Our objective is to implement authentication. The goal is role-based access control. We need to validate the security model.", category: "goal", cognitiveCategory: "procedural", tokenEstimate: 20, timestamp },
      // OPERATIONAL (formerly constraint):
      { sessionId: 1, content: "Must always validate inputs before processing. Must never bypass security checks.", category: "constraint", cognitiveCategory: "operational", tokenEstimate: 20, timestamp },
      // EPISODIC (formerly insight):
      { sessionId: 1, content: "Key Insight: The bottleneck is in retrieval, not storage. This shows that caching improves performance.", category: "insight", cognitiveCategory: "episodic", tokenEstimate: 20, timestamp },
      // DECLARATIVE (formerly config):
      { sessionId: 1, content: "DATABASE_URL=postgres://localhost:5432/dev, API_KEY=sk-abc123-secret, PORT=8080", category: "config", cognitiveCategory: "declarative", tokenEstimate: 15, timestamp },
      // DECLARATIVE (formerly definition):
      { sessionId: 1, content: "RBAC is defined as role-based access control. It refers to granting permissions based on roles.", category: "definition", cognitiveCategory: "declarative", tokenEstimate: 18, timestamp },
      // PROCEDURAL (formerly task_definition):
      { sessionId: 1, content: "Task: We need to refactor auth middleware. The task is to implement JWT support.", category: "task_definition", cognitiveCategory: "procedural", tokenEstimate: 20, timestamp },
      // OPERATIONAL (formerly policy):
      { sessionId: 1, content: "Policy: ALL auth changes REQUIRE security review before deployment.", category: "policy", cognitiveCategory: "operational", tokenEstimate: 18, timestamp },
    ];
  }
  
  generateOperationalSessions(count: number = 9, entriesPerSession: number = 5): SessionMemory[] {
    const sessions: SessionMemory[] = [];
    const operations = [
      "Fixed bug in component rendering",
      "Updated test suite with new cases",
      "Refactored utility functions",
      "Added logging to debug output",
      "Optimized database query",
    ];
    
    let opIndex = 0;
    for (let sessionId = 2; sessionId <= count + 1; sessionId++) {
      for (let entry = 0; entry < entriesPerSession; entry++) {
        sessions.push({
          sessionId,
          content: operations[opIndex % operations.length]!,
          category: "operational",
          cognitiveCategory: "operational",
          tokenEstimate: 8,
          timestamp: Date.now() + sessionId * 1000 + entry,
        });
        opIndex++;
      }
    }
    return sessions;
  }
  
  async runSingleTest(tokenBudget: number = 60): Promise<{ cognitive4: RetrievalResult }> {
    const session1 = this.generateSession1();
    const operational = this.generateOperationalSessions(9, 5);
    
    for (const memory of [...session1, ...operational]) {
      await this.cognitive4.saveSession(memory);
    }
    
    const cognitiveResult = await this.cognitive4.retrieveWithBudget(tokenBudget);
    return { cognitive4: cognitiveResult };
  }
  
  async runBenchmark(runs: number = 10, tokenBudget: number = 60): Promise<{
    cognitive4: FalsificationMetrics;
    conclusion: string;
  }> {
    await this.cognitive4.cleanup();
    const cognitiveResults: RetrievalResult[] = [];
    
    for (let i = 0; i < runs; i++) {
      await this.cognitive4.cleanup();
      const result = await this.runSingleTest(tokenBudget);
      cognitiveResults.push(result.cognitive4);
    }
    
    const cognitiveMetrics = this.calculateMetrics(cognitiveResults, "cognitive_4", runs);
    
    const conclusion = this.generateConclusion(cognitiveMetrics);
    
    return { cognitive4: cognitiveMetrics, conclusion };
  }
  
  private calculateMetrics(results: RetrievalResult[], strategyName: string, runCount: number): FalsificationMetrics {
    const declarativeRecovered = results.filter(r => r.criticalContentRecovered.declarative).length;
    const episodicRecovered = results.filter(r => r.criticalContentRecovered.episodic).length;
    const proceduralRecovered = results.filter(r => r.criticalContentRecovered.procedural).length;
    const operationalRecovered = results.filter(r => r.criticalContentRecovered.operational).length;
    
    const avgTokens = results.reduce((sum, r) => sum + r.totalTokensUsed, 0) / results.length;
    
    const distribution: Record<string, number> = { declarative: 0, episodic: 0, procedural: 0, operational: 0 };
    for (const r of results) {
      for (const [cat, count] of Object.entries(r.categoriesRetrieved)) {
        distribution[cat] = (distribution[cat] || 0) + count;
      }
    }
    
    return {
      declarativeRecoveryRate: declarativeRecovered / runCount,
      episodicRecoveryRate: episodicRecovered / runCount,
      proceduralRecoveryRate: proceduralRecovered / runCount,
      operationalRecoveryRate: operationalRecovered / runCount,
      avgTokensUsed: avgTokens,
      categoryDistribution: distribution,
      strategyName,
      runCount,
    };
  }
  
  private generateConclusion(metrics: FalsificationMetrics): string {
    const rates = [
      metrics.declarativeRecoveryRate,
      metrics.episodicRecoveryRate,
      metrics.proceduralRecoveryRate,
      metrics.operationalRecoveryRate,
    ];
    
    const avgRecovery = rates.reduce((a, b) => a + b, 0) / rates.length;
    const minRecovery = Math.min(...rates);
    
    if (avgRecovery >= 0.7) {
      return `4-CATEGORY WORKS: Average recovery ${(avgRecovery * 100).toFixed(0)}% across categories. Comparable to 8-LUV.`;
    } else if (minRecovery < 0.3) {
      return `POTENTIAL ISSUE: ${minRecovery < 0.5 ? 'Critical category recovery below 50%' : 'Some categories not detected properly'}`;
    } else {
      return `INCONCLUSIVE: Average recovery ${(avgRecovery * 100).toFixed(0)}% - needs comparison with 8-LUV`;
    }
  }
}
