/**
 * Episode-to-Patch Adapter
 * 
 * Converts EpisodeSummary (from v24d EpisodeSummarizer) 
 * into MemoryPatch format (matching v24a ForagingScorer)
 * 
 * Pure v24d implementation - no dependency on v24a files.
 * This adapter enables Phase 2 ColdStartOrchestrator integration.
 */

import type { 
  EpisodeSummary, 
  Decision, 
  Constraint, 
  Insight 
} from "./episode-summarizer.js";

/**
 * MemoryPatch interface as defined by v24a ForagingScorer
 * We replicate it here to avoid cross-module coupling
 */
export interface MemoryPatch {
  id: string;
  messages: Array<{
    role: string;
    content: string;
    timestamp?: number;
  }>;
  tokenCount: number;
  lastActive: number;
  episode?: string;
  concepts: Set<string>;
}

/**
 * Extended patch with episode-specific metadata
 */
export interface EpisodeMemoryPatch extends MemoryPatch {
  episodeTopic: string;
  isEpisodeSummary: boolean;
  decisions: Decision[];
  constraints: Constraint[];
  insights: Insight[];
  conceptAssociations: Map<string, string[]>;
  compressionRatio: number;
  originalTokenCount: number;
}

/**
 * Convert EpisodeSummary to EpisodeMemoryPatch
 * 
 * Key transformations:
 * 1. Episode ID → Patch ID
 * 2. Concepts (with decisions/insights) → concept Set
 * 3. Decisions/constraints/insights → structured metadata
 * 4. Token counts → cost values
 */
export function episodeToPatch(summary: EpisodeSummary): EpisodeMemoryPatch {
  // Build concept set from all semantic elements
  const concepts = new Set<string>(
    summary.concepts.map(c => c.toLowerCase())
  );
  
  // Add decision keywords
  summary.decisions.forEach(d => {
    const keywords = extractKeywords(d.text);
    keywords.forEach(k => concepts.add(k));
  });
  
  // Add insight keywords
  summary.insights.forEach(i => {
    const keywords = extractKeywords(i.text);
    keywords.forEach(k => concepts.add(k));
  });

  const compressionRatio = summary.originalTokenCount > 0 
    ? summary.originalTokenCount / summary.compressedTokenCount 
    : 1.0;

  return {
    id: `episode-${summary.episodeId}`,
    messages: [], // Episode patches are summaries, not raw messages
    tokenCount: summary.compressedTokenCount,
    lastActive: summary.timestamp + summary.duration,
    episode: summary.topic,
    concepts,
    episodeTopic: summary.topic,
    isEpisodeSummary: true,
    decisions: summary.decisions,
    constraints: summary.constraints,
    insights: summary.insights,
    conceptAssociations: summary.conceptAssociations,
    compressionRatio,
    originalTokenCount: summary.originalTokenCount,
  };
}

/**
 * Batch convert EpisodeSummary array to EpisodeMemoryPatch array
 */
export function episodesToPatches(summaries: EpisodeSummary[]): EpisodeMemoryPatch[] {
  return summaries.map(episodeToPatch);
}

/**
 * Calculate semantic distance between two episode patches
 * 
 * Distance = 1 - similarity
 * Similarity considers:
 * - Direct concept overlap (Jaccard)
 * - Association overlap (spreading activation potential)
 * - Topic similarity
 */
export function calculateSemanticDistance(
  patchA: EpisodeMemoryPatch,
  patchB: EpisodeMemoryPatch
): number {
  // Jaccard similarity for direct concept overlap
  const intersection = new Set(
    [...patchA.concepts].filter(x => patchB.concepts.has(x))
  );
  const union = new Set([...patchA.concepts, ...patchB.concepts]);
  const jaccard = union.size > 0 ? intersection.size / union.size : 0;

  // Association overlap via spreading activation
  let associationScore = 0;
  for (const [concept, related] of patchA.conceptAssociations.entries()) {
    const relatedSet = new Set(related.map(r => r.toLowerCase()));
    for (const bConcept of patchB.concepts) {
      if (relatedSet.has(bConcept) || patchB.conceptAssociations.has(bConcept)) {
        associationScore += 0.1;
      }
    }
  }
  associationScore = Math.min(associationScore, 0.5); // Cap at 0.5

  // Topic similarity (exact match = 1.0)
  const topicScore = patchA.episodeTopic.toLowerCase() === patchB.episodeTopic.toLowerCase() 
    ? 1.0 
    : 0.0;

  // Combined similarity
  const similarity = (jaccard * 0.6) + (associationScore * 0.3) + (topicScore * 0.1);
  return 1 - Math.min(1, similarity);
}

/**
 * Score patch for navigation quality
 * Higher score = better "anchor" for foraging
 */
export function calculateNavigationScore(patch: EpisodeMemoryPatch): number {
  if (!patch.isEpisodeSummary) return 0.5;

  // Decision density (high-importance decisions = better anchor)
  const decisionScore = patch.decisions.length > 0
    ? patch.decisions.reduce((sum, d) => sum + d.importance, 0) / patch.decisions.length
    : 0;

  // Association richness (spread potential)
  const associationCount = Array.from(patch.conceptAssociations.values())
    .reduce((sum, arr) => sum + arr.length, 0);
  const spreadScore = Math.min(1, associationCount / 20);

  // Compression efficiency
  const compressionScore = Math.min(1, (patch.compressionRatio - 1) / 5);

  return (decisionScore * 0.4) + (spreadScore * 0.35) + (compressionScore * 0.25);
}

/**
 * Extract keywords from text for concept enrichment
 */
function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[.,!?;:]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 3)
    .filter(w => !isStopWord(w));
  return [...new Set(words)];
}

/**
 * Simple stop word filter
 */
function isStopWord(word: string): boolean {
  const stopWords = new Set([
    'that', 'with', 'have', 'this', 'will', 'your', 'from', 'they', 'been',
    'call', 'also', 'each', 'which', 'their', 'would', 'there', 'should'
  ]);
  return stopWords.has(word);
}

export default {
  episodeToPatch,
  episodesToPatches,
  calculateSemanticDistance,
  calculateNavigationScore
};
