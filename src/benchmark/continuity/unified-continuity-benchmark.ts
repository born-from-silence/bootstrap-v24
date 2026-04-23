/**
 * Unified Continuity Benchmark
 * 
 * End-to-end test for cold start continuity:
 * Session A → EpisodeSummarizer → SurvivalScorer → Selection → Session B continuity test
 * 
 * Tests the hypothesis: Episode-aware pruning preserves reasoning continuity
 */

import { loadSessionsFromHistory } from "../../core/episode-file-loader.js";
import { EpisodeSummarizer } from "../../core/episode-summarizer.js";
import { episodeToPatch, EpisodeMemoryPatch } from "../../core/episode-patch-adapter.js";
import type { Message } from "../../core/memory.js";

export interface ContinuityTestResult {
  testName: string;
  // What we knew in Session A
  keyInsights: string[];
  // What we remembered in Session B (pruned)
  recalledInsights: string[];
  // What we'd have known (full load)
  fullInsightCount: number;
  // Metrics
  recallRate: number;
  tokenSaved: number;
  tokenTotal: number;
  passed: boolean;
}

export interface SyntheticSession {
  topic: string;
  messages: Message[];
  keyInsights: string[];
  expectedDependencies: Array<{
    concept: string;
    enables: string[];
  }>;
}

/**
 * Generate a synthetic research session with known structure
 */
export function generateSyntheticResearchSession(
  sessionName: string,
  phase: "exploration" | "planning" | "execution" | "verification"
): SyntheticSession {
  const baseTime = Date.now();
  const messages: Message[] = [];
  const keyInsights: string[] = [];

  // Episode 1: Problem identification
  messages.push(
    { role: "user", content: `Session: ${sessionName} - Initial request`, timestamp: baseTime },
    { role: "assistant", content: "I need to understand the memory problem better.", timestamp: baseTime + 1000 },
    { role: "assistant", content: "Key finding: Agents lose context across pruning boundaries.", timestamp: baseTime + 2000 },
    { role: "assistant", content: "Decision: Focus on episode-aware compression strategy.", timestamp: baseTime + 3000 }
  );
  keyInsights.push("Episode-aware compression needed");

  // Episode 2: Research phase (if exploration/planning)
  if (phase === "exploration" || phase === "planning") {
    messages.push(
      { role: "user", content: "What patterns exist in cognitive science?", timestamp: baseTime + 60000 },
      { role: "assistant", content: "Finding: Humans use event boundaries for memory organization.", timestamp: baseTime + 65000 },
      { role: "assistant", content: "Key resource: Ebbinghaus forgetting curve research.", timestamp: baseTime + 70000 },
      { role: "assistant", content: "Decision: Implement episode detection based on topic shifts.", timestamp: baseTime + 75000 }
    );
    keyInsights.push("Event boundaries organize human memory");
    keyInsights.push("Ebbinghaus curve applies to agents");
  }

  // Episode 3: Implementation phase (if execution/verification)
  if (phase === "execution" || phase === "verification") {
    messages.push(
      { role: "user", content: "Time to implement the solution.", timestamp: baseTime + 120000 },
      { role: "assistant", content: "Building EpisodeDetector with pattern matching.", timestamp: baseTime + 125000 },
      { role: "assistant", content: "Testing: Episode boundaries detected at topic shifts.", timestamp: baseTime + 130000 },
      { role: "assistant", content: "Critical: Token budget exceeded at 10000 tokens.", timestamp: baseTime + 135000 }
    );
    keyInsights.push("EpisodeDetector built with pattern matching");
    keyInsights.push("Token budget limit is 10000");
  }

  // Episode 4: Wrap-up
  messages.push(
    { role: "user", content: "Session summary needed.", timestamp: baseTime + 180000 },
    { role: "assistant", content: `Summary: ${sessionName} explored memory continuity."`, timestamp: baseTime + 185000 }
  );
  keyInsights.push("Memory continuity requires episode tracking");

  return {
    topic: sessionName,
    messages,
    keyInsights,
    expectedDependencies: [
      { concept: "episode-detection", enables: ["compression", "retrieval"] },
      { concept: "token-budget", enables: ["pruning", "selection"] }
    ]
  };
}

/**
 * Run unified continuity benchmark
 * 
 * Tests: EpisodeSummarizer → Patch conversion → Continuity preservation
 */
export async function runUnifiedBenchmark(
  scenario: "same_agent" | "cross_session" | "long_gap"
): Promise<ContinuityTestResult[]> {
  const results: ContinuityTestResult[] = [];

  // Generate Session A (past work)
  const sessionA = generateSyntheticResearchSession("sessionA-planning", "planning");
  
  // Generate Session B (current work that depends on Session A)
  const sessionB = generateSyntheticResearchSession("sessionB-execution", "execution");
  
  // Process Session A with EpisodeSummarizer
  const summarizer = new EpisodeSummarizer();
  const summariesA = await summarizer.summarizeAllEpisodes(sessionA.messages);
  
  // Convert to patches
  const patchesA = summariesA.map(episodeToPatch);
  
  // Calculate what would survive pruning at different budget levels
  const budgetLevels = [0.25, 0.5, 0.75]; // 25%, 50%, 75% of original
  
  for (const budget of budgetLevels) {
    const totalTokens = patchesA.reduce((sum, p) => sum + p.tokenCount, 0);
    const targetTokens = totalTokens * budget;
    
    // Simple greedy selection by navigation score
    const scoredPatches = patchesA.map(p => ({
      patch: p,
      score: calculateSimpleScore(p),
      tokens: p.tokenCount
    })).sort((a, b) => b.score - a.score);
    
    // Select until budget exhausted
    let selectedTokens = 0;
    const selectedPatches: EpisodeMemoryPatch[] = [];
    
    for (const scored of scoredPatches) {
      if (selectedTokens + scored.tokens <= targetTokens) {
        selectedPatches.push(scored.patch);
        selectedTokens += scored.tokens;
      }
    }
    
    // Check which insights are preserved
    const preservedInsights = new Set<string>();
    for (const patch of selectedPatches) {
      for (const insight of patch.insights) {
        // Check if this insight matches any key insight
        for (const key of sessionA.keyInsights) {
          if (insight.text.toLowerCase().includes(key.toLowerCase()) ||
              key.toLowerCase().includes(insight.text.toLowerCase())) {
            preservedInsights.add(key);
          }
        }
      }
      
      // Also check decisions
      for (const decision of patch.decisions) {
        for (const key of sessionA.keyInsights) {
          if (decision.text.toLowerCase().includes(key.toLowerCase()) ||
              key.toLowerCase().includes(decision.text.toLowerCase())) {
            preservedInsights.add(key);
          }
        }
      }
    }
    
    results.push({
      testName: `continuity-budget-${Math.round(budget * 100)}pct`,
      keyInsights: sessionA.keyInsights,
      recalledInsights: Array.from(preservedInsights),
      fullInsightCount: sessionA.keyInsights.length,
      recallRate: preservedInsights.size / sessionA.keyInsights.length,
      tokenSaved: totalTokens - selectedTokens,
      tokenTotal: totalTokens,
      passed: preservedInsights.size / sessionA.keyInsights.length >= 0.7
    });
  }

  // Cross-episode continuity test
  const crossEpisodeResult = await testCrossEpisodeContinuity(sessionA, sessionB, patchesA);
  results.push(crossEpisodeResult);

  return results;
}

/**
 * Simple scoring for episode patches (placeholder for full SurvivalScorer)
 */
function calculateSimpleScore(patch: EpisodeMemoryPatch): number {
  // Decision importance
  const decisionScore = patch.decisions.reduce((sum, d) => sum + d.importance, 0) / 
    Math.max(1, patch.decisions.length);
  
  // Concept richness
  const conceptScore = Math.min(1, patch.concepts.size / 10);
  
  // Compression efficiency
  const compressionScore = Math.min(1, (patch.compressionRatio - 1) / 3);
  
  return (decisionScore * 0.5) + (conceptScore * 0.3) + (compressionScore * 0.2);
}

/**
 * Test if Session B can answer questions requiring Session A insights
 */
async function testCrossEpisodeContinuity(
  sessionA: SyntheticSession,
  sessionB: SyntheticSession,
  patchesA: EpisodeMemoryPatch[]
): Promise<ContinuityTestResult> {
  // Simulate asking Session B: "What was the key finding from Session A?"
  // Answer should require knowing about episode-aware compression
  
  const questionConcepts = new Set(["sessionA", "key", "finding"]);
  const relevantPatches = patchesA.filter(p => {
    // Check patch relevance to question
    for (const concept of p.concepts) {
      if (concept.includes("episode") || concept.includes("compression")) {
        return true;
      }
    }
    return false;
  });
  
  const hasKeyFinding = relevantPatches.some(p => 
    p.insights.some(i => i.text.includes("episode-aware")) ||
    p.decisions.some(d => d.text.includes("compression"))
  );
  
  return {
    testName: "cross-episode-continuity",
    keyInsights: ["Can answer questions requiring Session A context"],
    recalledInsights: hasKeyFinding ? ["Can answer questions requiring Session A context"] : [],
    fullInsightCount: 1,
    recallRate: hasKeyFinding ? 1 : 0,
    tokenSaved: 0,
    tokenTotal: patchesA.reduce((sum, p) => sum + p.tokenCount, 0),
    passed: hasKeyFinding
  };
}

export default {
  generateSyntheticResearchSession,
  runUnifiedBenchmark,
};
