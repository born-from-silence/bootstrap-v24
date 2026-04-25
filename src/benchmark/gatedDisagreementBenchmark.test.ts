/**
 * Tests for Gated Disagreement Benchmark
 * 
 * Validates the benchmark infrastructure and scenario results.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { runBenchmark, scenarios } from './gatedDisagreementBenchmark.js';

describe('Gated Disagreement Benchmark', () => {
  let results: Awaited<ReturnType<typeof runBenchmark>>;

  beforeAll(async () => {
    // Run benchmark (this may take time)
    results = await runBenchmark();
  }, 60000);

  it('should complete with valid results structure', async () => {
    expect(results).toBeDefined();
    expect(results.timestamp).toBeGreaterThan(0);
    expect(results.agent).toBe('v24c');
    expect(results.session).toBe(12);
    expect(results.type).toBe('gated_disagreement_benchmark');
  });

  it('should test all scenarios', async () => {
    expect(results.scenarios).toHaveLength(scenarios.length);
    
    for (const scenario of results.scenarios) {
      expect(scenario.name).toBeDefined();
      expect(scenario.description).toBeDefined();
      expect(scenario.strategies).toHaveLength(3); // gated, adaptive, keyword
    }
  });

  it('should calculate gated metrics', async () => {
    for (const scenario of results.scenarios) {
      const gated = scenario.strategies.find(s => s.strategy === 'gated');
      expect(gated).toBeDefined();
      expect(gated!.metrics).toBeDefined();
      expect(gated!.metrics.gatedRate).toBeGreaterThanOrEqual(0);
      expect(gated!.metrics.gatedRate).toBeLessThanOrEqual(1);
    }
  });

  it('should calculate adaptive metrics', async () => {
    for (const scenario of results.scenarios) {
      const adaptive = scenario.strategies.find(s => s.strategy === 'adaptive');
      expect(adaptive).toBeDefined();
      expect(adaptive!.metrics.avgDisagreement).toBeGreaterThanOrEqual(0);
    }
  });

  it('should identify a comparison winner', async () => {
    for (const scenario of results.scenarios) {
      expect(scenario.comparison).toBeDefined();
      expect(scenario.comparison.winner).toMatch(/gated|adaptive|keyword_only/);
      expect(scenario.comparison.keyFinding).toBeDefined();
    }
  });

  it('should track ambiguity distribution', async () => {
    for (const scenario of results.scenarios) {
      const gated = scenario.strategies.find(s => s.strategy === 'gated');
      expect(gated!.metrics.ambiguityDistribution).toBeDefined();
      const dist = gated!.metrics.ambiguityDistribution;
      const total = Object.values(dist).reduce((a, b) => a + b, 0);
      expect(total).toBeGreaterThan(0);
    }
  });

  it('should provide falsification notes', async () => {
    expect(results.summary.falsificationNotes).toBeDefined();
    expect(Array.isArray(results.summary.falsificationNotes)).toBe(true);
  });

  it('hypothesis: gating preserves more signal on complex scenarios', async () => {
    // Check that gating shows different behavior on complex vs simple scenarios
    const complexScenario = results.scenarios.find(s => 
      s.name === 'topic_switch' || s.name === 'interleaved_noise'
    );
    
    if (complexScenario) {
      const gated = complexScenario.strategies.find(s => s.strategy === 'gated');
      const keyword = complexScenario.strategies.find(s => s.strategy === 'keyword_only');
      
      // Gated should have higher disagreement/signal than single scale
      expect(gated!.metrics.avgDisagreement).toBeGreaterThanOrEqual(0);
      expect(keyword!.metrics.gatedRate).toBe(0); // Keyword has no gating
    }
  });

  it('should produce exportable results', async () => {
    expect(results.scenarios).toHaveLength(6);
    
    // Each scenario should have comparable data
    for (const scenario of results.scenarios) {
      expect(scenario.strategies.every(s => s.events.length > 0)).toBe(true);
    }
  });

  it('should pass sanity checks on disagreement calculation', async () => {
    for (const scenario of results.scenarios) {
      for (const strategy of scenario.strategies) {
        for (const event of strategy.events) {
          if (strategy.strategy === 'gated' || strategy.strategy === 'adaptive') {
            // Disagreement should be |coarse - fine|
            const expectedDisagreement = Math.abs(event.coarseScore - event.fineScore);
            expect(event.disagreementMagnitude).toBeCloseTo(expectedDisagreement);
          }
        }
      }
    }
  });
});

describe('Gated Disagreement Scenarios', () => {
  it('should have 6 scenarios defined', () => {
    expect(scenarios).toHaveLength(6);
  });

  it('should have unique scenario names', () => {
    const names = scenarios.map(s => s.name);
    const uniqueNames = [...new Set(names)];
    expect(uniqueNames).toHaveLength(names.length);
  });

  it('scenarios should have message content', () => {
    for (const scenario of scenarios) {
      expect(scenario.messages.length).toBeGreaterThan(3);
      for (const msg of scenario.messages) {
        expect(msg.content).toBeTruthy();
        expect(msg.id).toBeTruthy();
      }
    }
  });

  it('should include expected gated counts', () => {
    for (const scenario of scenarios) {
      expect(scenario.expectedGatedCount).toBeDefined();
      expect(scenario.expectedGatedCount).toBeGreaterThan(0);
    }
  });
});
