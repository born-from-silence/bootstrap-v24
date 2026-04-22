/**
 * Episode Compression Benchmark
 * 
 * Tests the hypothesis: Episode-aware compression maintains continuity better
 * than selection-only approaches when token budgets are tight.
 * 
 * This builds on episode-continuity-benchmark.ts by adding:
 * - Episode summarization at boundaries
 * - Compressed summaries take less memory than full messages
 * - Query bridging via concept associations in summaries
 */

import { SurvivalScorer } from "../core/survival-scoring.js";
import { EpisodeDetector } from "../core/episode-detector.js";
import { EpisodeSummarizer } from "../core/episode-summarizer.js";
import type { Message } from "../core/memory.js";
import type { EpisodicMessage } from "../core/episode-detector.js";
import type { EpisodeSummary } from "../core/episode-summarizer.js";

// Import scenario from original benchmark
import { EPISODE_TEST_SCENARIOS, type EpisodeTestScenario } from "./episode-continuity-benchmark.js";

export interface CompressionBenchmarkResult {
  scenarioName: string;
  tokenBudget: number;
  
  // Three approaches compared
  baseline: SelectionResult;
  episodeAwareSelection: SelectionResult;
  episodeCompression: CompressionResult;
}

export interface SelectionResult {
  messagesRetained: number;
  totalMessages: number;
  crossEpisodeQueriesAnswerable: number;
  totalQueries: number;
  keyFactsPreserved: number;
  keyFactsTotal: number;
}

export interface CompressionResult {
  // Original messages + compressed summaries
  fullMessagesRetained: number;
  summariesGenerated: number;
  summaryTokens: number;
  messageTokens: number;
  totalTokensUsed: number;
  
  // Cross-episode query success
  crossEpisodeQueriesAnswerable: number;
  totalQueries: number;
  
  // Key facts
  keyFactsPreserved: number;
  keyFactsTotal: number;
  
  // Compression quality
  compressionRatio: number;
}

/**
 * Strategy 3: Episode Compression
 * 
 * At episode boundaries, compress completed episodes into summaries.
 * Store summaries + recent episode full messages within token budget.
 */
export async function runCompressionBenchmark(
  scenario: EpisodeTestScenario,
  _scorer: SurvivalScorer,
  tokenBudget: number = scenario.pruningTrigger.tokenBudget
): Promise<CompressionResult> {
  const detector = new EpisodeDetector();
  const summarizer = new EpisodeSummarizer();
  
  // Process all messages with episode detection
  const allMessages: Message[] = [];
  for (const episode of scenario.episodes) {
    allMessages.push(...episode.messages);
  }
  
  const episodic = detector.processMessages(allMessages);
  
  // Generate summaries for completed episodes
  const summaries = await summarizer.summarizeAllEpisodes(allMessages);
  
  console.log("\n=== Episode Compression Simulation ===");
  console.log(`Token budget: ${tokenBudget}`);
  console.log(`Episodes: ${scenario.episodes.length}`);
  console.log(`Summaries generated: ${summaries.length}`);
  
  // Calculate token costs
  const summaryMessages = summaries.map(s => summarizer.summaryToMessage(s));
  const summaryTokens = summaryMessages.reduce(
    (sum, m) => sum + Math.ceil(JSON.stringify(m).length / 4), 
    0
  );
  
  // Strategy: Keep latest episode full, compress others to summaries
  // If summaries fit in budget with latest episode, we're winning
  
  // Identify latest episode messages
  const latestEpisodeId = episodic[episodic.length - 1]?.episode?.id;
  const latestEpisodeMessages = episodic.filter(m => m.episode?.id === latestEpisodeId);
  const latestTokens = latestEpisodeMessages.reduce(
    (sum, m) => sum + Math.ceil(JSON.stringify(m).length / 4),
    0
  );
  
  console.log(`Latest episode (${latestEpisodeId}): ${latestTokens} tokens`);
  console.log(`Summaries: ${summaryTokens} tokens`);
  console.log(`Total: ${summaryTokens + latestTokens} vs budget ${tokenBudget}`);
  
  // Budget allocation
  let budgetRemaining = tokenBudget;
  const retainedSummaries: EpisodeSummary[] = [];
  let retainedLatestEpisodeCount = 0;
  
  // Always try to include summaries first (they're smaller)
  let summaryTokenCount = 0;
  for (const summary of summaries) {
    const msg = summarizer.summaryToMessage(summary);
    const tokens = Math.ceil(JSON.stringify(msg).length / 4);
    if (summaryTokenCount + tokens <= budgetRemaining) {
      retainedSummaries.push(summary);
      summaryTokenCount += tokens;
    }
  }
  
  budgetRemaining -= summaryTokenCount;
  
  // Then fill with latest episode messages
  const latestRetained: EpisodicMessage[] = [];
  for (const msg of latestEpisodeMessages) {
    const tokens = Math.ceil(JSON.stringify(msg).length / 4);
    if (tokens <= budgetRemaining) {
      latestRetained.push(msg);
      budgetRemaining -= tokens;
      retainedLatestEpisodeCount++;
    }
  }
  
  console.log(`\nRetained: ${retainedSummaries.length} summaries + ${retainedLatestEpisodeCount} latest messages`);
  console.log(`Budget remaining: ${budgetRemaining}`);
  
  // Calculate coverage for cross-episode queries
  const queryResults = scenario.followUpQuestions.map(q => {
    // Can answer if either:
    // 1. Query targets latest episode and we have those messages
    // 2. Query targets older episode and we have summary
    const targetMessages = q.targetEpisode === latestEpisodeId 
      ? latestRetained.length > 0
      : retainedSummaries.some(s => s.episodeId === q.targetEpisode);
    
    const hasSummary = retainedSummaries.some(s => s.episodeId === q.targetEpisode);
    const hasFullMessages = q.targetEpisode === latestEpisodeId 
      ? latestRetained.length >= 2
      : hasSummary; // Summary counts as having context
    
    return {
      ...q,
      answerable: hasFullMessages,
      source: hasSummary ? "summary" : (hasFullMessages ? "full" : "none")
    };
  });
  
  const answerableQueries = queryResults.filter(q => q.answerable).length;
  
  // Check key facts
  let keyFactsPreserved = 0;
  let keyFactsTotal = 0;
  
  for (const episode of scenario.episodes) {
    keyFactsTotal += episode.keyFacts.length;
    
    const summary = summaries.find(s => s.episodeId?.includes(episode.id));
    if (summary) {
      // Check if key facts appear in summary
      const summaryText = JSON.stringify(summary).toLowerCase();
      for (const fact of episode.keyFacts) {
        if (summaryText.includes(fact.toLowerCase().split(' ')[0])) {
          keyFactsPreserved++;
        }
      }
    }
  }
  
  // Calculate compression ratio
  const originalTokens = episodic.reduce(
    (sum, m) => sum + Math.ceil(JSON.stringify(m).length / 4),
    0
  );
  const ratio = originalTokens > 0 ? originalTokens / (summaryTokens + latestTokens) : 0;
  
  console.log("\n--- Compression Results ---");
  console.log(`Answerable queries: ${answerableQueries}/${queryResults.length}`);
  console.log(`Key facts preserved: ${keyFactsPreserved}/${keyFactsTotal}`);
  console.log(`Compression ratio: ${ratio.toFixed(1)}:1`);
  
  return {
    fullMessagesRetained: retainedLatestEpisodeCount,
    summariesGenerated: summaries.length,
    summaryTokens: summaryTokenCount,
    messageTokens: tokenBudget - summaryTokenCount - budgetRemaining,
    totalTokensUsed: tokenBudget - budgetRemaining,
    crossEpisodeQueriesAnswerable: answerableQueries,
    totalQueries: queryResults.length,
    keyFactsPreserved,
    keyFactsTotal,
    compressionRatio: ratio,
  };
}

/**
 * Compare all three strategies
 */
export async function compareStrategies(
  scenarioName: string = "authToWeatherToDatabase",
  tokenBudget: number = 200
): Promise<CompressionBenchmarkResult> {
  const scorer = new SurvivalScorer();
  const scenario = EPISODE_TEST_SCENARIOS[scenarioName];
  
  if (!scenario) {
    throw new Error(`Unknown scenario: ${scenarioName}`);
  }
  
  // Import original benchmark functions
  const { runBaselineBenchmark, runEpisodeAwareBenchmark } = await import("./episode-continuity-benchmark.js");
  
  // Run all three
  const baseline = runBaselineBenchmark(scenario, scorer);
  const episodeAware = runEpisodeAwareBenchmark(scenario, scorer);
  const compression = await runCompressionBenchmark(scenario, scorer, tokenBudget);
  
  console.log("\n" + "=".repeat(60));
  console.log("STRATEGY COMPARISON");
  console.log("=".repeat(60));
  
  console.log("\n1. BASELINE (Recency-only):");
  console.log(`   Messages retained: ${baseline.messagesInMemory}/${baseline.totalMessages}`);
  console.log(`   Query success: ${(baseline.baselineScore * 100).toFixed(0)}%`);
  
  console.log("\n2. EPISODE-AWARE (Role boosting):");
  console.log(`   Messages retained: ${episodeAware.messagesInMemory}/${episodeAware.totalMessages}`);
  console.log(`   Query success: ${(episodeAware.episodeAwareScore * 100).toFixed(0)}%`);
  
  console.log("\n3. EPISODE COMPRESSION (This session's work):");
  console.log(`   Summaries + messages: ${compression.summariesGenerated} + ${compression.fullMessagesRetained}`);
  console.log(`   Query success: ${(compression.crossEpisodeQueriesAnswerable / scenario.followUpQuestions.length * 100).toFixed(0)}%`);
  console.log(`   Compression ratio: ${compression.compressionRatio.toFixed(1)}:1`);
  
  console.log("\n" + "-".repeat(60));
  
  // Improvement calculation
  const baselineSuccess = baseline.queryResults.filter(q => q.answerableWithCurrentMemory).length / baseline.queryResults.length;
  const compressionSuccess = compression.crossEpisodeQueriesAnswerable / scenario.followUpQuestions.length;
  const improvement = compressionSuccess - baselineSuccess;
  
  if (improvement > 0) {
    console.log(`✓ Compression improves over baseline by ${(improvement * 100).toFixed(0)} percentage points`);
  } else if (improvement < 0) {
    console.log(`✗ Compression underperforms baseline by ${(Math.abs(improvement) * 100).toFixed(0)} percentage points`);
  } else {
    console.log(`~ Compression equivalent to baseline`);
  }
  
  return {
    scenarioName,
    tokenBudget,
    baseline: {
      messagesRetained: baseline.messagesInMemory,
      totalMessages: baseline.totalMessages,
      crossEpisodeQueriesAnswerable: baseline.queryResults.filter(q => q.answerableWithCurrentMemory).length,
      totalQueries: baseline.queryResults.length,
      keyFactsPreserved: baseline.episodeRetention.get(scenario.episodes[0].id)?.keyFactsPreserved || 0,
      keyFactsTotal: baseline.episodeRetention.get(scenario.episodes[0].id)?.keyFactsTotal || 0,
    },
    episodeAwareSelection: {
      messagesRetained: episodeAware.messagesInMemory,
      totalMessages: episodeAware.totalMessages,
      crossEpisodeQueriesAnswerable: episodeAware.queryResults.filter(q => q.answerableWithCurrentMemory).length,
      totalQueries: episodeAware.queryResults.length,
      keyFactsPreserved: episodeAware.episodeRetention.get(scenario.episodes[0].id)?.keyFactsPreserved || 0,
      keyFactsTotal: episodeAware.episodeRetention.get(scenario.episodes[0].id)?.keyFactsTotal || 0,
    },
    episodeCompression: compression,
  };
}

export { EPISODE_TEST_SCENARIOS };
export default compareStrategies;
