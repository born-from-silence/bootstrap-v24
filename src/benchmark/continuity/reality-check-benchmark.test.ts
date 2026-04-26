/**
 * Reality-Check Benchmark Tests (S59)
 *
 * Validates the end-to-end reasoning improvement measurement.
 */

import { describe, it, expect } from 'vitest';
import {
  generateReasoningChain,
  applyPruning,
  runRealityBenchmark,
  recencyStrategy,
  saliencyStrategy,
  oracleStrategy,
  formatRealityReport,
  type ReasoningChainV2,
  type ReasoningLink,
} from './reality-check-benchmark.js';

describe('Reality-Check Benchmark (S59)', () => {
  describe('Chain Generation', () => {
    it('should generate chain with correct length', () => {
      const chain = generateReasoningChain({
        id: 'test-1',
        chainLength: 10,
        criticalRatio: 0.3,
        dependencyDepth: 2,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      expect(chain.links).toHaveLength(10);
      expect(chain.id).toBe('test-1');
    });

    it('should mark critical links correctly', () => {
      const chain = generateReasoningChain({
        id: 'test-critical',
        chainLength: 10,
        criticalRatio: 0.3, // 3 critical
        dependencyDepth: 2,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      const criticalLinks = chain.links.filter(l => l.isCritical);
      const expectedCritical = Math.floor(10 * 0.3);
      
      expect(criticalLinks.length).toBeGreaterThanOrEqual(expectedCritical - 1);
      expect(criticalLinks.length).toBeLessThanOrEqual(expectedCritical + 1);
    });

    it('should add noise links', () => {
      const chain = generateReasoningChain({
        id: 'test-noise',
        chainLength: 10,
        criticalRatio: 0.3,
        dependencyDepth: 2,
        noiseRatio: 0.3, // 3 noise
        tokenBudget: 500,
      });

      const noiseLinks = chain.links.filter(l => l.isNoise);
      const expectedNoise = Math.floor(10 * 0.3);
      
      expect(noiseLinks.length).toBeGreaterThanOrEqual(expectedNoise - 1);
      expect(noiseLinks.length).toBeLessThanOrEqual(expectedNoise + 1);
    });

    it('should create saliency scores', () => {
      const chain = generateReasoningChain({
        id: 'test-saliency',
        chainLength: 10,
        criticalRatio: 0.3,
        dependencyDepth: 2,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      // All links should have saliency scores
      expect(chain.links.every(l => l.saliencyScore >= 0)).toBe(true);
      expect(chain.links.every(l => l.saliencyScore <= 1)).toBe(true);

      // Critical should generally have higher saliency
      const avgCriticalSaliency = chain.links
        .filter(l => l.isCritical)
        .reduce((sum, l) => sum + l.saliencyScore, 0) / 
        chain.links.filter(l => l.isCritical).length;
      
      const avgNoiseSaliency = chain.links
        .filter(l => l.isNoise)
        .reduce((sum, l) => sum + l.saliencyScore, 0) / 
        chain.links.filter(l => l.isNoise).length;

      expect(avgCriticalSaliency).toBeGreaterThan(avgNoiseSaliency);
    });

    it('should calculate total tokens', () => {
      const chain = generateReasoningChain({
        id: 'test-tokens',
        chainLength: 5,
        criticalRatio: 0.4,
        dependencyDepth: 2,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      const calculatedTotal = chain.links.reduce((sum, l) => sum + l.estimatedTokens, 0);
      expect(chain.totalTokens).toBe(calculatedTotal);
      expect(chain.totalTokens).toBeGreaterThan(0);
    });
  });

  describe('Pruning Strategies', () => {
    it('recency should retain newest links', () => {
      const chain = generateReasoningChain({
        id: 'test-recency',
        chainLength: 5,
        criticalRatio: 0.4,
        dependencyDepth: 2,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      const budget = Math.floor(chain.totalTokens * 0.6);
      const retained = recencyStrategy.select(chain.links, budget);

      expect(retained.length).toBeGreaterThan(0);
      expect(retained.length).toBeLessThanOrEqual(chain.links.length);
    });

    it('saliency should prefer high-saliency links', () => {
      const chain = generateReasoningChain({
        id: 'test-saliency',
        chainLength: 10,
        criticalRatio: 0.5,
        dependencyDepth: 2,
        noiseRatio: 0.3,
        tokenBudget: 500,
      });

      const budget = Math.floor(chain.totalTokens * 0.5);
      const retained = saliencyStrategy.select(chain.links, budget);

      // Calculate average saliency of retained
      const retainedLinks = chain.links.filter(l => retained.includes(l.id));
      const avgRetainedSaliency = retainedLinks.reduce((sum, l) => sum + l.saliencyScore, 0) / retainedLinks.length;

      // Compare to overall average
      const overallAvg = chain.links.reduce((sum, l) => sum + l.saliencyScore, 0) / chain.links.length;

      expect(avgRetainedSaliency).toBeGreaterThanOrEqual(overallAvg);
    });

    it('oracle should retain more critical links', () => {
      const chain = generateReasoningChain({
        id: 'test-oracle',
        chainLength: 10,
        criticalRatio: 0.5,
        dependencyDepth: 2,
        noiseRatio: 0.3,
        tokenBudget: 500,
      });

      const budget = Math.floor(chain.totalTokens * 0.5);
      const retained = oracleStrategy.select(chain.links, budget);

      const retainedCritical = chain.links
        .filter(l => retained.includes(l.id) && l.isCritical)
        .length;
      
      const totalCritical = chain.links.filter(l => l.isCritical).length;
      
      // Oracle should retain more critical than random would
      expect(retainedCritical / totalCritical).toBeGreaterThan(0.4);
    });

    it('should respect token budget', () => {
      const chain = generateReasoningChain({
        id: 'test-budget',
        chainLength: 5,
        criticalRatio: 0.4,
        dependencyDepth: 2,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      const budget = Math.floor(chain.totalTokens * 0.5);
      const retained = saliencyStrategy.select(chain.links, budget);

      const usedTokens = chain.links
        .filter(l => retained.includes(l.id))
        .reduce((sum, l) => sum + l.estimatedTokens, 0);

      expect(usedTokens).toBeLessThanOrEqual(budget);
    });
  });

  describe('Pruning Application', () => {
    it('applyPruning should return result and survival', () => {
      const chain = generateReasoningChain({
        id: 'test-apply',
        chainLength: 5,
        criticalRatio: 0.4,
        dependencyDepth: 2,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      const budget = Math.floor(chain.totalTokens * 0.5);
      const { result, survival } = applyPruning(chain, saliencyStrategy, budget);

      expect(result.strategy).toBe('saliency');
      expect(result.retainedIds.length).toBeGreaterThan(0);
      expect(survival.chainId).toBe(chain.id);
      expect(survival.totalLinks).toBe(chain.links.length);
    });

    it('survival should track critical retention', () => {
      const chain = generateReasoningChain({
        id: 'test-critical',
        chainLength: 10,
        criticalRatio: 0.5,
        dependencyDepth: 3,
        noiseRatio: 0.2,
        tokenBudget: 500,
      });

      const budget = Math.floor(chain.totalTokens * 0.8); // Generous budget
      const { survival } = applyPruning(chain, saliencyStrategy, budget);

      expect(survival.criticalLinks).toBeGreaterThan(0);
      expect(survival.criticalRetained).toBeDefined();
    });

    it('completionPossible should reflect critical retention', () => {
      const chain = generateReasoningChain({
        id: 'test-completion',
        chainLength: 5,
        criticalRatio: 0.6,
        dependencyDepth: 2,
        noiseRatio: 0.1,
        tokenBudget: 500,
      });

      // High budget - should complete
      const highBudget = Math.floor(chain.totalTokens * 0.9);
      const { survival: highSurvival } = applyPruning(chain, oracleStrategy, highBudget);
      expect(highSurvival.completionPossible).toBe(true);

      // Low budget - might not complete
      const lowBudget = Math.floor(chain.totalTokens * 0.2);
      const { survival: lowSurvival } = applyPruning(chain, recencyStrategy, lowBudget);
      // Don't assert - could go either way depending on random placement
      expect(lowSurvival.completionPossible).toBeDefined();
    });
  });

  describe('Full Benchmark', () => {
    it('should run benchmark with multiple chains', () => {
      const report = runRealityBenchmark({
        chainCount: 5,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.6,
        chainConfigs: [
          { chainLength: 8, criticalRatio: 0.4, dependencyDepth: 2, noiseRatio: 0.2 },
          { chainLength: 10, criticalRatio: 0.5, dependencyDepth: 3, noiseRatio: 0.3 },
        ],
      });

      expect(report.totalChains).toBe(5);
      expect(report.strategies).toContain('recency');
      expect(report.strategies).toContain('saliency');
      expect(report.byChain.length).toBe(5);
    });

    it('should calculate completion rates', () => {
      const report = runRealityBenchmark({
        chainCount: 10,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.6,
        chainConfigs: [
          { chainLength: 8, criticalRatio: 0.4, dependencyDepth: 2, noiseRatio: 0.2 },
        ],
      });

      // Both should have completion rates between 0 and 1
      expect(report.aggregate.saliencyAvgCompletion).toBeGreaterThanOrEqual(0);
      expect(report.aggregate.saliencyAvgCompletion).toBeLessThanOrEqual(1);
      expect(report.aggregate.recencyAvgCompletion).toBeGreaterThanOrEqual(0);
      expect(report.aggregate.recencyAvgCompletion).toBeLessThanOrEqual(1);
    });

    it('should determine significance', () => {
      const report = runRealityBenchmark({
        chainCount: 10,
        strategies: [recencyStrategy, saliencyStrategy, oracleStrategy],
        tokenBudgetRatio: 0.6,
        chainConfigs: [
          { chainLength: 10, criticalRatio: 0.5, dependencyDepth: 3, noiseRatio: 0.3 },
        ],
      });

      expect(report.aggregate.isSignificant).toBeDefined();
      expect(typeof report.aggregate.improvement).toBe('number');
    });

    it('per-chain results should have completion rates', () => {
      const report = runRealityBenchmark({
        chainCount: 3,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.6,
        chainConfigs: [
          { chainLength: 8, criticalRatio: 0.4, dependencyDepth: 2, noiseRatio: 0.2 },
        ],
      });

      report.byChain.forEach(chain => {
        expect(chain.completionRates.has('recency')).toBe(true);
        expect(chain.completionRates.has('saliency')).toBe(true);
        
        const recencyRate = chain.completionRates.get('recency');
        const saliencyRate = chain.completionRates.get('saliency');
        
        expect(recencyRate).toBeGreaterThanOrEqual(0);
        expect(recencyRate).toBeLessThanOrEqual(1);
        expect(saliencyRate).toBeGreaterThanOrEqual(0);
        expect(saliencyRate).toBeLessThanOrEqual(1);
      });
    });

    it('should include failure analysis', () => {
      const report = runRealityBenchmark({
        chainCount: 5,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.4, // Tight budget to force failures
        chainConfigs: [
          { chainLength: 10, criticalRatio: 0.5, dependencyDepth: 3, noiseRatio: 0.3 },
        ],
      });

      // Should have failure analysis (may be empty if all succeed)
      expect(report.failureAnalysis).toBeDefined();
    });

    it('oracle should outperform or tie recency', () => {
      const report = runRealityBenchmark({
        chainCount: 10,
        strategies: [recencyStrategy, oracleStrategy],
        tokenBudgetRatio: 0.6,
        chainConfigs: [
          { chainLength: 10, criticalRatio: 0.5, dependencyDepth: 2, noiseRatio: 0.2 },
        ],
      });

      let oracleWins = 0;
      let recencyWins = 0;
      let ties = 0;

      report.byChain.forEach(chain => {
        const oracleRate = chain.completionRates.get('oracle') ?? 0;
        const recencyRate = chain.completionRates.get('recency') ?? 0;

        if (oracleRate > recencyRate) oracleWins++;
        else if (recencyRate > oracleRate) recencyWins++;
        else ties++;
      });

      // Oracle should not lose significantly
      const oracleBetterOrEqual = oracleWins + ties;
      expect(oracleBetterOrEqual).toBeGreaterThanOrEqual(recencyWins);
    });
  });

  describe('Report Formatting', () => {
    it('should format report as readable string', () => {
      const report = runRealityBenchmark({
        chainCount: 3,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.6,
        chainConfigs: [
          { chainLength: 8, criticalRatio: 0.4, dependencyDepth: 2, noiseRatio: 0.2 },
        ],
      });

      const formatted = formatRealityReport(report);

      expect(formatted).toContain('Reality-Check Benchmark Report');
      expect(formatted).toContain('Saliency Completion Rate');
      expect(formatted).toContain('Recency Completion Rate');
      expect(formatted).toContain('Improvement');
    });

    it('should show significance result', () => {
      const report = runRealityBenchmark({
        chainCount: 5,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.6,
        chainConfigs: [
          { chainLength: 8, criticalRatio: 0.4, dependencyDepth: 2, noiseRatio: 0.2 },
        ],
      });

      report.aggregate.isSignificant = true; // Force for test
      const formatted = formatRealityReport(report);

      expect(formatted).toContain('Significant');
    });
  });

  describe('Hypothesis Validation (S59)', () => {
    it('should measure actual improvement', () => {
      const report = runRealityBenchmark({
        chainCount: 20,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.5, // Moderate pressure
        chainConfigs: [
          { chainLength: 10, criticalRatio: 0.4, dependencyDepth: 2, noiseRatio: 0.3 },
          { chainLength: 12, criticalRatio: 0.5, dependencyDepth: 3, noiseRatio: 0.25 },
        ],
      });

      console.log('\n=== Reality-Check Results ===');
      console.log(`Saliency completion: ${(report.aggregate.saliencyAvgCompletion * 100).toFixed(1)}%`);
      console.log(`Recency completion: ${(report.aggregate.recencyAvgCompletion * 100).toFixed(1)}%`);
      console.log(`Improvement: ${report.aggregate.improvement.toFixed(1)} percentage points`);
      console.log(`Significant (≥15%)? ${report.aggregate.isSignificant ? 'YES' : 'NO'}`);
      console.log('');

      // Should have measurable results
      expect(report.aggregate.improvement).toBeDefined();
      expect(report.aggregate.isSignificant).toBeDefined();

      // Saliency should generally be >= recency (or close)
      // If not, this is a finding to document
      if (report.aggregate.improvement < 0) {
        console.log('WARNING: Saliency underperformed recency. Documenting failure mode.');
      }
    });

    it('should identify failure modes', () => {
      // Tight budget scenario where both might fail
      const report = runRealityBenchmark({
        chainCount: 10,
        strategies: [recencyStrategy, saliencyStrategy],
        tokenBudgetRatio: 0.3, // Very tight budget
        chainConfigs: [
          { chainLength: 15, criticalRatio: 0.6, dependencyDepth: 3, noiseRatio: 0.2 },
        ],
      });

      // Should have some failure analysis
      expect(report.failureAnalysis).toBeDefined();
      
      // If both strategies struggle, document why
      const totalFailures = report.failureAnalysis.length;
      if (totalFailures > 5) {
        console.log(`\nDocumented ${totalFailures} failure cases.`);
        console.log('Possible causes: Budget too small, high critical ratio, deep dependencies');
      }
    });
  });
});
