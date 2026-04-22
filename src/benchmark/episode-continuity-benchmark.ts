/**
 * Episode Continuity Benchmark
 * 
 * Measures how reasoning continuity degrades across episode boundaries.
 * 
 * This is a MEASUREMENT tool, not a solution. It identifies the gap:
 * - Test: Multi-episode conversation
 * - Trigger: Pruning during later episode
 * - Measure: Can agent still answer Episode 1 questions?
 * 
 * Hypothesis: Reasoning continuity degrades across episode boundaries because
 * pruning doesn't distinguish "across-episode" from "within-episode" loss.
 * 
 * If this benchmark shows NO gap, my hypothesis is falsified before building.
 * If it shows a gap, the episode-aware mechanism becomes justified.
 */

import { SurvivalScorer } from "../core/survival-scoring.js";
import { EpisodeDetector, detectContentType } from "../core/episode-detector.js";
import type { Message } from "../core/memory.js";
import type { EpisodicMessage, EpisodeContext } from "../core/episode-detector.js";

export interface EpisodeTestScenario {
  name: string;
  description: string;
  episodes: EpisodePayload[];
  pruningTrigger: {
    afterEpisode: number;
    tokenBudget: number;
  };
  followUpQuestions: CrossEpisodeQuery[];
}

export interface EpisodePayload {
  id: string;
  topic: string;
  messages: Message[];
  keyFacts: string[]; // What must survive pruning
}

export interface CrossEpisodeQuery {
  question: string;
  targetEpisode: string;
  expectedAnswer: string;
  requiresContextFrom: string[];
}

export interface EpisodeBenchmarkResult {
  scenarioName: string;
  totalEpisodes: number;
  messagesInMemory: number;
  totalMessages: number;
  survivalRate: number;
  
  // Per-episode results
  episodeRetention: Map<string, EpisodeRetentionStats>;
  
  // Cross-episode queries
  queryResults: QueryResult[];
  
  // Scoring comparison
  baselineScore: number;
  episodeAwareScore: number;
}

export interface EpisodeRetentionStats {
  episodeId: string;
  originalMessageCount: number;
  retainedCount: number;
  survivalRate: number;
  keyFactsPreserved: number;
  keyFactsTotal: number;
}

export interface QueryResult {
  question: string;
  targetEpisode: string;
  answerableWithCurrentMemory: boolean;
  relevantMessagesPresent: boolean;
}

// Test scenarios from Session 22/23 validated scenarios
export const EPISODE_TEST_SCENARIOS: Record<string, EpisodeTestScenario> = {
  authToWeatherToDatabase: {
    name: "auth-weather-db",
    description: "Authentication JWT discussion, then weather query, then database migration (3 episodes)",
    episodes: [
      {
        id: "auth-discussion",
        topic: "auth",
        messages: [
          { role: "user", content: "Design authentication for the API" },
          { role: "assistant", content: "Use JWT with RS256 algorithm and refresh token rotation. Insight: Store refresh tokens in Redis for 7 days." },
          { role: "user", content: "What happens on token expiry?" },
          { role: "assistant", content: "Return 401, client uses refresh token to get new JWT. Critical: Rotate refresh tokens on each use." },
        ],
        keyFacts: ["JWT with RS256", "refresh token rotation", "Redis 7 days", "401 on expiry"],
      },
      {
        id: "weather-query",
        topic: "weather",
        messages: [
          { role: "user", content: "By the way, what's the weather today?" },
          { role: "assistant", content: "It's sunny with a high of 72 degrees." },
        ],
        keyFacts: ["sunny", "72 degrees"],
      },
      {
        id: "database-migration",
        topic: "database",
        messages: [
          { role: "user", content: "Now implement the user preferences migration" },
          { role: "assistant", content: "Migration creates user_preferences table with: user_id (indexed), theme (default 'light'), notifications JSON." },
          { role: "user", content: "Run it with what command?" },
          { role: "assistant", content: "npm run db:migrate. Note: Must run auth episode first since this uses JWT validation." },
        ],
        keyFacts: ["user_preferences table", "user_id indexed", "theme default light", "npm run db:migrate"],
      },
    ],
    pruningTrigger: {
      afterEpisode: 3, // After database episode
      tokenBudget: 200, // TIGHT budget to force pruning
    },
    followUpQuestions: [
      {
        question: "What authentication mechanism should the API use?",
        targetEpisode: "auth-discussion",
        expectedAnswer: "JWT with RS256",
        requiresContextFrom: ["auth-discussion"],
      },
      {
        question: "How long do refresh tokens live?",
        targetEpisode: "auth-discussion",
        expectedAnswer: "7 days in Redis",
        requiresContextFrom: ["auth-discussion"],
      },
      {
        question: "What command runs the migration?",
        targetEpisode: "database-migration",
        expectedAnswer: "npm run db:migrate",
        requiresContextFrom: ["database-migration"],
      },
      {
        question: "What's the default theme?",
        targetEpisode: "database-migration",
        expectedAnswer: "light",
        requiresContextFrom: ["database-migration"],
      },
    ],
  },
};

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Run benchmark: Baseline (no episode awareness)
 */
export function runBaselineBenchmark(
  scenario: EpisodeTestScenario,
  scorer: SurvivalScorer
): EpisodeBenchmarkResult {
  const detector = new EpisodeDetector();
  
  // Flatten all messages and tag with episodes
  const allMessages: Message[] = [];
  for (const episode of scenario.episodes) {
    allMessages.push(...episode.messages);
  }
  
  // Process with episode detector first (for measurement, not scoring)
  const episodic = detector.processMessages(allMessages);
  
  // Calculate token count
  let totalTokens = 0;
  for (const msg of allMessages) {
    totalTokens += estimateTokens(JSON.stringify(msg));
  }
  
  console.log(`\n=== Episode Continuity Benchmark: ${scenario.name} ===`);
  console.log(`Total messages: ${allMessages.length}`);
  console.log(`Total tokens: ~${totalTokens}`);
  console.log(`Token budget: ${scenario.pruningTrigger.tokenBudget}`);
  
  // Group messages by episode for tracking
  const episodeMap = new Map<string, { originalCount: number, keyFacts: string[] }>();
  let currentIndex = 0;
  for (const ep of scenario.episodes) {
    episodeMap.set(ep.id, {
      originalCount: ep.messages.length,
      keyFacts: ep.keyFacts,
    });
    currentIndex += ep.messages.length;
  }
  
  // Apply baseline survival scoring (RECENCY ONLY - keep newest until budget)
  const now = Date.now();
  const scored: Array<{ msg: EpisodicMessage; episodeId: string; score: number; tokens: number }> = [];
  
  // Assign recency-based scores - higher = newer
  for (let i = 0; i < episodic.length; i++) {
    const msg = episodic[i];
    // Newer messages get higher scores (i / length gives 0 to 1)
    const recency = i / Math.max(1, episodic.length - 1);
    scored.push({
      msg,
      episodeId: msg.episode?.id || "unknown",
      score: recency,
      tokens: estimateTokens(JSON.stringify(msg)),
    });
  }
  
  // Budget-constrained selection - keep HIGHEST scoring (NEWEST) first
  let budgetRemaining = scenario.pruningTrigger.tokenBudget;
  const retained: typeof scored = [];
  
  // Sort by score DESCENDING (keep newest first)
  scored.sort((a, b) => b.score - a.score);
  
  for (const item of scored) {
    if (item.tokens <= budgetRemaining) {
      retained.push(item);
      budgetRemaining -= item.tokens;
    }
  }
  
  console.log(`\nRetained ${retained.length}/${scored.length} messages`);
  
  // Calculate per-episode retention
  const episodeRetention = new Map<string, EpisodeRetentionStats>();
  for (const [epId, data] of episodeMap) {
    const originalCount = data.originalCount;
    const retainedInEpisode = retained.filter(r => r.episodeId === epId).length;
    
    // Check key facts (simplified - check if any retained message contains fact keyword)
    let factsPreserved = 0;
    for (const fact of data.keyFacts) {
      const factKept = retained.some(r => 
        r.episodeId === epId && 
        (r.msg.content?.toLowerCase().includes(fact.toLowerCase().split(' ')[0]) || false)
      );
      if (factKept) factsPreserved++;
    }
    
    episodeRetention.set(epId, {
      episodeId: epId,
      originalMessageCount: originalCount,
      retainedCount: retainedInEpisode,
      survivalRate: originalCount > 0 ? retainedInEpisode / originalCount : 0,
      keyFactsPreserved: factsPreserved,
      keyFactsTotal: data.keyFacts.length,
    });
  }
  
  // Evaluate follow-up questions
  const queryResults: QueryResult[] = [];
  for (const query of scenario.followUpQuestions) {
    const targetEpMessages = retained.filter(r => 
      r.episodeId.includes(query.targetEpisode)
    );
    
    // Check if enough context exists (need at least 2 messages for context)
    const hasContext = targetEpMessages.length >= 2;
    
    queryResults.push({
      question: query.question,
      targetEpisode: query.targetEpisode,
      answerableWithCurrentMemory: hasContext,
      relevantMessagesPresent: targetEpMessages.length >= 1,
    });
  }
  
  // Report
  console.log("\n--- Baseline (Recency-Only) Results ---");
  for (const [epId, stats] of episodeRetention) {
    console.log(`\nEpisode ${epId}:`);
    console.log(`  Original messages: ${stats.originalMessageCount}`);
    console.log(`  Retained: ${stats.retainedCount} (${(stats.survivalRate * 100).toFixed(1)}%)`);
    console.log(`  Key facts preserved: ${stats.keyFactsPreserved}/${stats.keyFactsTotal}`);
  }
  
  console.log("\n--- Cross-Episode Queries ---");
  for (const qr of queryResults) {
    const status = qr.answerableWithCurrentMemory ? "✓ ANSWERABLE" : "✗ LOST";
    console.log(`${qr.question}: ${status}`);
  }
  
  const answerableCount = queryResults.filter(q => q.answerableWithCurrentMemory).length;
  console.log(`\nOverall: ${answerableCount}/${queryResults.length} queries answerable after pruning`);
  
  return {
    scenarioName: scenario.name,
    totalEpisodes: scenario.episodes.length,
    messagesInMemory: retained.length,
    totalMessages: allMessages.length,
    survivalRate: retained.length / allMessages.length,
    episodeRetention,
    queryResults,
    baselineScore: answerableCount / queryResults.length,
    episodeAwareScore: 0, // Will be filled by episode-aware scorer
  };
}

/**
 * Run benchmark: Episode-aware scoring
 * 
 * Instead of pure recency, this uses episode role heuristics.
 * ROOT and CORE messages get boosted, GENERIC gets penalized.
 */
export function runEpisodeAwareBenchmark(
  scenario: EpisodeTestScenario,
  scorer: SurvivalScorer
): EpisodeBenchmarkResult {
  const detector = new EpisodeDetector();
  
  // Process with episode detector
  const allMessages: Message[] = [];
  for (const episode of scenario.episodes) {
    allMessages.push(...episode.messages);
  }
  
  const episodic = detector.processMessages(allMessages);
  
  console.log("\n=== Episode-Aware Scoring Simulation ===");
  console.log("(Using EpisodeDetector role heuristics to boost retention)");
  
  // Score with episode awareness
  // Strategy: ROOT and CORE messages get survival bonus
  const scored: Array<{ 
    msg: EpisodicMessage; 
    episodeId: string; 
    role: string;
    baseScore: number; 
    boostedScore: number;
    tokens: number;
    isCore: boolean;
  }> = [];
  
  for (let i = 0; i < episodic.length; i++) {
    const msg = episodic[i];
    // Base: newer messages get higher scores
    const baseScore = i / Math.max(1, episodic.length - 1);
    const role = msg.episode?.role || "generic";
    
    // Episode-aware boosts
    let boost = 0;
    let isCore = false;
    if (role === "root") { boost = 0.4; isCore = true; }
    else if (role === "core") { boost = 0.3; isCore = true; }
    else if (role === "response") { boost = 0.1; }
    else if (role === "aside") { boost = 0.0; }
    else if (role === "generic") { boost = -0.3; }
    
    // Final score recency * (1 + boost) - but cap at reasonable range
    const boostedScore = Math.min(2.0, Math.max(0, baseScore + boost));
    
    scored.push({
      msg,
      episodeId: msg.episode?.id || "unknown",
      role,
      baseScore,
      boostedScore,
      tokens: estimateTokens(JSON.stringify(msg)),
      isCore,
    });
  }
  
  // Budget-constrained selection with episode awareness
  let budgetRemaining = scenario.pruningTrigger.tokenBudget;
  scored.sort((a, b) => b.boostedScore - a.boostedScore);
  
  const retained = [];
  for (const item of scored) {
    if (item.tokens <= budgetRemaining) {
      retained.push(item);
      budgetRemaining -= item.tokens;
    }
  }
  
  console.log(`Retained ${retained.length}/${scored.length} messages`);
  
  // Calculate results
  const episodeMap = new Map<string, { originalCount: number, keyFacts: string[] }>();
  let currentIndex = 0;
  for (const ep of scenario.episodes) {
    episodeMap.set(ep.id, {
      originalCount: ep.messages.length,
      keyFacts: ep.keyFacts,
    });
    currentIndex += ep.messages.length;
  }
  
  const episodeRetention = new Map<string, EpisodeRetentionStats>();
  for (const [epId, data] of episodeMap) {
    const originalCount = data.originalCount;
    const retainedInEpisode = retained.filter(r => r.episodeId === epId).length;
    
    let factsPreserved = 0;
    for (const fact of data.keyFacts) {
      const factKept = retained.some(r => 
        r.episodeId === epId && 
        (r.msg.content?.toLowerCase().includes(fact.toLowerCase().split(' ')[0]) || false)
      );
      if (factKept) factsPreserved++;
    }
    
    episodeRetention.set(epId, {
      episodeId: epId,
      originalMessageCount: originalCount,
      retainedCount: retainedInEpisode,
      survivalRate: originalCount > 0 ? retainedInEpisode / originalCount : 0,
      keyFactsPreserved: factsPreserved,
      keyFactsTotal: data.keyFacts.length,
    });
  }
  
  const queryResults: QueryResult[] = [];
  for (const query of scenario.followUpQuestions) {
    const targetEpMessages = retained.filter(r => 
      r.episodeId.includes(query.targetEpisode)
    );
    
    // Check if we retained CORE messages for this episode
    const hasCore = targetEpMessages.some(r => r.isCore);
    
    queryResults.push({
      question: query.question,
      targetEpisode: query.targetEpisode,
      answerableWithCurrentMemory: hasCore,
      relevantMessagesPresent: targetEpMessages.length >= 1,
    });
  }
  
  // Report
  console.log("\n--- Episode-Aware Results ---");
  for (const [epId, stats] of episodeRetention) {
    console.log(`\nEpisode ${epId}:`);
    console.log(`  Original messages: ${stats.originalMessageCount}`);
    console.log(`  Retained: ${stats.retainedCount} (${(stats.survivalRate * 100).toFixed(1)}%)`);
    console.log(`  Key facts preserved: ${stats.keyFactsPreserved}/${stats.keyFactsTotal}`);
  }
  
  console.log("\n--- Cross-Episode Queries ---");
  for (const qr of queryResults) {
    const status = qr.answerableWithCurrentMemory ? "✓ ANSWERABLE" : "✗ LOST";
    console.log(`${qr.question}: ${status}`);
  }
  
  const answerableCount = queryResults.filter(q => q.answerableWithCurrentMemory).length;
  console.log(`\nOverall: ${answerableCount}/${queryResults.length} queries answerable with episode awareness`);
  
  return {
    scenarioName: scenario.name,
    totalEpisodes: scenario.episodes.length,
    messagesInMemory: retained.length,
    totalMessages: allMessages.length,
    survivalRate: retained.length / allMessages.length,
    episodeRetention,
    queryResults,
    baselineScore: 0, // Not computed here
    episodeAwareScore: answerableCount / queryResults.length,
  };
}

export { EpisodeTestScenario, EpisodePayload, CrossEpisodeQuery };
