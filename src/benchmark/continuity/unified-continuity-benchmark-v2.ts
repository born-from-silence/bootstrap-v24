/**
 * Unified Continuity Benchmark v2
 * 
 * Tests whether episode-based cold start preserves reasoning continuity
 * using REAL EpisodeSummarizer (not mock).
 * 
 * Research Question:
 * What preservation rate does EpisodeSummarizer achieve vs simulated rates?
 */

import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { discoverSessionFiles, loadSessionMessages, type Message, type LoadResult, } from "../../core/episode-file-loader";
import { EpisodeSummarizer, type EpisodeSummary } from "../../core/episode-summarizer";

// ============================================================================
// Re-export from v1
// ============================================================================
export type {
  SyntheticSession,
  CriticalInsight,
  ContinuityResult,
  PhaseBreakdown,
  BenchmarkConfig,
} from "./unified-continuity-benchmark";

export {
  DEFAULT_CONFIG,
  SyntheticSessionGenerator,
} from "./unified-continuity-benchmark";

import type {
  SyntheticSession,
  CriticalInsight,
  ContinuityResult,
  PhaseBreakdown,
  BenchmarkConfig,
} from "./unified-continuity-benchmark";

import {
  DEFAULT_CONFIG,
  SyntheticSessionGenerator,
  EpisodeRecorder,
  ContinuityEvaluator,
} from "./unified-continuity-benchmark";

// ============================================================================
// Real Episode Summarizer for Benchmark
// ============================================================================

export class RealEpisodeSummarizer {
  private summarizer: EpisodeSummarizer;

  constructor() {
    this.summarizer = new EpisodeSummarizer();
  }

  /**
   * Summarize episodes using real EpisodeSummarizer
   */
  async summarizeAllEpisodes(messages: Message[]): Promise<EpisodeSummary[]> {
    // Use the real summarizer
    return await this.summarizer.summarizeAllEpisodes(messages);
  }
}

// ============================================================================
// Comparison Result
// ============================================================================

export interface ComparisonResult {
  sessionId: string;
  real: ContinuityResult;
  mock?: ContinuityResult;
  preservationDelta: number; // real - mock rate
  compressionDelta: number;
  insightsFound: number;
  insightsMissed: number;
}

// ============================================================================
// Real Episode Benchmark Runner
// ============================================================================

export class RealEpisodeBenchmark {
  private generator: SyntheticSessionGenerator;
  private recorder: EpisodeRecorder;
  private realSummarizer: RealEpisodeSummarizer;
  private evaluator: ContinuityEvaluator;
  private config: BenchmarkConfig;

  constructor(config: Partial<BenchmarkConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.generator = new SyntheticSessionGenerator(this.config);
    this.recorder = new EpisodeRecorder();
    this.realSummarizer = new RealEpisodeSummarizer();
    this.evaluator = new ContinuityEvaluator();
  }

  /**
   * Run benchmark with real EpisodeSummarizer
   */
  async run(iterations: number = 1): Promise<ContinuityResult[]> {
    const results: ContinuityResult[] = [];
    
    for (let i = 0; i < iterations; i++) {
      const startTime = Date.now();
      
      // Generate synthetic session
      const session = await this.generator.generateSession(`session-${i}`);
      
      // Record to disk
      const filePath = await this.recorder.recordSession(session);
      await this.recorder.recordMetadata(session);
      
      // Load messages (real component)
      const { filePaths } = await discoverSessionFiles({
        historyDir: this.recorder.getTempDir(),
      });
      
      const { messages } = await loadSessionMessages(filePaths);
      
      // Summarize using REAL EpisodeSummarizer
      const summStart = Date.now();
      const summaries = await this.realSummarizer.summarizeAllEpisodes(messages);
      const summTime = Date.now() - summStart;
      
      // Evaluate continuity
      const result = await this.evaluator.evaluate(session, summaries);
      result.metadata.summarizeTimeMs = summTime;
      result.metadata.totalTimeMs = Date.now() - startTime;
      
      results.push(result);
    }
    
    return results;
  }

  /**
   * Run comparison: real vs what mock would produce
   */
  async compare(iterations: number = 1): Promise<ComparisonResult[]> {
    // Skip comparison for now, just run real
    // Can add mock baseline comparison later
    const results = await this.run(iterations);
    
    return results.map(r => ({
      sessionId: r.sessionId,
      real: r,
      preservationDelta: 0, // Would need mock comparison
      compressionDelta: 0,
      insightsFound: r.insightsPreserved,
      insightsMissed: r.insightsTotal - r.insightsPreserved,
    }));
  }

  /**
   * Cleanup temp files
   */
  async cleanup(): Promise<void> {
    await this.recorder.cleanup();
  }

  /**
   * Format results for display
   */
  formatResults(results: ContinuityResult[]): string {
    const lines: string[] = [
      "=== Real EpisodeSummarizer Benchmark Results ===",
      "",
    ];

    let totalPreserved = 0;
    let totalInsights = 0;
    let totalCompression = 0;
    let totalTime = 0;

    for (const result of results) {
      totalPreserved += result.insightsPreserved;
      totalInsights += result.insightsTotal;
      totalCompression += result.compressionRatio;
      totalTime += result.metadata.totalTimeMs;

      lines.push(`Session: ${result.sessionId}`);
      lines.push(`  Preservation: ${(result.preservationRate * 100).toFixed(1)}% (${result.insightsPreserved}/${result.insightsTotal})`);
      lines.push(`  Compression: ${(result.compressionRatio * 100).toFixed(1)}%`);
      lines.push(`  Token savings: ${result.tokensSaved}`);
      lines.push("  Phase breakdown:");
      lines.push(`    Planning: ${(result.phaseBreakdown.planning.rate * 100).toFixed(0)}%`);
      lines.push(`    Discovery: ${(result.phaseBreakdown.discovery.rate * 100).toFixed(0)}%`);
      lines.push(`    Execution: ${(result.phaseBreakdown.execution.rate * 100).toFixed(0)}%`);
      lines.push(`  Time: ${result.metadata.totalTimeMs}ms`);
      lines.push("");
    }

    const avgPreservation = totalInsights > 0 ? (totalPreserved / totalInsights) : 0;
    const avgCompression = results.length > 0 ? (totalCompression / results.length) : 0;
    const avgTime = results.length > 0 ? (totalTime / results.length) : 0;

    lines.push("=== Summary ===");
    lines.push(`Average preservation rate: ${(avgPreservation * 100).toFixed(1)}%`);
    lines.push(`Average compression: ${(avgCompression * 100).toFixed(1)}%`);
    lines.push(`Average time per session: ${avgTime.toFixed(0)}ms`);
    
    // Add hypothesis status
    lines.push("");
    lines.push("=== Hypothesis Check ===");
    lines.push(`Target: >70% preservation at <30% compression`);
    const preservationPass = avgPreservation >= 0.7;
    const compressionPass = avgCompression <= 0.3;
    lines.push(`Preservation >70%: ${preservationPass ? "✅ PASS" : "❌ FAIL"} (${(avgPreservation * 100).toFixed(1)}%)`);
    lines.push(`Compression <30%: ${compressionPass ? "✅ PASS" : "❌ FAIL"} (${(avgCompression * 100).toFixed(1)}%)`);
    lines.push(`Overall: ${(preservationPass && compressionPass) ? "✅ HYPOTHESIS CONFIRMED" : "❌ NEEDS IMPROVEMENT"}`);

    return lines.join("\n");
  }
}

// ============================================================================
// Convenience function
// ============================================================================

export async function runRealEpisodeBenchmark(
  iterations: number = 1,
  config?: Partial<BenchmarkConfig>
): Promise<{ results: ContinuityResult[]; summary: string }> {
  const benchmark = new RealEpisodeBenchmark(config);
  const results = await benchmark.run(iterations);
  const summary = benchmark.formatResults(results);
  await benchmark.cleanup();
  return { results, summary };
}
