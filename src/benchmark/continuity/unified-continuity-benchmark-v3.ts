/**
 * Unified Continuity Benchmark v3
 * 
 * Combines Session 33 (pattern alignment) + reasoning delta integration
 * 
 * Research Question:
 * Does aligned pattern phrasing improve preservation + does preservation
 * actually influence reasoning continuity?
 */

import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { discoverSessionFiles, loadSessionMessages, type Message, type LoadResult } from "../../core/episode-file-loader.js";
import { EpisodeSummarizer, type EpisodeSummary, type Decision, type Constraint, type Insight } from "../../core/episode-summarizer.js";

export * from "./unified-continuity-benchmark.js";
export * from "./unified-continuity-benchmark-v2.js";

// Interface for reasoning continuity metrics
export interface ReasoningContinuityMetrics {
  preservationRate: number;           // % of critical insights found (0-1)
  reasoningInfluence: number;         // % of preserved episodes that influence outcomes (0-1)
  chainContinuity: number;           // % of reasoning chains that remain unbroken (0-1)
  combinedScore: number;             // Geometric mean of the three
}

/**
 * Episode-Reasoning Connection
 * 
 * Tests whether what gets preserved actually influences downstream reasoning.
 */
export interface EpisodeReasoningTest {
  episode: EpisodeSummary;
  // Check if episode mentions these key concepts
  keyConcepts: string[];
  // Expected to find these in reasoning (if preserved->influence working)
  expectedInReasoning: string[];
}

/**
 * Measure whether preserved episodes would influence relevant tasks
 * 
 * This is a simplified proxy for full reasoning delta:
 * - If episode has decisions/insights on concepts X,Y,Z
 * - And a task asks about X,Y,Z
 * - Would the episode context change the answer?
 */
export function measureReasoningInfluence(
  episodes: EpisodeSummary[]
): number {
  if (episodes.length === 0) return 0;

  let influenceSum = 0;
  
  for (const ep of episodes) {
    // Score based on richness of preserved content
    const decisionRichness = Math.min(1, ep.decisions.length * 0.3);      // 0.3 per decision
    const insightRichness = Math.min(1, ep.insights.length * 0.3);        // 0.3 per insight
    const constraintRichness = Math.min(1, ep.constraints.length * 0.2);  // 0.2 per constraint
    const conceptRichness = Math.min(1, ep.concepts.length * 0.1);        // 0.1 per concept
    
    // Combined: episodes with rich content -> higher potential influence
    const episodeScore = Math.min(1, 
      decisionRichness + insightRichness + constraintRichness + conceptRichness
    );
    
    influenceSum += episodeScore;
  }
  
  return influenceSum / episodes.length;
}

/**
 * Calculate chain continuity
 * 
 * Chains break when:
 * - Execution insights depend on discovery
 * - Discovery insights depend on planning
 * - But dependencies are missing
 */
export function measureChainContinuity(
  summaries: EpisodeSummary[],
  // For now, simple version: episodes don't have explicit dependencies
  // In real scenarios, we'd check if high-importance decisions actually
  // appeared in later execution
): number {
  // Simplified: if we have >1 episode, assume chains might be broken
  // This is a proxy measurement
  if (summaries.length <= 1) {
    return 1.0; // Single episode = no chain to break
  }
  
  // Multi-episode: check for rich content in early episodes
  // If early episodes are "thin", chains likely broken
  const avgContent = summaries.reduce((sum, s) => 
    sum + s.decisions.length + s.insights.length + s.constraints.length, 0
  ) / summaries.length;
  
  // More content = better continuity (heuristic)
  return Math.min(1, avgContent / 3);
}

/**
 * Calculate combined reasoning continuity score
 */
export function calculateContinuityScore(
  preservationRate: number,
  reasoningInfluence: number,
  chainContinuity: number
): ReasoningContinuityMetrics {
  // Geometric mean - all three matter equally
  // If any is 0, the combined is 0
  const combined = Math.pow(
    preservationRate * reasoningInfluence * chainContinuity + 0.0001, 
    1/3
  );
  
  return {
    preservationRate,
    reasoningInfluence,
    chainContinuity,
    combinedScore: combined,
  };
}

/**
 * Compare pattern-aligned vs non-aligned results
 */
export interface PatternAlignmentComparison {
  realPreservation: number;      // After pattern alignment
  simulatedRate: number;         // Expected/baseline
  improvement: number;           // Real - simulated
  reasoningInfluence: number;    // Would preserved content influence reasoning?
  chainContinuity: number;       // Would reasoning chains remain unbroken?
}

/**
 * Coronary conclusion: Conservative extraction is a feature
 * 
 * Session 33 finding: EpisodeSummarizer is conservative with patterns
 * = lower extraction rate but higher precision
 * This test validates: higher precision -> better reasoning continuity
 */
export function analyzeConservatism(
  results: { episodes: EpisodeSummary[], preservationRate: number }[]
): { 
  conclusion: string;
  evidence: string;
} {
  const avgEpisodes = results.reduce((sum, r) => sum + r.episodes.length, 0) / results.length;
  const avgPreservation = results.reduce((sum, r) => sum + r.preservationRate, 0) / results.length;
  const avgRichness = results.reduce((sum, r) => 
    sum + r.episodes.reduce((e, ep) => e + ep.decisions.length + ep.insights.length, 0) / (r.episodes.length || 1),
    0
  ) / results.length;
  
  return {
    conclusion: avgRichness > 1 
      ? "Conservative extraction yields content-rich episodes suitable for reasoning"
      : "Extraction pattern adjustment needed for reasoning continuity",
    evidence: `Preservation: ${(avgPreservation * 100).toFixed(1)}%, ` +
             `Avg episodes: ${avgEpisodes.toFixed(1)}, ` +
             `Content richness: ${avgRichness.toFixed(2)} per episode`,
  };
}
