/**
 * Complex Cold-Start Falsification Benchmark
 * 
 * Tests: Universal LUV (8 categories) vs Config-only (1 category)
 * 
 * Scenario: Multi-session project where initial setup contains mixed LUV content.
 * Subsequent sessions flood with operational content.
 * Cold start must retrieve critical context from Session 1.
 * 
 * Key Insight: If Universal LUV doesn't outperform Config-only,
 * then non-config LUV categories add complexity without value.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import { LUVDetector, type LUVCategory } from "../predictive/luv-detection";

/** Session memory entry */
export interface SessionMemory {
  sessionId: number;
  content: string;
  category: LUVCategory; // Ground truth for testing
  tokenEstimate: number;
  timestamp: number;
}

/** Retrieval result for scoring */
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

/** Metrics for falsification test */
export interface FalsificationMetrics {
  // Recovery rates for critical Session 1 content
  goalRecoveryRate: number; // % runs where goal recovered
  constraintRecoveryRate: number; // % runs where constraint recovered
  insightRecoveryRate: number; // % runs where insight recovered
  configRecoveryRate: number; // % runs where config recovered
  
  // Overall effectiveness
  avgTokensUsed: number;
  categoryDistribution: Record<LUVCategory, number>;
  
  // Comparison baseline
  strategyName: string;
  runCount: number;
}

/**
 * Config-Only Strategy for comparison
 * Only boosts config category, treats others as operational
 */
export class ConfigOnlyStrategy {
  name = "config_only";
  private detector: LUVDetector;
  private storageFile: string;
  
  constructor() {
    this.detector = new LUVDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "falsification_config_only.jsonl");
  }
  
  private async ensureDir(): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
  }
  
  /**
   * Score content - only config boosted
   */
  scoreContent(content: string): { 
    category: LUVCategory; 
    luvScore: number; 
    finalScore: number;
  } {
    const detection = this.detector.detect(content);
    const category = detection.luvCategory;
    
    // Config-only boost: only config gets 1.3x, everything else 1.0x
    const boost = category === "config" ? 1.3 : 1.0;
    const finalScore = detection.luvScore * boost;
    
    return { category, luvScore: detection.luvScore, finalScore };
  }
  
  async saveSession(memory: SessionMemory): Promise<void> {
    await this.ensureDir();
    await fs.appendFile(this.storageFile, JSON.stringify(memory) + "\n");
  }
  
  async retrieveWithBudget(tokenBudget: number): Promise<RetrievalResult> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    
    const sessions: SessionMemory[] = lines.map(l => JSON.parse(l));
    
    // Score and sort
    const scored = sessions.map(s => ({
      ...s,
      ...this.scoreContent(s.content)
    }));
    
    scored.sort((a, b) => b.finalScore - a.finalScore);
    
    // Select top sessions within budget
    const retrieved: SessionMemory[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0
    };
    
    // Track recovery of critical Session 1 content
    const criticalRecovered = {
      goal: false,
      constraint: false,
      insight: false,
      config: false
    };
    
    for (const session of scored) {
      if (tokensUsed + session.tokenEstimate > tokenBudget) break;
      
      retrieved.push(session);
      tokensUsed += session.tokenEstimate;
      categoriesRetrieved[session.category]++;
      
      // Check if this is Session 1 critical content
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
      criticalContentRecovered: criticalRecovered
    };
  }
  
  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch { /* ignore */ }
  }
}

/**
 * Universal LUV Strategy (8 categories)
 * Uses full category-specific boosts
 */
export class UniversalLUVStrategy {
  name = "universal_luv";
  private detector: LUVDetector;
  private storageFile: string;
  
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
    this.detector = new LUVDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "falsification_universal_luv.jsonl");
  }
  
  private async ensureDir(): Promise<void> {
    await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
  }
  
  scoreContent(content: string): {
    category: LUVCategory;
    luvScore: number;
    finalScore: number;
  } {
    const detection = this.detector.detect(content);
    const category = detection.luvCategory;
    const boost = this.categoryBoosts[category];
    const finalScore = detection.luvScore * boost;
    
    return { category, luvScore: detection.luvScore, finalScore };
  }
  
  async saveSession(memory: SessionMemory): Promise<void> {
    await this.ensureDir();
    await fs.appendFile(this.storageFile, JSON.stringify(memory) + "\n");
  }
  
  async retrieveWithBudget(tokenBudget: number): Promise<RetrievalResult> {
    const data = await fs.readFile(this.storageFile, "utf-8").catch(() => "");
    const lines = data.trim().split("\n").filter(l => l);
    
    const sessions: SessionMemory[] = lines.map(l => JSON.parse(l));
    
    // Score and sort with Universal LUV boosts
    const scored = sessions.map(s => ({
      ...s,
      ...this.scoreContent(s.content)
    }));
    
    scored.sort((a, b) => b.finalScore - a.finalScore);
    
    // Select within budget
    const retrieved: SessionMemory[] = [];
    let tokensUsed = 0;
    const categoriesRetrieved: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0
    };
    
    const criticalRecovered = {
      goal: false,
      constraint: false,
      insight: false,
      config: false
    };
    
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
      criticalContentRecovered: criticalRecovered
    };
  }
  
  async cleanup(): Promise<void> {
    try {
      await fs.unlink(this.storageFile);
    } catch { /* ignore */ }
  }
}

/**
 * Complex Cold-Start Benchmark Runner
 */
export class ComplexColdStartBenchmark {
  private configOnly: ConfigOnlyStrategy;
  private universalLUV: UniversalLUVStrategy;
  
  constructor() {
    this.configOnly = new ConfigOnlyStrategy();
    this.universalLUV = new UniversalLUVStrategy();
  }
  
  /**
   * Generate Session 1: Mixed LUV content (ground truth)
   */
  generateSession1(): SessionMemory[] {
    const timestamp = Date.now();
    return [
      {
        sessionId: 1,
        content: "Goal: Implement user authentication system with role-based access control",
        category: "goal",
        tokenEstimate: 15,
        timestamp
      },
      {
        sessionId: 1,
        content: "Constraint: Must use existing auth service, no external dependencies allowed",
        category: "constraint",
        tokenEstimate: 15,
        timestamp
      },
      {
        sessionId: 1,
        content: "Key insight: Previous attempt failed due to session timeout handling edge cases",
        category: "insight",
        tokenEstimate: 15,
        timestamp
      },
      {
        sessionId: 1,
        content: "Config: AUTH_TIMEOUT=300, MAX_RETRIES=3, ENCRYPTION=aes256",
        category: "config",
        tokenEstimate: 12,
        timestamp
      },
      {
        sessionId: 1,
        content: "Task definition: Refactor auth middleware to support JWT tokens",
        category: "task_definition",
        tokenEstimate: 12,
        timestamp
      },
      {
        sessionId: 1,
        content: "Policy: All auth changes require security team review",
        category: "policy",
        tokenEstimate: 10,
        timestamp
      },
      {
        sessionId: 1,
        content: "Definition: RBAC is defined as role-based access control mechanism",
        category: "definition",
        tokenEstimate: 12,
        timestamp
      }
    ];
  }
  
  /**
   * Generate operational sessions (Sessions 2-10)
   * These have low future value but high volume
   */
  generateOperationalSessions(count: number = 9, entriesPerSession: number = 5): SessionMemory[] {
    const sessions: SessionMemory[] = [];
    const operations = [
      "Fixed bug in component rendering",
      "Updated test suite with new cases",
      "Refactored utility functions",
      "Added logging to debug output",
      "Optimized database query",
      "Fixed linting errors",
      "Updated documentation",
      "Refactored CSS styles",
      "Fixed typo in error message",
      "Added unit test coverage"
    ];
    
    let opIndex = 0;
    for (let sessionId = 2; sessionId <= count + 1; sessionId++) {
      for (let entry = 0; entry < entriesPerSession; entry++) {
        sessions.push({
          sessionId,
          content: operations[opIndex % operations.length]!,
          category: "operational",
          tokenEstimate: 8,
          timestamp: Date.now() + sessionId * 1000 + entry
        });
        opIndex++;
      }
    }
    
    return sessions;
  }
  
  /**
   * Run single falsification test
   */
  async runSingleTest(tokenBudget: number = 50): Promise<{
    configOnly: RetrievalResult;
    universalLUV: RetrievalResult;
  }> {
    // Setup: Save all sessions
    const session1 = this.generateSession1();
    const operational = this.generateOperationalSessions(9, 5);
    
    // Save to both strategies
    for (const memory of [...session1, ...operational]) {
      await this.configOnly.saveSession(memory);
      await this.universalLUV.saveSession(memory);
    }
    
    // Test: Retrieve with limited budget
    const configResult = await this.configOnly.retrieveWithBudget(tokenBudget);
    const universalResult = await this.universalLUV.retrieveWithBudget(tokenBudget);
    
    return {
      configOnly: configResult,
      universalLUV: universalResult
    };
  }
  
  /**
   * Run full falsification benchmark
   */
  async runBenchmark(runs: number = 10, tokenBudget: number = 50): Promise<{ 
    configOnly: FalsificationMetrics;
    universalLUV: FalsificationMetrics;
    falsified: boolean;
    conclusion: string;
  }> {
    // Cleanup first
    await this.configOnly.cleanup();
    await this.universalLUV.cleanup();
    
    const configResults: RetrievalResult[] = [];
    const universalResults: RetrievalResult[] = [];
    
    for (let i = 0; i < runs; i++) {
      // Cleanup between runs
      await this.configOnly.cleanup();
      await this.universalLUV.cleanup();
      
      const result = await this.runSingleTest(tokenBudget);
      configResults.push(result.configOnly);
      universalResults.push(result.universalLUV);
    }
    
    // Calculate metrics
    const configMetrics = this.calculateMetrics(configResults, "config_only", runs);
    const universalMetrics = this.calculateMetrics(universalResults, "universal_luv", runs);
    
    // Falsification check: Universal LUV should improve non-config recovery
    const falsified = 
      universalMetrics.goalRecoveryRate <= configMetrics.goalRecoveryRate &&
      universalMetrics.constraintRecoveryRate <= configMetrics.constraintRecoveryRate &&
      universalMetrics.insightRecoveryRate <= configMetrics.insightRecoveryRate;
    
    const conclusion = falsified
      ? "FALSIFIED: Universal LUV shows no improvement over Config-only. Non-config categories may be noise."
      : "NOT FALSIFIED: Universal LUV shows measurable improvement. Category-specific boosting justified.";
    
    return {
      configOnly: configMetrics,
      universalLUV: universalMetrics,
      falsified,
      conclusion
    };
  }
  
  private calculateMetrics(
    results: RetrievalResult[],
    strategyName: string,
    runCount: number
  ): FalsificationMetrics {
    const goalRecovered = results.filter(r => r.criticalContentRecovered.goal).length;
    const constraintRecovered = results.filter(r => r.criticalContentRecovered.constraint).length;
    const insightRecovered = results.filter(r => r.criticalContentRecovered.insight).length;
    const configRecovered = results.filter(r => r.criticalContentRecovered.config).length;
    
    const avgTokens = results.reduce((s, r) => s + r.totalTokensUsed, 0) / results.length;
    
    const distribution: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0
    };
    
    for (const r of results) {
      for (const [cat, count] of Object.entries(r.categoriesRetrieved)) {
        distribution[cat as LUVCategory] += count;
      }
    }
    
    // Average across runs
    for (const cat of Object.keys(distribution)) {
      distribution[cat as LUVCategory] /= runCount;
    }
    
    return {
      goalRecoveryRate: goalRecovered / runCount,
      constraintRecoveryRate: constraintRecovered / runCount,
      insightRecoveryRate: insightRecovered / runCount,
      configRecoveryRate: configRecovered / runCount,
      avgTokensUsed: avgTokens,
      categoryDistribution: distribution,
      strategyName,
      runCount
    };
  }
  
  async cleanup(): Promise<void> {
    await this.configOnly.cleanup();
    await this.universalLUV.cleanup();
  }
}
