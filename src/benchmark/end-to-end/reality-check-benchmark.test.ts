/**
 * Tests for Reality Check Benchmark
 *
 * Validates the end-to-end memory system measurement.
 */
import { describe, it, expect } from 'vitest';
import { RealityCheckBenchmark, DEBUGGING_SCENARIO, DESIGN_SCENARIO } from './reality-check-benchmark';

describe('Reality Check Benchmark', () => {
  describe('Test Scenarios', () => {
    it('should have valid debugging scenario', () => {
      expect(DEBUGGING_SCENARIO.id).toBe('debugging-1');
      expect(DEBUGGING_SCENARIO.sessions.length).toBeGreaterThan(0);
      const totalClues = DEBUGGING_SCENARIO.sessions.reduce(
        (sum, s) => sum + s.criticalClues.length, 0
      );
      expect(totalClues).toBeGreaterThan(0);
    });

    it('should have valid design scenario', () => {
      expect(DESIGN_SCENARIO.id).toBe('design-1');
      expect(DESIGN_SCENARIO.sessions.length).toBeGreaterThan(0);
      const totalClues = DESIGN_SCENARIO.sessions.reduce(
        (sum, s) => sum + s.criticalClues.length, 0
      );
      expect(totalClues).toBeGreaterThan(0);
    });
  });

  describe('Benchmark Execution', () => {
    it('should run full benchmark within timeout', async () => {
      const benchmark = new RealityCheckBenchmark();
      const report = await benchmark.runAll(50000);

      expect(report).toBeDefined();
      expect(report.timestamp).toBeGreaterThan(0);
      expect(report.overall).toBeDefined();
      expect(report.results).toBeDefined();

      // All three strategies should have results
      expect(report.results.recency.length).toBeGreaterThan(0);
      expect(report.results.saliency.length).toBeGreaterThan(0);
      expect(report.results.unified.length).toBeGreaterThan(0);

      // Overall winner should be determined
      expect(['recency', 'saliency', 'unified']).toContain(report.overall.winner);

      // Summary should exist
      expect(report.summary).toBeTruthy();
      expect(report.summary.length).toBeGreaterThan(0);
    }, 60000);

    it('should calculate clue recall metrics', async () => {
      const benchmark = new RealityCheckBenchmark();
      const report = await benchmark.runAll(50000);

      // All results should have clue recall between 0 and 1
      const allResults = [
        ...report.results.recency,
        ...report.results.saliency,
        ...report.results.unified,
      ];

      for (const result of allResults) {
        expect(result.metrics.clueRecall).toBeGreaterThanOrEqual(0);
        expect(result.metrics.clueRecall).toBeLessThanOrEqual(1);
        expect(result.details.clueSurvival.length).toBeGreaterThan(0);
      }
    }, 60000);
  });

  describe('Comparison Logic', () => {
    it('should identify winner based on task completion', async () => {
      const benchmark = new RealityCheckBenchmark();
      const report = await benchmark.runAll(50000);

      // Winner should have highest win rate
      const winRates = {
        recency: report.overall.recencyWinRate,
        saliency: report.overall.saliencyWinRate,
        unified: report.overall.unifiedWinRate,
      };

      const highest = Math.max(...Object.values(winRates));
      const winnerRate = winRates[report.overall.winner as keyof typeof winRates];
      expect(winnerRate).toBe(highest);
    }, 60000);
  });
});
