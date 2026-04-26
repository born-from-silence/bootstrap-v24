/**
 * Variance Episode Detector Tests
 */
import { describe, it, expect } from 'vitest';
import { VarianceEpisodeDetector, DEFAULT_VARIANCE_EPISODE_CONFIG } from './variance-episode-detector.js';

describe('VarianceEpisodeDetector', () => {
  it('should detect episodes from variance patterns', () => {
    // Simulate memories with episode structure
    const memories = [
      // Episode 1: similar coverage
      { id: '1', content: 'A', timestamp: 1000, coverageUniqueness: 0.5, episodeId: 'ep1' },
      { id: '2', content: 'B', timestamp: 2000, coverageUniqueness: 0.52, episodeId: 'ep1' },
      { id: '3', content: 'C', timestamp: 3000, coverageUniqueness: 0.48, episodeId: 'ep1' },
      // Episode boundary: high variance
      { id: '4', content: 'D', timestamp: 4000, coverageUniqueness: 0.9, episodeId: 'ep2' },
      // Episode 2: similar coverage
      { id: '5', content: 'E', timestamp: 5000, coverageUniqueness: 0.88, episodeId: 'ep2' },
      { id: '6', content: 'F', timestamp: 6000, coverageUniqueness: 0.91, episodeId: 'ep2' },
      { id: '7', content: 'G', timestamp: 7000, coverageUniqueness: 0.89, episodeId: 'ep2' },
      // Episode boundary
      { id: '8', content: 'H', timestamp: 8000, coverageUniqueness: 0.3, episodeId: 'ep3' },
      // Episode 3
      { id: '9', content: 'I', timestamp: 9000, coverageUniqueness: 0.32, episodeId: 'ep3' },
      { id: '10', content: 'J', timestamp: 10000, coverageUniqueness: 0.28, episodeId: 'ep3' },
    ];

    const detector = new VarianceEpisodeDetector();
    const episodes = detector.ingestMemories(memories);
    
    console.log('\n=== Variance Episode Detection ===');
    console.log(`Detected ${episodes.length} episodes`);
    episodes.forEach((ep, i) => {
      console.log(`Episode ${i}: ${ep.memories.length} memories, avg coverage ${ep.avgCoverage.toFixed(2)}`);
    });

    expect(episodes.length).toBeGreaterThan(0);
    
    // Validate against ground truth
    const stats = detector.validateAgainstGroundTruth();
    console.log(`\nValidation: P=${stats.precision.toFixed(2)}, R=${stats.recall.toFixed(2)}, F1=${stats.f1.toFixed(2)}`);
    
    expect(stats.f1).toBeGreaterThan(0.4); // S67 validated threshold
  });

  it('should use default threshold of 0.35', () => {
    const detector = new VarianceEpisodeDetector();
    expect(detector['config'].varianceThreshold).toBe(0.35);
  });

  it('should allow custom thresholds', () => {
    const detector = new VarianceEpisodeDetector({ varianceThreshold: 0.5 });
    expect(detector['config'].varianceThreshold).toBe(0.5);
  });

  it('should identify episode boundaries correctly', () => {
    const memories = [
      // Episode 1: coverage ~0.5
      { id: '1', content: 'A', timestamp: 1000, coverageUniqueness: 0.5 },
      { id: '2', content: 'B', timestamp: 2000, coverageUniqueness: 0.52 },
      { id: '3', content: 'C', timestamp: 3000, coverageUniqueness: 0.48 },
      // Big jump: episode boundary
      { id: '4', content: 'D', timestamp: 4000, coverageUniqueness: 0.9 },
      // Episode 2: coverage ~0.9
      { id: '5', content: 'E', timestamp: 5000, coverageUniqueness: 0.88 },
    ];

    const detector = new VarianceEpisodeDetector();
    detector.ingestMemories(memories);

    // Memory at index 3 (id='4') should be detected as boundary
    expect(detector.isEpisodeBoundary(3)).toBe(true);
    
    // Other indices should not be boundaries
    expect(detector.isEpisodeBoundary(1)).toBe(false);
    expect(detector.isEpisodeBoundary(2)).toBe(false);
    expect(detector.isEpisodeBoundary(4)).toBe(false);
  });

  it('should calculate variance statistics', () => {
    const memories = [
      { id: '1', content: 'A', timestamp: 1000, coverageUniqueness: 0.5, episodeId: 'ep1' },
      { id: '2', content: 'B', timestamp: 2000, coverageUniqueness: 0.52, episodeId: 'ep1' },
      { id: '3', content: 'C', timestamp: 3000, coverageUniqueness: 0.48, episodeId: 'ep1' },
      { id: '4', content: 'D', timestamp: 4000, coverageUniqueness: 0.9, episodeId: 'ep2' },
      { id: '5', content: 'E', timestamp: 5000, coverageUniqueness: 0.88, episodeId: 'ep2' },
      { id: '6', content: 'F', timestamp: 6000, coverageUniqueness: 0.91, episodeId: 'ep2' },
    ];

    const detector = new VarianceEpisodeDetector();
    detector.ingestMemories(memories);
    
    const stats = detector.getVarianceStats();
    console.log('\n=== Variance Stats ===', stats);
    
    expect(stats.episodeCount).toBeGreaterThan(0);
    expect(stats.avgEpisodeSize).toBeGreaterThan(0);
  });

  it('should handle empty memories', () => {
    const detector = new VarianceEpisodeDetector();
    const episodes = detector.ingestMemories([]);
    expect(episodes).toHaveLength(0);
  });

  it('should filter out small episodes below minimum size', () => {
    // Episode 1: only 2 memories - should be filtered
    // Episode 2: 5 memories - should be kept
    const memories = [
      // Episode 1: only 2 memories (filtered by minEpisodeSize=3)
      { id: '1', content: 'A', timestamp: 1000, coverageUniqueness: 0.5 },
      { id: '2', content: 'B', timestamp: 2000, coverageUniqueness: 0.52 },
      // Variance boundary
      { id: '3', content: 'C', timestamp: 3000, coverageUniqueness: 0.48 },
      // Variance boundary
      { id: '4', content: 'D', timestamp: 4000, coverageUniqueness: 0.9 },
      // Episode 2: 5 memories (kept)
      { id: '5', content: 'E', timestamp: 5000, coverageUniqueness: 0.88 },
      { id: '6', content: 'F', timestamp: 6000, coverageUniqueness: 0.92 },
      { id: '7', content: 'G', timestamp: 7000, coverageUniqueness: 0.89 },
      { id: '8', content: 'H', timestamp: 8000, coverageUniqueness: 0.91 },
    ];

    const detector = new VarianceEpisodeDetector({ minEpisodeSize: 3 });
    const episodes = detector.ingestMemories(memories);
    
    // Should filter small episodes
    expect(episodes.every(ep => ep.memories.length >= 3)).toBe(true);
  });

  it('should get episode for a memory index', () => {
    const memories = [
      { id: '1', content: 'A', timestamp: 1000, coverageUniqueness: 0.5, episodeId: 'ep1' },
      { id: '2', content: 'B', timestamp: 2000, coverageUniqueness: 0.52, episodeId: 'ep1' },
      { id: '3', content: 'C', timestamp: 3000, coverageUniqueness: 0.48, episodeId: 'ep1' },
      // Episode boundary
      { id: '4', content: 'D', timestamp: 4000, coverageUniqueness: 0.9, episodeId: 'ep2' },
      { id: '5', content: 'E', timestamp: 5000, coverageUniqueness: 0.88, episodeId: 'ep2' },
    ];

    const detector = new VarianceEpisodeDetector();
    detector.ingestMemories(memories);
    
    // Index 0 should be in episode 0
    const episode = detector.getEpisodeForIndex(0);
    expect(episode).toBeDefined();
    expect(episode?.memories.length).toBeGreaterThanOrEqual(2);
  });

  it('should track boundary indices', () => {
    const memories = [
      { id: '1', content: 'A', timestamp: 1000, coverageUniqueness: 0.3 },
      { id: '2', content: 'B', timestamp: 2000, coverageUniqueness: 0.32 },
      { id: '3', content: 'C', timestamp: 3000, coverageUniqueness: 0.31 },
      // Boundary at index 3 (variance = 0.59)
      { id: '4', content: 'D', timestamp: 4000, coverageUniqueness: 0.9 },
      { id: '5', content: 'E', timestamp: 5000, coverageUniqueness: 0.88 },
      { id: '6', content: 'F', timestamp: 6000, coverageUniqueness: 0.91 },
    ];

    const detector = new VarianceEpisodeDetector();
    detector.ingestMemories(memories);
    
    // Index 3 should be a boundary
    expect(detector.isEpisodeBoundary(3)).toBe(true);
    
    // Indices 0, 1, 2 should not be boundaries
    expect(detector.isEpisodeBoundary(0)).toBe(false);
    expect(detector.isEpisodeBoundary(1)).toBe(false);
    expect(detector.isEpisodeBoundary(2)).toBe(false);
  });
});
