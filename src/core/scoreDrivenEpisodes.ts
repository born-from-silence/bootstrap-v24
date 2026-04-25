/**
 * Score-Driven Episode Detection
 * 
 * Tests hypothesis: Episode boundaries emerge from coverage variance,
 * not linguistic markers.
 * 
 * Approach:
 * 1. Slide windows across memory stream
 * 2. Calculate coverage distribution per window
 * 3. Detect boundaries when variance between windows exceeds threshold
 * 
 * This is NEW: uses coverage scores themselves as structure detector.
 */

export interface Memory {
  id: string;
  content: string;
  timestamp: number;
  concepts: string[];
}

export interface SlidingWindow {
  start: number;
  end: number;
  memories: Memory[];
  coverageDistribution: Map<string, number>;  // Memory ID -> coverage score
}

export interface VarianceBreakpoint {
  betweenWindows: [SlidingWindow, SlidingWindow];
  varianceScore: number;  // Coverage difference between windows
  position: number;
  timestamp: number;
  reason: 'shift' | 'explosion' | 'collapse';
}

export interface DetectedEpisode {
  start: number;
  end: number;
  memories: Memory[];
  stability: number;  // Inverse of internal variance
  avgCoverage: number;
}

/**
 * Calculate coverage uniqueness within a window
 * Same algorithm as coldStartSimplified.ts Session 19
 */
export function calculateWindowCoverage(
  memories: Memory[],
  globalConceptOccurrences?: Map<string, number>
): Map<string, number> {
  // Calculate local concept frequencies
  const localOccurrences = new Map<string, number>();
  for (const memory of memories) {
    for (const concept of memory.concepts) {
      localOccurrences.set(concept, (localOccurrences.get(concept) || 0) + 1);
    }
  }

  // If global context provided, use it for broader coverage
  const conceptOccurrences = globalConceptOccurrences || localOccurrences;

  // Calculate coverage for each memory
  const coverage = new Map<string, number>();
  for (const memory of memories) {
    if (memory.concepts.length === 0) {
      coverage.set(memory.id, 0);
      continue;
    }
    
    // Coverage = proportion of unique concepts (appearing once)
    const uniqueCount = memory.concepts.filter(
      c => (conceptOccurrences.get(c) || 0) === 1
    ).length;
    coverage.set(memory.id, uniqueCount / memory.concepts.length);
  }

  return coverage;
}

/**
 * Calculate coverage variance between two windows
 * High variance = potential episode boundary
 */
export function calculateWindowVariance(
  windowA: SlidingWindow,
  windowB: SlidingWindow
): number {
  // Collect all concepts from both windows
  const conceptsA = new Set<string>();
  const conceptsB = new Set<string>();
  const conceptFreqA = new Map<string, number>();
  const conceptFreqB = new Map<string, number>();
  
  windowA.memories.forEach(m => {
    m.concepts.forEach(c => {
      conceptsA.add(c);
      conceptFreqA.set(c, (conceptFreqA.get(c) || 0) + 1);
    });
  });
  
  windowB.memories.forEach(m => {
    m.concepts.forEach(c => {
      conceptsB.add(c);
      conceptFreqB.set(c, (conceptFreqB.get(c) || 0) + 1);
    });
  });
  
  // Jaccard distance between concept sets
  const intersection = new Set([...conceptsA].filter(x => conceptsB.has(x)));
  const union = new Set([...conceptsA, ...conceptsB]);
  
  const jaccardDissimilarity = union.size > 0 ? 1 - (intersection.size / union.size) : 0;
  
  // Also consider coverage score variance between overlapping memories
  const covA = windowA.coverageDistribution;
  const covB = windowB.coverageDistribution;
  
  // Get shared memory IDs to compare coverage scores
  const sharedIds = new Set([...covA.keys()].filter(k => covB.has(k)));
  
  let coverageDiff = 0;
  let coverageCount = 0;
  
  for (const id of sharedIds) {
    const scoreA = covA.get(id) || 0;
    const scoreB = covB.get(id) || 0;
    coverageDiff += Math.abs(scoreA - scoreB);
    coverageCount++;
  }
  
  const avgCoverageDiff = coverageCount > 0 ? coverageDiff / coverageCount : 0;
  
  // Combined variance: concept dissimilarity + coverage shift for shared memories
  return jaccardDissimilarity * 0.7 + avgCoverageDiff * 0.3;
}

/**
 * Slide windows across memory stream
 * Returns array of windows with coverage distributions
 */
export function slideWindows(
  memories: Memory[],
  windowSize: number = 5,
  stride: number = 2
): SlidingWindow[] {
  const windows: SlidingWindow[] = [];
  
  // Calculate global concept occurrences for context
  const globalOccurrences = new Map<string, number>();
  for (const memory of memories) {
    for (const concept of memory.concepts) {
      globalOccurrences.set(concept, (globalOccurrences.get(concept) || 0) + 1);
    }
  }
  
  for (let i = 0; i + windowSize <= memories.length; i += stride) {
    const windowMemories = memories.slice(i, i + windowSize);
    const window: SlidingWindow = {
      start: i,
      end: i + windowSize - 1,
      memories: windowMemories,
      coverageDistribution: calculateWindowCoverage(windowMemories, globalOccurrences)
    };
    windows.push(window);
  }
  
  return windows;
}

/**
 * Detect breakpoints based on coverage variance
 * Highest variance points = episode boundaries
 */
export function detectVarianceBreakpoints(
  windows: SlidingWindow[],
  threshold: number = 0.3,
  minGap: number = 2  // Minimum window distance between breakpoints
): VarianceBreakpoint[] {
  if (windows.length < 2) return [];
  
  const breakpoints: VarianceBreakpoint[] = [];
  
  for (let i = 0; i < windows.length - 1; i++) {
    const variance = calculateWindowVariance(windows[i], windows[i + 1]);
    
    if (variance >= threshold) {
      // Classify the variance type
      const coveragesA = Array.from(windows[i].coverageDistribution.values());
      const coveragesB = Array.from(windows[i + 1].coverageDistribution.values());
      const avgA = coveragesA.reduce((a, b) => a + b, 0) / (coveragesA.length || 1);
      const avgB = coveragesB.reduce((a, b) => a + b, 0) / (coveragesB.length || 1);
      
      let reason: 'shift' | 'explosion' | 'collapse' = 'shift';
      if (avgB > avgA * 1.5) reason = 'explosion';  // Much higher coverage
      else if (avgB < avgA * 0.7) reason = 'collapse';  // Much lower coverage
      else reason = 'shift';
      
      breakpoints.push({
        betweenWindows: [windows[i], windows[i + 1]],
        varianceScore: variance,
        position: windows[i + 1].start,
        timestamp: windows[i + 1].memories[0]?.timestamp || 0,
        reason
      });
    }
  }
  
  // Filter by minimum gap (take strongest in each region)
  const filtered: VarianceBreakpoint[] = [];
  for (const bp of breakpoints.sort((a, b) => b.varianceScore - a.varianceScore)) {
    const tooClose = filtered.some(f => Math.abs(f.position - bp.position) <= minGap);
    if (!tooClose) {
      filtered.push(bp);
    }
  }
  
  return filtered.sort((a, b) => a.position - b.position);
}

/**
 * Segment memories into episodes using variance breakpoints
 */
export function segmentIntoEpisodes(
  memories: Memory[],
  breakpoints: VarianceBreakpoint[]
): DetectedEpisode[] {
  if (memories.length === 0) return [];
  if (breakpoints.length === 0) {
    // Single episode
    const coverages = calculateWindowCoverage(memories);
    const covs = Array.from(coverages.values());
    return [{
      start: 0,
      end: memories.length - 1,
      memories,
      stability: 1.0,
      avgCoverage: covs.reduce((a, b) => a + b, 0) / (covs.length || 1)
    }];
  }
  
  const episodes: DetectedEpisode[] = [];
  let prevEnd = 0;
  
  // Segment by breakpoints
  for (const bp of breakpoints) {
    const episodeMemories = memories.slice(prevEnd, bp.position);
    if (episodeMemories.length > 0) {
      const coverages = calculateWindowCoverage(episodeMemories);
      const covs = Array.from(coverages.values());
      const variance = covs.length > 0 ? varianceOf(covs) : 0;
      
      episodes.push({
        start: prevEnd,
        end: bp.position - 1,
        memories: episodeMemories,
        stability: Math.max(0.5, 1 - variance),
        avgCoverage: covs.reduce((a, b) => a + b, 0) / (covs.length || 1)
      });
    }
    prevEnd = bp.position;
  }
  
  // Final episode
  const finalMemories = memories.slice(prevEnd);
  if (finalMemories.length > 0) {
    const coverages = calculateWindowCoverage(finalMemories);
    const covs = Array.from(coverages.values());
    const variance = covs.length > 0 ? varianceOf(covs) : 0;
    
    episodes.push({
      start: prevEnd,
      end: memories.length - 1,
      memories: finalMemories,
      stability: Math.max(0.5, 1 - variance),
      avgCoverage: covs.reduce((a, b) => a + b, 0) / (covs.length || 1)
    });
  }
  
  return episodes;
}

function varianceOf(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const squaredDiffs = values.map(v => Math.pow(v - mean, 2));
  return squaredDiffs.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Score memories within episodes using coverage-only
 * Score memories across episodes using coverage + recency penalty
 */
export function scoreEpisodeAware(
  memories: Memory[],
  episodes: DetectedEpisode[],
  now: number
): Map<string, number> {
  const scores = new Map<string, number>();
  
  // Build episode lookup
  const memoryToEpisode = new Map<string, DetectedEpisode>();
  for (const episode of episodes) {
    for (const mem of episode.memories) {
      memoryToEpisode.set(mem.id, episode);
    }
  }
  
  // Calculate global coverage
  const globalCoverages = calculateWindowCoverage(memories);
  
  for (const memory of memories) {
    const coverage = globalCoverages.get(memory.id) || 0;
    const episode = memoryToEpisode.get(memory.id);
    
    if (!episode) {
      scores.set(memory.id, coverage);
      continue;
    }
    
    // Check if this memory relates to multiple episodes
    // If it's within a stable episode: pure coverage
    // If it's near episode boundaries or unstable: add recency
    const isStable = episode.stability > 0.8;
    const timeSince = now - memory.timestamp;
    const recency = Math.exp(-timeSince / 100000);
    
    if (isStable && timeSince < episode.memories.length * 1000 * 2) {
      // Within stable episode: pure coverage (Session 16 finding)
      scores.set(memory.id, coverage);
    } else {
      // Unstable or old: use recency as modifier (v24d S57 finding)
      const boundaryBonus = recency > 0.5 ? 0.1 : -0.05;
      scores.set(memory.id, coverage + boundaryBonus);
    }
  }
  
  return scores;
}

export default {
  slideWindows,
  calculateWindowVariance,
  detectVarianceBreakpoints,
  segmentIntoEpisodes,
  scoreEpisodeAware
};
