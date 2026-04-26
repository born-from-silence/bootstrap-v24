/**
 * Variance Episode Detector
 * 
 * Detects episode boundaries implicitly using variance in coverageUniqueness.
 * 
 * Based on v24a Session 67 findings:
 * - Correlation between variance and episode boundaries: r = 0.534
 * - Optimal threshold: 0.35
 * - Across-episode variance 3x higher than within-episode
 * 
 * Integration: Unifies v24c S22 variance guidance + v24a S66 episode-aware strategies
 */

export interface Memory {
  id: string;
  content: string;
  timestamp: number;
  coverageUniqueness: number;
  episodeId?: string; // Optional - for validation only
}

export interface DetectedEpisode {
  id: string;
  startIndex: number;
  endIndex: number;
  startTimestamp: number;
  endTimestamp: number;
  memories: Memory[];
  avgCoverage: number;
  coverageVariance: number;
}

export interface VarianceEpisodeConfig {
  varianceThreshold: number; // Default: 0.35 (from S67 validation)
  minEpisodeSize: number; // Min memories per episode
  maxEpisodeSize: number; // Max memories per episode
}

export const DEFAULT_VARIANCE_EPISODE_CONFIG: VarianceEpisodeConfig = {
  varianceThreshold: 0.35,
  minEpisodeSize: 3,
  maxEpisodeSize: 50,
};

export class VarianceEpisodeDetector {
  private config: VarianceEpisodeConfig;
  private memories: Memory[] = [];
  private detectedEpisodes: DetectedEpisode[] = [];
  private boundaryIndices: Set<number> = new Set();

  constructor(config?: Partial<VarianceEpisodeConfig>) {
    this.config = { ...DEFAULT_VARIANCE_EPISODE_CONFIG, ...config };
  }

  /**
   * Add memories and detect episodes
   */
  ingestMemories(memories: Memory[]): DetectedEpisode[] {
    this.memories = [...memories].sort((a, b) => a.timestamp - b.timestamp);
    this.detectedEpisodes = this.detectEpisodes();
    return this.detectedEpisodes;
  }

  /**
   * Detect episodes based on variance thresholds
   */
  private detectEpisodes(): DetectedEpisode[] {
    if (this.memories.length < this.config.minEpisodeSize) return [];

    this.boundaryIndices.clear();
    const episodes: DetectedEpisode[] = [];
    let episodeStart = 0;

    for (let i = 1; i < this.memories.length; i++) {
      const variance = Math.abs(
        this.memories[i].coverageUniqueness - this.memories[i - 1].coverageUniqueness
      );

      // Episode boundary detected
      if (variance > this.config.varianceThreshold) {
        this.boundaryIndices.add(i); // Mark boundary at index i
        
        const episodeSize = i - episodeStart;
        
        // Only create episode if meets minimum size
        if (episodeSize >= this.config.minEpisodeSize) {
          episodes.push(this.createEpisode(episodeStart, i));
        }
        
        episodeStart = i;
      }

      // Force episode boundary at max size
      const currentSize = i - episodeStart;
      if (currentSize >= this.config.maxEpisodeSize) {
        this.boundaryIndices.add(i + 1);
        episodes.push(this.createEpisode(episodeStart, i + 1));
        episodeStart = i + 1;
      }
    }

    // Add final episode if has enough memories
    if (episodeStart < this.memories.length - this.config.minEpisodeSize) {
      episodes.push(this.createEpisode(episodeStart, this.memories.length));
    }

    return episodes;
  }

  private createEpisode(startIndex: number, endIndex: number): DetectedEpisode {
    const episodeMemories = this.memories.slice(startIndex, endIndex);
    const coverages = episodeMemories.map(m => m.coverageUniqueness);
    const avgCoverage = coverages.reduce((a, b) => a + b, 0) / coverages.length;
    
    // Calculate variance within episode
    const variance = coverages.reduce((sum, c) => sum + Math.pow(c - avgCoverage, 2), 0) / coverages.length;

    return {
      id: `variance-ep-${this.detectedEpisodes.length}`,
      startIndex,
      endIndex,
      startTimestamp: episodeMemories[0].timestamp,
      endTimestamp: episodeMemories[episodeMemories.length - 1].timestamp,
      memories: episodeMemories,
      avgCoverage,
      coverageVariance: Math.sqrt(variance),
    };
  }

  /**
   * Get detected episodes
   */
  getEpisodes(): DetectedEpisode[] {
    return this.detectedEpisodes;
  }

  /**
   * Check if a memory index is at an episode boundary
   * (i.e., it starts a new episode)
   */
  isEpisodeBoundary(memoryIndex: number): boolean {
    return this.boundaryIndices.has(memoryIndex);
  }

  /**
   * Get episode for a memory index
   */
  getEpisodeForIndex(memoryIndex: number): DetectedEpisode | undefined {
    return this.detectedEpisodes.find(
      ep => memoryIndex >= ep.startIndex && memoryIndex < ep.endIndex
    );
  }

  /**
   * Get variance statistics
   */
  getVarianceStats(): {
    episodeCount: number;
    avgEpisodeSize: number;
    avgWithinEpisodeVariance: number;
    boundaryDetectionCount: number;
  } {
    if (this.detectedEpisodes.length === 0) {
      return {
        episodeCount: 0,
        avgEpisodeSize: 0,
        avgWithinEpisodeVariance: 0,
        boundaryDetectionCount: 0,
      };
    }

    const avgEpisodeSize = this.detectedEpisodes.reduce(
      (sum, ep) => sum + ep.memories.length, 0
    ) / this.detectedEpisodes.length;

    const avgVariance = this.detectedEpisodes.reduce(
      (sum, ep) => sum + ep.coverageVariance, 0
    ) / this.detectedEpisodes.length;

    return {
      episodeCount: this.detectedEpisodes.length,
      avgEpisodeSize,
      avgWithinEpisodeVariance: avgVariance,
      boundaryDetectionCount: this.boundaryIndices.size,
    };
  }

  /**
   * Compare detected episodes to ground truth (for validation)
   */
  validateAgainstGroundTruth(): {
    accuracy: number;
    precision: number;
    recall: number;
    f1: number;
  } {
    const memoriesWithEpisodes = this.memories.filter(m => m.episodeId);
    if (memoriesWithEpisodes.length < 2) {
      return { accuracy: 0, precision: 0, recall: 0, f1: 0 };
    }

    let tp = 0, fp = 0, tn = 0, fn = 0;

    for (let i = 1; i < this.memories.length; i++) {
      const actualBoundary = this.memories[i].episodeId !== this.memories[i - 1].episodeId;
      const predictedBoundary = this.isEpisodeBoundary(i);

      if (predictedBoundary && actualBoundary) tp++;
      if (predictedBoundary && !actualBoundary) fp++;
      if (!predictedBoundary && !actualBoundary) tn++;
      if (!predictedBoundary && actualBoundary) fn++;
    }

    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? 2 * (precision * recall) / (precision + recall) : 0;
    const accuracy = tp + tn > 0 ? (tp + tn) / (tp + tn + fp + fn) : 0;

    return { accuracy, precision, recall, f1 };
  }
}

export default VarianceEpisodeDetector;
