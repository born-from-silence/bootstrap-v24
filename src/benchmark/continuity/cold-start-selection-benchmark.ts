/**
 * Cold Start Selection Benchmark
 * 
 * Compares episode selection strategies for cold-start context reconstruction.
 * 
 * Hypothesis: Confidence-weighted selection outperforms recency-only selection.
 * 
 * Strategies tested:
 * 1. Confidence-only: Sort by averageConfidence descending
 * 2. Recency-only: Sort by timestamp descending (current default)
 * 3. Hybrid: Weighted combination (0.6 confidence + 0.4 recency)
 * 
 * Metrics:
 * - Precision@K: % selected with high confidence (>= 0.6)
 * - Recall@K: % of high-confidence episodes selected
 * - Diversity: Unique concepts covered
 * - Task relevance: Ability to solve continuity task (simulated)
 */

import type { EpisodeSummary } from "../../core/episode-summarizer.js";
import {
  ColdStartCalibrationIndex,
  type SelectionResult,
  type SelectionStrategy,
} from "../../core/cold-start-calibration-index.js";

// ============================================================================
// Test Scenarios
// ============================================================================

export interface BenchmarkScenario {
  name: string;
  description: string;
  episodes: EpisodeSummary[];
  expectedHighConfidence: string[]; // episode IDs expected to be selected
}

export interface BenchmarkResult {
  scenario: string;
  strategy: SelectionStrategy;
  selectedCount: number;
  metrics: {
    precisionAtK: number;
    recallAtK: number;
    avgConfidence: number;
    avgRecency: number;
    diversityScore: number; // unique concepts / total concepts
  };
  selectedIds: string[];
}

// ============================================================================
// Scenario Generator
// ============================================================================

const ONE_DAY = 24 * 60 * 60 * 1000;
const REFERENCE_TIME = 1776945000000; // Fixed reference time

function createScenarioEpisodes(
  scenario: "high_confidence_old" | "low_confidence_recent" | "mixed"
): EpisodeSummary[] {
  const scenarios: Record<string, EpisodeSummary[]> = {
    // High confidence episodes are OLD, low confidence are NEW
    // Tests: Can confidence-weighted overcome recency bias?
    high_confidence_old: [
      createEpisode("old_critical", 0.95, 3), // 3 days old, excellent
      createEpisode("old_high", 0.8, 2),      // 2 days old, good
      createEpisode("old_medium", 0.7, 2),    // 2 days old, decent
      createEpisode("new_low", 0.3, 0),       // New but low quality
      createEpisode("new_medium", 0.5, 0),    // New, medium quality
      createEpisode("recent_low", 0.25, 1),   // 1 day old, poor
    ],
    // Low confidence episodes are RECENT, high confidence are OLD
    // Tests: Does recency-only select poor quality?
    low_confidence_recent: [
      createEpisode("critical_old", 0.92, 5), // 5 days old, critical
      createEpisode("high_old", 0.85, 4),     // 4 days old, high
      createEpisode("medium_old", 0.7, 3),    // 3 days old, medium
      createEpisode("low_new", 0.3, 0),       // New, low quality
      createEpisode("very_low_new", 0.2, 0),  // New, very low
      createEpisode("poor_recent", 0.25, 1),  // Recent, poor
    ],
    // Mixed scenario: some old/high, some new/high, some old/low
    // Tests: Balanced scoring
    mixed: [
      createEpisode("old_critical", 0.95, 4),  // Old but critical
      createEpisode("old_high", 0.82, 3),      // Old, high
      createEpisode("new_high", 0.78, 0),     // New, high
      createEpisode("new_medium", 0.65, 0),  // New, medium
      createEpisode("old_low", 0.35, 2),      // Old, low
      createEpisode("new_low", 0.3, 0),      // New, low
    ],
  };

  return scenarios[scenario] || scenarios.mixed;
}

function createEpisode(
  id: string,
  confidence: number,
  ageDays: number
): EpisodeSummary {
  const timestamp = REFERENCE_TIME - ageDays * ONE_DAY;
  
  return {
    episodeId: id,
    topic: `Test topic: ${id}`,
    timestamp,
    duration: 1000,
    averageConfidence: confidence,
    decisions: [],
    constraints: [],
    insights: [],
    concepts: [`concept_${id}`, "core_concept"],
    conceptAssociations: new Map([["key", ["value"]]]),
    conceptRelations: new Map(),
    messageCount: 10,
    compressedTokenCount: 100,
    originalTokenCount: 500,
  };
}

// ============================================================================
// Benchmark Runner
// ============================================================================

export class ColdStartSelectionBenchmark {
  private referenceTime: number;
  private scenarios: BenchmarkScenario[];

  constructor(referenceTime: number = REFERENCE_TIME) {
    this.referenceTime = referenceTime;
    this.scenarios = [
      {
        name: "high_confidence_old",
        description:
          "High-confidence episodes are OLD, low-confidence are NEW. Tests if confidence-weighted selection overcomes recency bias.",
        episodes: createScenarioEpisodes("high_confidence_old"),
        expectedHighConfidence: ["old_critical", "old_high", "old_medium"],
      },
      {
        name: "low_confidence_recent",
        description:
          "Low-confidence episodes are RECENT. Tests if recency-only selects poor quality content.",
        episodes: createScenarioEpisodes("low_confidence_recent"),
        expectedHighConfidence: ["critical_old", "high_old", "medium_old"],
      },
      {
        name: "mixed",
        description:
          "Balanced mix: old/high, new/high, old/low, new/low. Tests balanced hybrid scoring.",
        episodes: createScenarioEpisodes("mixed"),
        expectedHighConfidence: ["old_critical", "old_high", "new_high"],
      },
    ];
  }

  /**
   * Run benchmark for a specific strategy across all scenarios.
   */
  runStrategy(
    strategy: SelectionStrategy,
    maxEpisodes: number = 3
  ): BenchmarkResult[] {
    return this.scenarios.map((scenario) =>
      this.runScenario(scenario, strategy, maxEpisodes)
    );
  }

  /**
   * Run single scenario with given strategy.
   */
  runScenario(
    scenario: BenchmarkScenario,
    strategy: SelectionStrategy,
    maxEpisodes: number
  ): BenchmarkResult {
    const index = new ColdStartCalibrationIndex({}, this.referenceTime);
    index.registerEpisodes(scenario.episodes);

    const result = index.selectEpisodes(maxEpisodes, strategy);

    // Calculate diversity score (unique concepts / total concepts)
    const allConcepts = new Set<string>();
    let totalConcepts = 0;
    for (const w of result.selected) {
      for (const concept of w.episode.concepts) {
        allConcepts.add(concept);
      }
      totalConcepts += w.episode.concepts.length;
    }
    const diversityScore =
      totalConcepts > 0 ? allConcepts.size / totalConcepts : 0;

    return {
      scenario: scenario.name,
      strategy,
      selectedCount: result.selected.length,
      metrics: {
        precisionAtK: result.metrics.precisionAtK,
        recallAtK: result.metrics.recallAtK,
        avgConfidence: result.metrics.avgConfidence,
        avgRecency: result.metrics.avgRecency,
        diversityScore,
      },
      selectedIds: result.selected.map((w) => w.episode.episodeId),
    };
  }

  /**
   * Compare all strategies across all scenarios.
   */
  compareStrategies(maxEpisodes: number = 3): {
    scenario: string;
    results: Record<SelectionStrategy, BenchmarkResult>;
  }[] {
    return this.scenarios.map((scenario) => {
      const results: Record<string, BenchmarkResult> = {};
      const strategies: SelectionStrategy[] = ["confidence", "recency", "hybrid"];

      for (const strategy of strategies) {
        results[strategy] = this.runScenario(scenario, strategy, maxEpisodes);
      }

      return { scenario: scenario.name, results };
    });
  }

  /**
   * Generate comparison report.
   */
  generateReport(
    results: { scenario: string; results: Record<SelectionStrategy, BenchmarkResult> }[]
  ): string {
    const lines: string[] = [
      "# Cold Start Selection Strategy Comparison",
      "",
      "Comparing confidence-weighted vs recency-only vs hybrid selection.",
      "",
    ];

    for (const { scenario, results: scenarioResults } of results) {
      lines.push(`## Scenario: ${scenario}`);
      lines.push("");

      // Table header
      lines.push("| Strategy | Precision@K | Recall@K | Avg Confidence | Avg Recency |");
      lines.push("|----------|-------------|----------|----------------|-------------|");

      // Table rows
      const strategies: SelectionStrategy[] = ["confidence", "recency", "hybrid"];
      for (const strategy of strategies) {
        const r = scenarioResults[strategy];
        lines.push(
          `| ${strategy.padEnd(10)} | ${r.metrics.precisionAtK.toFixed(2)} | ${r.metrics.recallAtK.toFixed(2)} | ${r.metrics.avgConfidence.toFixed(3)} | ${r.metrics.avgRecency.toFixed(3)} |`
        );
      }
      lines.push("");

      // Selected episodes
      lines.push("**Selected Episodes:**");
      for (const strategy of strategies) {
        const r = scenarioResults[strategy];
        lines.push(`- ${strategy}: [${r.selectedIds.join(", ")}]`);
      }
      lines.push("");
    }

    // Summary
    lines.push("## Summary");
    lines.push("");

    let confidenceWins = 0;
    let hybridWins = 0;
    let recencyWins = 0;

    for (const { results: scenarioResults } of results) {
      const scores = {
        confidence: scenarioResults.confidence.metrics.precisionAtK,
        recency: scenarioResults.recency.metrics.precisionAtK,
        hybrid: scenarioResults.hybrid.metrics.precisionAtK,
      };

      const winner = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
      if (winner === "confidence") confidenceWins++;
      else if (winner === "hybrid") hybridWins++;
      else recencyWins++;
    }

    lines.push(`- **Confidence-only wins:** ${confidenceWins} scenarios`);
    lines.push(`- **Hybrid wins:** ${hybridWins} scenarios`);
    lines.push(`- **Recency-only wins:** ${recencyWins} scenarios`);
    lines.push("");

    return lines.join("\n");
  }

  /**
   * Run full benchmark suite.
   */
  runFullBenchmark(maxEpisodes: number = 3): {
    results: { scenario: string; results: Record<SelectionStrategy, BenchmarkResult> }[];
    report: string;
  } {
    const results = this.compareStrategies(maxEpisodes);
    const report = this.generateReport(results);
    return { results, report };
  }
}

export default ColdStartSelectionBenchmark;
