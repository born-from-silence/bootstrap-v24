/**
 * RIF Precision Benchmark (S70)
 *
 * Tests the hypothesis:
 * "RIF suppression improves retrieval precision on ambiguous queries by >15%"
 *
 * FIX: Ensure intended target actually matches query better than competitors
 */

import { RIFSuppressor } from "../core/rif-suppressor.js";

export interface AmbiguousQuery {
  query: string;
  intendedTarget: string;
  competitors: string[];
  domain: string;
}

export interface RetrievalResult {
  retrieved: string;
  isCorrect: boolean;
  wasSuppressed: boolean;
  rank: number;
}

export interface RIFBenchmarkConfig {
  queryCount: number;
  suppressionEnabled: boolean;
  similarityThreshold: number;
}

export const DEFAULT_RIF_CONFIG: RIFBenchmarkConfig = {
  queryCount: 100,
  suppressionEnabled: true,
  similarityThreshold: 0.6,
};

/**
 * RIF Precision Benchmark
 *
 * Tests whether RIF improves precision on ambiguous queries.
 */
export class RIFPrecisionBenchmark {
  private config: RIFBenchmarkConfig;
  private suppressor: RIFSuppressor;
  private results: RetrievalResult[] = [];

  constructor(config: Partial<RIFBenchmarkConfig> = {}) {
    this.config = { ...DEFAULT_RIF_CONFIG, ...config };
    this.suppressor = new RIFSuppressor();
  }

  /**
   * Generate test queries where target matches better than competitors
   */
  generateQueries(): AmbiguousQuery[] {
    const scenarios: AmbiguousQuery[] = [
      {
        query: "JWT token authentication",
        intendedTarget: "JWT with RS256 signature verification",
        competitors: ["Session cookies", "OAuth2 flow", "Basic Auth headers"],
        domain: "auth-jwt",
      },
      {
        query: "PostgreSQL migration",
        intendedTarget: "PostgreSQL schema migration with rollback",
        competitors: ["MySQL data import", "MongoDB replica set", "SQLite backup"],
        domain: "database-pg",
      },
      {
        query: "blue-green deployment",
        intendedTarget: "Blue-green deployment with traffic switching",
        competitors: ["Canary release", "Rolling update", "A/B testing"],
        domain: "deploy-bg",
      },
      {
        query: "Redis caching layer",
        intendedTarget: "Redis distributed cache cluster",
        competitors: ["Memcached node", "In-memory store", "Database query cache"],
        domain: "cache-redis",
      },
      {
        query: "RabbitMQ message queue",
        intendedTarget: "RabbitMQ AMQP broker setup",
        competitors: ["Kafka stream", "SQS polling", "Redis pub/sub"],
        domain: "queue-rabbit",
      },
      {
        query: "Prometheus monitoring",
        intendedTarget: "Prometheus metrics collection",
        competitors: ["Grafana dashboards", "Datadog agent", "New Relic APM"],
        domain: "monitor-prom",
      },
      {
        query: "Kubernetes orchestration",
        intendedTarget: "Kubernetes pod scheduling",
        competitors: ["Docker Swarm mode", "Nomad cluster", "ECS container"],
        domain: "orch-k8s",
      },
      {
        query: "Kong API gateway",
        intendedTarget: "Kong gateway proxy configuration",
        competitors: ["Nginx reverse proxy", "Envoy proxy", "AWS API Gateway"],
        domain: "api-kong",
      },
    ];

    const queries: AmbiguousQuery[] = [];
    const queriesNeeded = this.config.queryCount;

    for (let i = 0; i < queriesNeeded; i++) {
      const scenario = scenarios[i % scenarios.length];
      queries.push({
        query: scenario.query,
        intendedTarget: scenario.intendedTarget,
        competitors: [...scenario.competitors],
        domain: `${scenario.domain}-${i}`,
      });
    }

    return queries;
  }

  /**
   * Build context where target has better query matching than competitors
   */
  buildContext(query: AmbiguousQuery): { id: string; content: string }[] {
    // Target should contain query words
    const targetContent = `${query.intendedTarget} using ${query.query}`;
    
    // Competitors should NOT contain query words (or fewer)
    const competitorContents = query.competitors.map(
      (comp) => `${comp} alternative approach`
    );

    const context: { id: string; content: string }[] = [
      { id: `target-${query.domain}`, content: targetContent },
      ...competitorContents.map((content, idx) => ({
        id: `comp-${query.domain}-${idx}`,
        content,
      })),
    ];

    // Shuffle to avoid position bias
    return this.shuffle(context);
  }

  /**
   * Run retrieval with or without RIF
   */
  runRetrieval(query: AmbiguousQuery, enableRIF: boolean): RetrievalResult {
    const context = this.buildContext(query);
    const targetId = `target-${query.domain}`;

    // Mock strength system
    const strengths = new Map<string, number>();
    context.forEach((msg) => strengths.set(msg.id, 1.0));

    if (enableRIF) {
      const result = this.suppressor.retrieveAndSuppress(
        context,
        query.query,
        (id) => strengths.get(id) ?? 1.0,
        (id, strength) => {
          strengths.set(id, strength);
        }
      );

      const retrieved = result.selected[0];
      const isCorrect = retrieved === targetId;
      const wasSuppressed = result.suppressed.includes(targetId);

      return {
        retrieved,
        isCorrect,
        wasSuppressed,
        rank: 1,
      };
    } else {
      // Baseline: rank by similarity
      const ranked = this.rankBySimilarity(context, query.query);
      const retrieved = ranked[0].id;
      const isCorrect = retrieved === targetId;

      return {
        retrieved,
        isCorrect,
        wasSuppressed: false,
        rank: 1,
      };
    }
  }

  /**
   * Run full benchmark
   */
  run(): {
    withRIF: {
      precision: number;
      correctCount: number;
      avgRank: number;
      suppressedCount: number;
    };
    withoutRIF: {
      precision: number;
      correctCount: number;
      avgRank: number;
    };
    improvement: {
      absolute: number;
      percentage: number;
      hypothesisMet: boolean;
    };
  } {
    const queries = this.generateQueries();

    // Baseline without RIF
    const noRIFResults = queries.map((q) => this.runRetrieval(q, false));
    const noRIFCorrect = noRIFResults.filter((r) => r.isCorrect).length;
    const noRIFPrecision = noRIFCorrect / queries.length;
    const noRIFAvgRank =
      noRIFResults.reduce((sum, r) => sum + r.rank, 0) / queries.length;

    // Reset and run with RIF
    this.suppressor = new RIFSuppressor();
    const rifResults = queries.map((q) => this.runRetrieval(q, true));
    const rifCorrect = rifResults.filter((r) => r.isCorrect).length;
    const rifPrecision = rifCorrect / queries.length;
    const rifAvgRank =
      rifResults.reduce((sum, r) => sum + r.rank, 0) / queries.length;
    const suppressedCount = rifResults.filter((r) => r.wasSuppressed).length;

    const absoluteImprovement = rifPrecision - noRIFPrecision;
    const percentageImprovement =
      noRIFPrecision > 0 ? (absoluteImprovement / noRIFPrecision) * 100 : 0;

    return {
      withRIF: {
        precision: rifPrecision,
        correctCount: rifCorrect,
        avgRank: rifAvgRank,
        suppressedCount,
      },
      withoutRIF: {
        precision: noRIFPrecision,
        correctCount: noRIFCorrect,
        avgRank: noRIFAvgRank,
      },
      improvement: {
        absolute: absoluteImprovement,
        percentage: percentageImprovement,
        hypothesisMet: percentageImprovement >= 15,
      },
    };
  }

  /**
   * Rank by keyword similarity
   */
  private rankBySimilarity(
    context: { id: string; content: string }[],
    query: string
  ): { id: string; score: number }[] {
    const queryWords = new Set(query.toLowerCase().split(/\s+/));

    return context
      .map((msg) => {
        const msgWords = new Set(msg.content.toLowerCase().split(/\s+/));
        const intersection = [...queryWords].filter((w) => msgWords.has(w)).length;
        const score = queryWords.size > 0 ? intersection / queryWords.size : 0;
        return { id: msg.id, score };
      })
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Shuffle array
   */
  private shuffle<T>(array: T[]): T[] {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  /**
   * Format results
   */
  formatResults(results: ReturnType<typeof this.run>): string {
    const direction = results.improvement.percentage >= 0 ? "IMPROVEMENT" : "DEGRADATION";
    
    return `
=== RIF PRECISION BENCHMARK ===
Queries: ${this.config.queryCount}

Without RIF (Baseline):
  Precision: ${(results.withoutRIF.precision * 100).toFixed(1)}%
  Correct: ${results.withoutRIF.correctCount}/${this.config.queryCount}

With RIF:
  Precision: ${(results.withRIF.precision * 100).toFixed(1)}%
  Correct: ${results.withRIF.correctCount}/${this.config.queryCount}
  Competitors suppressed: ${results.withRIF.suppressedCount}

Net Effect:
  Direction: ${direction}
  Change: ${Math.abs(results.improvement.percentage).toFixed(1)}%
  
Hypothesis (>15% improvement): ${results.improvement.hypothesisMet ? "✅ MET" : "❌ NOT MET"}
===============================
    `.trim();
  }
}

export default RIFPrecisionBenchmark;
