/**
 * Complex Cold-Start Falsification Benchmark
 *
 * Tests: Universal LUV (8 categories) vs Config-only (1 category)
 *
 * Session 15: Content uses MULTIPLE patterns per category to exceed threshold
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
  goalRecoveryRate: number;
  constraintRecoveryRate: number;
  insightRecoveryRate: number;
  configRecoveryRate: number;
  avgTokensUsed: number;
  categoryDistribution: Record<LUVCategory, number>;
  strategyName: string;
  runCount: number;
}

export class ConfigOnlyStrategy {
  name = "config_only";
  private detector: LUVDetector;
  private storageFile: string;

  constructor() {
    this.detector = new LUVDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "falsification_config_only.jsonl");
  }

  scoreContent(content: string): {
    category: LUVCategory;
    luvScore: number;
    finalScore: number;
  } {
    const detection = this.detector.detect(content);
    const category = detection.luvCategory;
    const boost = category === "config" ? 1.3 : 1.0;
    const finalScore = detection.luvScore * boost;
    return {
      category,
      luvScore: detection.luvScore,
      finalScore
    };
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
    const categoriesRetrieved: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0
    };

    const criticalRecovered = { goal: false, constraint: false, insight: false, config: false };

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
    try { await fs.unlink(this.storageFile); } catch { /* ignore */ }
  }
}

export class UniversalLUVStrategy {
  name = "universal_luv";
  private detector: LUVDetector;
  private storageFile: string;
  private categoryBoosts: Record<LUVCategory, number> = {
    config: 1.3, goal: 1.4, task_definition: 1.3, constraint: 1.5,
    insight: 1.5, definition: 1.2, policy: 1.3, operational: 1.0
  };

  constructor() {
    this.detector = new LUVDetector(0.5);
    this.storageFile = path.join(config.HISTORY_DIR, "falsification_universal_luv.jsonl");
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
    return {
      category,
      luvScore: detection.luvScore,
      finalScore
    };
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
    const categoriesRetrieved: Record<LUVCategory, number> = {
      config: 0, goal: 0, task_definition: 0, constraint: 0,
      insight: 0, definition: 0, policy: 0, operational: 0
    };

    const criticalRecovered = { goal: false, constraint: false, insight: false, config: false };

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
    try { await fs.unlink(this.storageFile); } catch { /* ignore */ }
  }
}

export class ComplexColdStartBenchmark {
  private configOnly: ConfigOnlyStrategy;
  private universalLUV: UniversalLUVStrategy;

  constructor() {
    this.configOnly = new ConfigOnlyStrategy();
    this.universalLUV = new UniversalLUVStrategy();
  }

  /**
   * Generate Session 1 with detectable LUV content
   * KEY: Each category uses MULTIPLE patterns to exceed 0.6 threshold
   * Score normalization: total / 2.0, so need total >= 1.2
   */
  generateSession1(): SessionMemory[] {
    const timestamp = Date.now();
    return [
      // GOAL: "our objective is" (0.8) + "goal is" (0.95) + "task goal" (0.95) = 2.7/2 = 1.35
      {
        sessionId: 1,
        content: "Our objective is to implement authentication. The goal is role-based access control for the system. The aim of this task is to validate the security model.",
        category: "goal",
        tokenEstimate: 20,
        timestamp
      },
      // CONSTRAINT: "must always" (0.9) + "must always never" (0.9) + "whenever" (0.75) = 2.55/2 = 1.275
      {
        sessionId: 1,
        content: "Must always validate inputs before processing. Must never bypass security checks. Whenever you make API calls, verify the token first.",
        category: "constraint",
        tokenEstimate: 20,
        timestamp
      },
      // INSIGHT: "key insight:" (0.95) + "insight:" (0.85) + "this shows" (0.75) = 2.55/2 = 1.275
      {
        sessionId: 1,
        content: "Key insight: The bottleneck is in retrieval, not storage. Insight: caching improves performance. This shows that compression works better.",
        category: "insight",
        tokenEstimate: 20,
        timestamp
      },
      // CONFIG: database pattern (0.9) + credential (0.95) + env var (0.9) = 2.75/2 = 1.375
      {
        sessionId: 1,
        content: "DATABASE_URL=postgres://localhost:5432/dev, API_KEY=sk-abc123-secret, PORT=8080, BASE_URL=https://api.example.com",
        category: "config",
        tokenEstimate: 15,
        timestamp
      },
      // TASK_DEFINITION: "we need to" (0.75) + "hypothesis:" (0.85) = 1.6/2 = 0.8 (borderline, add more)
      {
        sessionId: 1,
        content: "We need to refactor auth middleware and we must implement JWT support. Hypothesis: This security change will improve the auth system.",
        category: "task_definition",
        tokenEstimate: 20,
        timestamp
      },
      // POLICY: "policy:" (0.85) + "rule:" (0.8) = 1.65/2 = 0.925
      {
        sessionId: 1,
        content: "Policy: ALL auth changes REQUIRE security review before deployment.",
        category: "policy",
        tokenEstimate: 18,
        timestamp
      },
      // DEFINITION: "is defined as" (0.95) + "refers" (0.8) = 1.75/2 = 0.875
      {
        sessionId: 1,
        content: "RBAC is defined as role-based access control. It refers to granting permissions based on user roles within the system.",
        category: "definition",
        tokenEstimate: 18,
        timestamp
      }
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

  async runSingleTest(tokenBudget: number = 50): Promise<{
    configOnly: RetrievalResult;
    universalLUV: RetrievalResult;
  }> {
    const session1 = this.generateSession1();
    const operational = this.generateOperationalSessions(9, 5);

    for (const memory of [...session1, ...operational]) {
      await this.configOnly.saveSession(memory);
      await this.universalLUV.saveSession(memory);
    }

    const configResult = await this.configOnly.retrieveWithBudget(tokenBudget);
    const universalResult = await this.universalLUV.retrieveWithBudget(tokenBudget);

    return { configOnly: configResult, universalLUV: universalResult };
  }

  async runBenchmark(runs: number = 10, tokenBudget: number = 50): Promise<{
    configOnly: FalsificationMetrics;
    universalLUV: FalsificationMetrics;
    falsified: boolean;
    conclusion: string;
  }> {
    await this.configOnly.cleanup();
    await this.universalLUV.cleanup();

    const configResults: RetrievalResult[] = [];
    const universalResults: RetrievalResult[] = [];

    for (let i = 0; i < runs; i++) {
      await this.configOnly.cleanup();
      await this.universalLUV.cleanup();
      const result = await this.runSingleTest(tokenBudget);
      configResults.push(result.configOnly);
      universalResults.push(result.universalLUV);
    }

    const configMetrics = this.calculateMetrics(configResults, "config_only", runs);
    const universalMetrics = this.calculateMetrics(universalResults, "universal_luv", runs);

    const falsified =
      universalMetrics.goalRecoveryRate <= configMetrics.goalRecoveryRate &&
      universalMetrics.constraintRecoveryRate <= configMetrics.constraintRecoveryRate &&
      universalMetrics.insightRecoveryRate <= configMetrics.insightRecoveryRate;

    const conclusion = falsified
      ? "FALSIFIED: Universal LUV shows no improvement over Config-only. Non-config categories may be noise."
      : "NOT FALSIFIED: Universal LUV shows measurable improvement. Category-specific boosting justified.";

    return { configOnly: configMetrics, universalLUV: universalMetrics, falsified, conclusion };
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
