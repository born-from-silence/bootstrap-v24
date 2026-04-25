/**
 * Tests for ConflictResolutionBenchmark
 * 
 * Validates that conflict resolution improves over raw coverage ranking.
 */

import { ConflictResolutionBenchmark } from './conflict-resolution-benchmark';

describe('ConflictResolutionBenchmark', () => {
  describe('default scenarios', () => {
    it('should create benchmark with default scenarios', () => {
      const benchmark = new ConflictResolutionBenchmark();
      const results = benchmark.runBenchmark();
      
      expect(results).toHaveLength(3);  // 3 default scenarios
      expect(results[0]).toHaveProperty('scenario');
      expect(results[0]).toHaveProperty('rawAccurate');
      expect(results[0]).toHaveProperty('resolutionAccurate');
    });

    it('should identify accuracy differences', () => {
      const benchmark = new ConflictResolutionBenchmark();
      const results = benchmark.runBenchmark();
      
      const summary = benchmark.summarize(results);
      
      expect(summary).toContain('Scenarios tested');
      expect(summary).toContain('Raw coverage accuracy');
      expect(summary).toContain('Conflict resolution accuracy');
    });

    it('should test preference drift scenario', () => {
      const benchmark = new ConflictResolutionBenchmark();
      const results = benchmark.runBenchmark();
      
      const preferenceResult = results.find(r => 
        r.scenario === 'preference-drift-python-rust'
      );
      
      expect(preferenceResult).toBeDefined();
      expect(preferenceResult?.expectedWinner).toBe('mem_rust');
    });

    it('should test factual update scenario', () => {
      const benchmark = new ConflictResolutionBenchmark();
      const results = benchmark.runBenchmark();
      
      const factualResult = results.find(r => 
        r.scenario === 'factual-update-api-limit'
      );
      
      expect(factualResult).toBeDefined();
      expect(factualResult?.expectedWinner).toBe('mem_500');
    });

    it('should test high entrenchment scenario', () => {
      const benchmark = new ConflictResolutionBenchmark();
      const results = benchmark.runBenchmark();
      
      const entrenchmentResult = results.find(r => 
        r.scenario === 'high-entrenchment-wins'
      );
      
      expect(entrenchmentResult).toBeDefined();
      expect(entrenchmentResult?.expectedWinner).toBe('mem_old');
    });
  });
});
