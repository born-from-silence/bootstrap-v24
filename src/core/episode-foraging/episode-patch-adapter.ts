/**
 * Episode → Patch Adapter
 * 
 * Converts EpisodeSummary (from v24d EpisodeSummarizer)
 * into MemoryPatch (for v24a ForagingScorer)
 * 
 * Enables episode-aware foraging with semantic navigation.
 */
import type { EpisodeSummary, Decision, Insight } from "../episode-summary";
import type { MemoryPatch } from "../cold-start/foraging-scorer";

/**
 * Extended MemoryPatch with episode-specific metadata
 */
export interface EpisodeMemoryPatch extends MemoryPatch {
  /** Episode topic from summarizer */
  episodeTopic: string;
  /** Whether this patch has summary metadata */
  isEpisodeSummary: boolean;
  /** Decisions extracted by summarizer */
  decisions: Decision[];
  /** Insights extracted by summarizer */
  insights: Insight[];
  /** Concept associations for spreading activation */
  conceptAssociations: Map<string, string[]>;
  /** Compression ratio achieved */
  compressionRatio: number;
}

/**
 * Convert EpisodeSummary to EpisodeMemoryPatch
 * 
 * Enables using compressed episode summaries as foraging patches
 * with higher semantic density than raw message patches.
 */
export function episodeToPatch(summary: EpisodeSummary): EpisodeMemoryPatch {
  // Build concept set from all semantic elements
  const concepts = new Set<string>(
    summary.concepts.map((c: string) => c.toLowerCase())
  );
  
  // Add decision text keywords
  summary.decisions.forEach((d: Decision) => {
    const keywords = extractKeywords(d.text);
    keywords.forEach((k: string) => concepts.add(k));
  });
  
  // Add insight text keywords
  summary.insights.forEach((i: Insight) => {
    const keywords = extractKeywords(i.text);
    keywords.forEach((k: string) => concepts.add(k));
  });

  const compressionRatio = summary.originalTokenCount > 0 
    ? summary.originalTokenCount / summary.compressedTokenCount 
    : 1.0;

  return {
    id: `episode-${summary.episodeId}`,
    messages: [], // Episodes are summaries, not raw messages
    tokenCount: summary.compressedTokenCount,
    lastActive: summary.timestamp + summary.duration,
    episode: summary.topic,
    concepts,
    episodeTopic: summary.topic,
    isEpisodeSummary: true,
    decisions: summary.decisions,
    insights: summary.insights,
    conceptAssociations: summary.conceptAssociations,
    compressionRatio,
  };
}

/**
 * Calculate semantic distance between two episode patches
 * 
 * Distance = 1 - similarity, where similarity considers:
 * - Direct concept overlap (shared concepts)
 * - Association overlap (concepts that connect via associations)
 * - Topic similarity
 * 
 * Lower distance = more related content
 */
export function calculateSemanticDistance(
  patchA: EpisodeMemoryPatch,
  patchB: EpisodeMemoryPatch
): number {
  // Direct concept overlap (Jaccard similarity)
  const conceptsA = patchA.concepts;
  const conceptsB = patchB.concepts;
  const intersection = new Set([...conceptsA].filter(x => conceptsB.has(x)));
  const union = new Set([...conceptsA, ...conceptsB]);
  const jaccard = union.size > 0 ? intersection.size / union.size : 0;

  // Association overlap check
  let associationScore = 0;
  for (const [concept, related] of patchA.conceptAssociations.entries()) {
    const relatedSet = new Set(related.map((r: string) => r.toLowerCase()));
    for (const bConcept of conceptsB) {
      if (relatedSet.has(bConcept) || patchB.conceptAssociations.has(bConcept)) {
        associationScore += 0.1; // Small bonus for association links
      }
    }
  }
  associationScore = Math.min(associationScore, 0.5);

  // Topic similarity (exact match = 1.0, no match = 0.0)
  const topicScore = patchA.episodeTopic.toLowerCase() === patchB.episodeTopic.toLowerCase() ? 1.0 : 0.0;

  // Combined similarity
  const similarity = (jaccard * 0.6) + (associationScore * 0.3) + (topicScore * 0.1);
  
  // Distance = 1 - similarity
  return 1 - Math.min(1, similarity);
}

/**
 * Score episode patch for navigation quality
 * Higher score = better navigation anchor
 */
export function calculateNavigationScore(patch: EpisodeMemoryPatch): number {
  if (!patch.isEpisodeSummary) return 0.5; // Default for non-episode

  // Decision quality: more high-importance decisions = better anchor
  const decisionScore = patch.decisions.length > 0 
    ? patch.decisions.reduce((sum: number, d: Decision) => sum + d.importance, 0) / patch.decisions.length 
    : 0.0;

  // Association richness: more associations = more spread potential
  const associationCount = Array.from(patch.conceptAssociations.values())
    .reduce((sum: number, arr: string[]) => sum + arr.length, 0);
  const spreadScore = Math.min(1, associationCount / 20); // Normalize

  // Compression: higher compression = denser information
  const compressionScore = Math.min(1, (patch.compressionRatio - 1) / 5); // Normalize, assumes 5:1 is excellent

  return (decisionScore * 0.4) + (spreadScore * 0.35) + (compressionScore * 0.25);
}

/**
 * Extract keywords from text (simple implementation)
 */
function extractKeywords(text: string): string[] {
  // Remove punctuation, split into words, filter for meaning
  const words = text
    .toLowerCase()
    .replace(/[.,!?;:]/g, '')
    .split(/\s+/)
    .filter((w: string) => w.length > 3)
    .filter((w: string) => !isStopWord(w));
  
  // Return unique keywords
  return [...new Set(words)];
}

/**
 * Simple stop word filter
 */
function isStopWord(word: string): boolean {
  const stopWords = new Set([
    'that', 'with', 'have', 'this', 'will', 'your', 'from', 'they', 'been', 'call', 
    'also', 'each', 'which', 'their', 'would', 'there', 'should'
  ]);
  return stopWords.has(word);
}

export default { episodeToPatch, calculateSemanticDistance, calculateNavigationScore };
