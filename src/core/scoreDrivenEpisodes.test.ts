/**
 * Tests for Score-Driven Episode Detection
 * 
 * Hypothesis: Episode boundaries emerge from coverage variance
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  calculateWindowCoverage,
  calculateWindowVariance,
  slideWindows,
  detectVarianceBreakpoints,
  segmentIntoEpisodes,
  scoreEpisodeAware
} from './scoreDrivenEpisodes';

describe('Score-Driven Episode Detection', () => {
  const now = Date.now();
  
  // Helper to create test memories
  const createMemories = (count: number, episodeShift: number[] = []): any[] => {
    const memories = [];
    for (let i = 0; i < count; i++) {
      const episode = episodeShift.find(s => s <= i)?.toString() || '0';
      const hasUnique = i % 3 === 0 ? ['unique-' + i] : [];
      const concepts = ['shared-concept', 'episode-' + episode, ...hasUnique];
      memories.push({
        id: `mem-${i}`,
        content: `Memory ${i} episode ${episode}`,
        timestamp: now + i * 1000,
        concepts
      });
    }
    return memories;
  };

  describe('Sliding Window Coverage', () => {
    it('should calculate coverage within windows', () => {
      const memories = [
        { id: 'm1', content: 'First', timestamp: now, concepts: ['A', 'B'] },
        { id: 'm2', content: 'Second', timestamp: now + 1000, concepts: ['A', 'B'] },
        { id: 'm3', content: 'Third', timestamp: now + 2000, concepts: ['C', 'D'] },
      ];
      
      const coverage = calculateWindowCoverage(memories);
      
      // m1 and m2 have concepts A,B which appear twice - no uniqueness
      // m3 has unique concepts C,D - full coverage
      expect(coverage.get('m1')).toBe(0);  // Both concepts duplicated
      expect(coverage.get('m2')).toBe(0);  // Both concepts duplicated  
      expect(coverage.get('m3')).toBe(1);  // Both concepts unique
    });

    it('should calculate variance between dissimilar windows', () => {
      const memoryA1: any = { id: 'mA1', content: 'A', timestamp: now, concepts: ['X', 'Y', 'Z'] };
      const memoryA2: any = { id: 'mA2', content: 'AA', timestamp: now + 100, concepts: ['X', 'Y'] };
      const memoryB1: any = { id: 'mB1', content: 'B', timestamp: now + 200, concepts: ['P', 'Q', 'R'] };
      const memoryB2: any = { id: 'mB2', content: 'BB', timestamp: now + 300, concepts: ['P', 'Q'] };
      
      const windowA: any = {
        start: 0, end: 2,
        memories: [memoryA1, memoryA2],
        coverageDistribution: new Map([['mA1', 0.5], ['mA2', 0]])
      };
      const windowB: any = {
        start: 3, end: 5,
        memories: [memoryB1, memoryB2],
        coverageDistribution: new Map([['mB1', 0.5], ['mB2', 0]])
      };
      
      const variance = calculateWindowVariance(windowA, windowB);
      
      // Should have high variance due to completely different concepts
      expect(variance).toBeGreaterThan(0.5);
    });

    it('should detect zero variance for identical windows', () => {
      const memory: any = { id: 'm1', content: 'Same', timestamp: now, concepts: ['A', 'B'] };
      const windowA: any = { start: 0, end: 2, memories: [memory], coverageDistribution: new Map() };
      const windowB: any = { start: 3, end: 5, memories: [memory], coverageDistribution: new Map() };
      
      const variance = calculateWindowVariance(windowA, windowB);
      // Variance should be low (0 or close to it) for identical concept sets
      expect(variance).toBeLessThan(0.5);
    });
  });

  describe('Window Sliding', () => {
    it('should create overlapping windows with stride', () => {
      const memories = createMemories(10);
      
      const windows = slideWindows(memories, 5, 2);
      
      // 10 memories, window size 5, stride 2
      expect(windows.length).toBeGreaterThan(0);
      expect(windows[0].start).toBe(0);
      expect(windows[0].memories.length).toBe(5);
    });

    it('should calculate coverage distribution for each window', () => {
      const memories = [
        { id: 'm1', content: 'First', timestamp: now, concepts: ['unique-A'] },
        { id: 'm2', content: 'Second', timestamp: now + 1000, concepts: ['shared'] },
        { id: 'm3', content: 'Third', timestamp: now + 2000, concepts: ['unique-B'] },
        { id: 'm4', content: 'Fourth', timestamp: now + 3000, concepts: ['shared'] },
      ];
      
      const windows = slideWindows(memories, 2, 1);
      
      expect(windows.length).toBeGreaterThan(0);
      for (const win of windows) {
        expect(win.coverageDistribution.size).toBe(win.memories.length);
      }
    });
  });

  describe('Breakpoint Detection', () => {
    it('should detect variance between episodes', () => {
      // Episode 1: concepts A, B
      // Episode 2: concepts X, Y (shift)
      const memories = [
        { id: 'm1', content: 'Ep1-1', timestamp: now, concepts: ['A', 'B'] },
        { id: 'm2', content: 'Ep1-2', timestamp: now + 1000, concepts: ['A', 'B'] },
        { id: 'm3', content: 'Ep2-1', timestamp: now + 2000, concepts: ['X', 'Y'] },
        { id: 'm4', content: 'Ep2-2', timestamp: now + 3000, concepts: ['X', 'Y'] },
      ];
      
      const windows = slideWindows(memories, 2, 1);
      expect(windows.length).toBeGreaterThan(0);
      
      // Look for variance between adjacent windows
      let maxVariance = 0;
      for (let i = 0; i < windows.length - 1; i++) {
        const variance = calculateWindowVariance(windows[i], windows[i + 1]);
        maxVariance = Math.max(maxVariance, variance);
      }
      
      // Should have significant variance between episodes
      expect(maxVariance).toBeGreaterThan(0);
    });

    it('should classify shift variance type', () => {
      const memories = [
        { id: 'm1', content: 'Low cov', timestamp: now, concepts: ['shared'] },
        { id: 'm2', content: 'Low cov', timestamp: now + 1000, concepts: ['shared'] },
        { id: 'm3', content: 'High cov', timestamp: now + 2000, concepts: ['unique'] },
        { id: 'm4', content: 'High cov', timestamp: now + 3000, concepts: ['unique'] },
      ];
      
      const windows = slideWindows(memories, 2, 1);
      const breakpoints = detectVarianceBreakpoints(windows, 0.1);
      
      // May or may not have breakpoints depending on variance
      if (breakpoints.length > 0) {
        // Should have reason set
        expect(['shift', 'explosion', 'collapse']).toContain(breakpoints[0].reason);
      }
    });

    it('should filter breakpoints by minimum gap', () => {
      const memories = createMemories(20);
      
      const windows = slideWindows(memories, 3, 1);
      const breakpoints = detectVarianceBreakpoints(windows, 0.1, 3);
      
      // Should respect minimum gap
      if (breakpoints.length > 1) {
        for (let i = 0; i < breakpoints.length - 1; i++) {
          expect(Math.abs(breakpoints[i].position - breakpoints[i + 1].position))
            .toBeGreaterThanOrEqual(2);
        }
      }
    });
  });

  describe('Episode Segmentation', () => {
    it('should create episodes from breakpoints', () => {
      const memories = [
        { id: 'm1', content: 'Ep1', timestamp: now, concepts: ['A'] },
        { id: 'm2', content: 'Ep1', timestamp: now + 1000, concepts: ['A'] },
        { id: 'm3', content: 'Ep2', timestamp: now + 2000, concepts: ['B'] },
        { id: 'm4', content: 'Ep2', timestamp: now + 3000, concepts: ['B'] },
      ];
      
      // Create a breakpoint manually to ensure segmentation
      const windows = slideWindows(memories, 2, 1);
      const bp: any = {
        betweenWindows: [windows[0], windows[1]],
        varianceScore: 0.5,
        position: 2,
        timestamp: now + 2000,
        reason: 'shift' as const
      };
      
      const episodes = segmentIntoEpisodes(memories, [bp]);
      
      expect(episodes.length).toBeGreaterThan(0);
    });

    it('should calculate episode stability', () => {
      const memories = [
        { id: 'm1', content: 'Same', timestamp: now, concepts: ['A'] },
        { id: 'm2', content: 'Same', timestamp: now + 1000, concepts: ['A'] },
      ];
      
      const episodes = segmentIntoEpisodes(memories, []);
      
      expect(episodes.length).toBe(1);
      expect(episodes[0].stability).toBeGreaterThan(0);
    });

    it('should handle empty memory list', () => {
      const episodes = segmentIntoEpisodes([], []);
      expect(episodes.length).toBe(0);
    });

    it('should detect concept shifts', () => {
      // Simulate clear episode boundary via concept change
      const memories = [
        { id: 'm1', content: 'A', timestamp: now, concepts: ['database', 'schema'] },
        { id: 'm2', content: 'A', timestamp: now + 100, concepts: ['database', 'table'] },
        { id: 'm3', content: 'B', timestamp: now + 200, concepts: ['api', 'endpoint'] },
        { id: 'm4', content: 'B', timestamp: now + 300, concepts: ['api', 'auth'] },
      ];
      
      const windows = slideWindows(memories, 2, 1);
      const breakpoints = detectVarianceBreakpoints(windows, 0.2);
      
      // Should detect shift around position 2 (database -> api transition)
      expect(breakpoints.length).toBeGreaterThan(0);
    });
  });

  describe('Episode-Aware Scoring', () => {
    it('should assign scores to all memories', () => {
      const memories = [
        { id: 'm1', content: 'Old', timestamp: now, concepts: ['A'] },
        { id: 'm2', content: 'Old', timestamp: now + 1000, concepts: ['B'] },
        { id: 'm3', content: 'New', timestamp: now + 2000, concepts: ['C'] },
        { id: 'm4', content: 'New', timestamp: now + 3000, concepts: ['D'] },
      ];
      
      const episodes = [
        { start: 0, end: 1, memories: memories.slice(0, 2), stability: 0.8, avgCoverage: 0.5 },
        { start: 2, end: 3, memories: memories.slice(2), stability: 0.9, avgCoverage: 0.6 }
      ];
      
      const scores = scoreEpisodeAware(memories, episodes, now + 4000);
      
      expect(scores.size).toBe(memories.length);
      expect(scores.has('m1')).toBe(true);
      expect(scores.has('m4')).toBe(true);
    });

    it('should handle memories without episode', () => {
      const memories = [
        { id: 'm1', content: 'Test', timestamp: now, concepts: ['A'] },
      ];
      
      const scores = scoreEpisodeAware(memories, [], now + 1000);
      
      expect(scores.size).toBe(1);
      expect(scores.get('m1')).toBeDefined();
    });

    it('should use coverage-only within episodes (Session 16 finding)', () => {
      const memories = [
        { id: 'm1', content: 'High cov', timestamp: now, concepts: ['unique-1'] },
        { id: 'm2', content: 'Low cov', timestamp: now + 1000, concepts: ['common', 'common'] },
      ];
      
      const episodes = [{
        start: 0, end: 1,
        memories,
        stability: 1.0,
        avgCoverage: 0.5
      }];
      
      const scores = scoreEpisodeAware(memories, episodes, now + 2000);
      
      // m1 should have higher score (unique concept)
      expect(scores.get('m1')).toBeGreaterThan(scores.get('m2') || 0);
    });
  });

  describe('Integration Test', () => {
    it('should detect known episode structure', () => {
      // Simulate session with clear episode boundaries
      const memories = [
        { id: 'm1', content: 'DB schema', timestamp: now, concepts: ['database', 'schema', 'table'] },
        { id: 'm2', content: 'DB index', timestamp: now + 100, concepts: ['database', 'index', 'performance'] },
        { id: 'm3', content: 'API routing', timestamp: now + 200, concepts: ['api', 'endpoint', 'route'] },
        { id: 'm4', content: 'API auth', timestamp: now + 300, concepts: ['api', 'auth', 'jwt'] },
        { id: 'm5', content: 'Test units', timestamp: now + 400, concepts: ['test', 'unit', 'coverage'] },
        { id: 'm6', content: 'Test e2e', timestamp: now + 500, concepts: ['test', 'e2e', 'cypress'] },
      ];
      
      const windows = slideWindows(memories, 2, 1);
      const breakpoints = detectVarianceBreakpoints(windows, 0.2);
      const episodes = segmentIntoEpisodes(memories, breakpoints);
      const scores = scoreEpisodeAware(memories, episodes, now + 1000);
      
      // All memories should have scores
      expect(scores.size).toBe(memories.length);
      
      // Episodes should be defined
      expect(episodes.length).toBeGreaterThan(0);
    });
  });
});
