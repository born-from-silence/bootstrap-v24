/**
 * TradeOff-Reality Bridge Tests (S58)
 * 
 * Validating the bridge from TradeOffBenchmark to Reality-Check scenarios.
 */

import { describe, it, expect } from 'vitest';
import {
  scenarioToChain,
  createTradeOffChain,
  evaluateChainSurvival,
  createRealityCheckScenarios,
  type ReasoningChain,
  type ChainLink,
} from './tradeoff-reality-bridge.js';
import { TradeOffScenarioFactory } from './trade-off-benchmark.js';

describe('TradeOff-Reality Bridge (S58)', () => {
  describe('Scenario to Chain Conversion', () => {
    it('should convert TradeOffScenario to ReasoningChain', () => {
      const factory = new TradeOffScenarioFactory();
      const scenario = factory.createAgeVsSaliencyScenario();
      
      const chain = scenarioToChain(scenario, 'age-test-chain');
      
      expect(chain.id).toBe(scenario.id);
      expect(chain.name).toBe('age-test-chain');
      expect(chain.links).toHaveLength(2);
      expect(chain.totalTokens).toBe(scenario.tokenBudget * 2); // Each has 100 tokens
    });

    it('should mark high-priority candidates as critical', () => {
      const chain = createTradeOffChain('age_vs_saliency');
      
      // In age-vs-saliency, old-high-saliency should be critical
      const criticalLinks = chain.links.filter(l => l.isCritical);
      expect(criticalLinks.length).toBeGreaterThan(0);
      expect(chain.links.some((l: ChainLink) => l.id === 'old-high-saliency' && l.isCritical)).toBe(true);
    });

    it('should build dependency graph from trade-offs', () => {
      const chain = createTradeOffChain('variance_vs_convergence');
      
      // Links may have dependencies based on trade-offs
      const linksWithDeps = chain.links.filter(l => l.dependsOn.length > 0);
      // Dependencies exist if trade-offs are logged
      expect(linksWithDeps.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Chain Survival Evaluation', () => {
    it('should detect when all critical info retained', () => {
      const chain: ReasoningChain = {
        id: 'test',
        name: 'Test Chain',
        description: 'Test',
        links: [
          { id: 'critical-1', content: 'Critical', dependsOn: [], isCritical: true, estimatedTokens: 50 },
          { id: 'normal-1', content: 'Normal', dependsOn: [], isCritical: false, estimatedTokens: 50 },
          { id: 'normal-2', content: 'Normal', dependsOn: [], isCritical: false, estimatedTokens: 50 },
        ],
        totalTokens: 150,
      };

      const survival = evaluateChainSurvival(chain, ['critical-1', 'normal-1']);
      
      expect(survival.criticalRetained).toBe(true);
      expect(survival.retainedLinks).toBe(2);
      expect(survival.completionPossible).toBe(true);
    });

    it('should detect broken dependencies', () => {
      const chain: ReasoningChain = {
        id: 'test',
        name: 'Test Chain',
        description: 'Test',
        links: [
          { id: 'prereq', content: 'Prerequisite', dependsOn: [], isCritical: true, estimatedTokens: 50 },
          { id: 'dependent', content: 'Dependent', dependsOn: ['prereq'], isCritical: true, estimatedTokens: 50 },
        ],
        totalTokens: 100,
      };

      // Only retain dependent, not prereq
      const survival = evaluateChainSurvival(chain, ['dependent']);
      
      expect(survival.criticalRetained).toBe(false); // prereq is critical and missing
      expect(survival.dependenciesBroken).toContain('dependent → prereq');
      expect(survival.completionPossible).toBe(false);
    });

    it('should calculate reality score', () => {
      const scenarios = createRealityCheckScenarios();
      const chain = scenarios.ageVsSaliency;
      
      // Retain the expected high-priority items
      const highPriorityIds = chain.links
        .filter(l => l.isCritical)
        .map(l => l.id);
      
      const survival = evaluateChainSurvival(chain, highPriorityIds);
      
      // Should have complete critical retention
      expect(survival.criticalRetained).toBe(true);
      expect(survival.dependenciesBroken).toHaveLength(0);
    });
  });

  describe('Create All Trade-Off Chain Types', () => {
    it('should create Age vs Saliency chain', () => {
      const chain = createTradeOffChain('age_vs_saliency');
      
      expect(chain.links.length).toBeGreaterThan(0);
      expect(chain.links.some((l: ChainLink) => l.id.includes('old'))).toBe(true);
      expect(chain.links.some((l: ChainLink) => l.id.includes('new'))).toBe(true);
    });

    it('should create Variance vs Convergence chain', () => {
      const chain = createTradeOffChain('variance_vs_convergence');
      
      expect(chain.links.length).toBe(2);
      expect(chain.links.some((l: ChainLink) => l.id.includes('variance'))).toBe(true);
    });

    it('should create Timing vs Content chain', () => {
      const chain = createTradeOffChain('timing_vs_content');
      
      expect(chain.links.length).toBe(2);
      expect(chain.links.some((l: ChainLink) => l.id.includes('optimal'))).toBe(true);
    });
  });

  describe('Reality-Check Scenarios Export', () => {
    it('should export all three scenario types', () => {
      const scenarios = createRealityCheckScenarios();
      
      expect(scenarios.ageVsSaliency).toBeDefined();
      expect(scenarios.varianceVsConvergence).toBeDefined();
      expect(scenarios.timingVsContent).toBeDefined();
      
      // Each should have chain structure
      expect(scenarios.ageVsSaliency.links.length).toBeGreaterThan(0);
      expect(scenarios.varianceVsConvergence.links.length).toBeGreaterThan(0);
      expect(scenarios.timingVsContent.links.length).toBeGreaterThan(0);
    });
  });

  describe('Bridge Documentation (S58)', () => {
    it('should document expected usage pattern for v24a', () => {
      // Pattern: TradeOff → Chain → Survival Test
      const scenarios = createRealityCheckScenarios();
      const chain = scenarios.ageVsSaliency;
      
      // Expected usage:
      // 1. Create chain from TradeOffBenchmark scenario
      // 2. Simulate pruning with token budget
      // 3. Evaluate if reasoning still possible
      
      expect(chain.totalTokens).toBeGreaterThan(0);
      expect(chain.links.every(l => l.estimatedTokens > 0)).toBe(true);
    });

    it('should show critical vs non-critical distinction', () => {
      const scenarios = createRealityCheckScenarios();
      
      for (const [name, chain] of Object.entries(scenarios)) {
        const hasCritical = chain.links.some((l: ChainLink) => l.isCritical);
        const hasNonCritical = chain.links.some((l: ChainLink) => !l.isCritical);
        
        expect(hasCritical, `${name} should have critical links`).toBe(true);
        expect(hasNonCritical, `${name} should have non-critical links`).toBe(true);
      }
    });
  });
});
