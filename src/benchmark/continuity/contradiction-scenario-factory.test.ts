/**
 * Contradiction Scenario Factory Tests (S61)
 * 
 * Tests for three contradiction scenario types:
 * 1. revise (MySQL → PostgreSQL)
 * 2. invalidate (optimal → fails)
 * 3. supersede (old config → new config)
 */

import { describe, it, expect } from 'vitest';
import type { ContradictionSignal } from './trade-off-benchmark.js';
import {
  createDBMigrationScenario,
  createAPIMythScenario,
  createConfigSupersededScenario,
  generateAllContradictionScenarios,
  toBaselineScenario,
  toRealityCheckFormat,
  type ContradictionScenario,
} from './contradiction-scenario-factory.js';

describe('Contradiction Scenario Factory (S61)', () => {
  
  describe('Scenario 1: Database Migration (revise)', () => {
    const scenario = createDBMigrationScenario();
    
    it('should create valid contradiction scenario', () => {
      expect(scenario).toBeDefined();
      expect(scenario.contradictionType).toBe('revise');
      expect(scenario.oldMessageId).toBe('use-mysql');
      expect(scenario.newMessageId).toBe('mysql-insufficient');
    });
    
    it('should have explicit contradiction signal', () => {
      const newMessage = scenario.scenario.candidates.find(
        c => c.id === scenario.newMessageId
      );
      expect(newMessage).toBeDefined();
      expect(newMessage!.signals.length).toBeGreaterThan(0);
      
      const contradiction = newMessage!.signals[0];
      expect(contradiction.signalType).toBe('contradiction');
      expect(contradiction.signalType).toBe('contradiction');
      expect((contradiction as ContradictionSignal).contradictionScore).toBeGreaterThan(0.5);
    });
    
    it('should deprecate old message in contradiction signal', () => {
      const newMessage = scenario.scenario.candidates.find(
        c => c.id === scenario.newMessageId
      );
      const contraSignal = newMessage!.signals[0];
      expect((contraSignal as ContradictionSignal).deprecates).toContain(scenario.oldMessageId);
    });
    
    it('should have expected behavior with detection', () => {
      expect(scenario.expectedWithDetection.keptIds).toContain(
        scenario.newMessageId
      );
      expect(scenario.expectedWithDetection.deprecatedIds).toContain(
        scenario.oldMessageId
      );
    });
    
    it('should have oracle data for validation', () => {
      expect(scenario.scenario.oracleAccess[scenario.oldMessageId]).toBe(0.1);
      expect(scenario.scenario.oracleAccess[scenario.newMessageId]).toBe(0.95);
    });
    
    it('should identify technology flip in content', () => {
      const newMessage = scenario.scenario.candidates.find(
        c => c.id === scenario.newMessageId
      );
      const content = newMessage!.content.toLowerCase();
      expect(content).toContain('mysql');
      expect(content).toContain('postgresql');
      expect(content).toContain('insufficient');
    });
  });
  
  describe('Scenario 2: API Myth (invalidate)', () => {
    const scenario = createAPIMythScenario();
    
    it('should create invalidation scenario', () => {
      expect(scenario.contradictionType).toBe('invalidate');
      expect(scenario.oldMessageId).toBe('approach-optimal');
      expect(scenario.newMessageId).toBe('approach-fails');
    });
    
    it('should have temporal precedence newer', () => {
      const newMessage = scenario.scenario.candidates.find(
        c => c.id === scenario.newMessageId
      );
      const contraSignal = newMessage!.signals[0];
      expect((contraSignal as ContradictionSignal).temporalPrecedence).toBe('newer');
    });
    
    it('should show risk without detection', () => {
      // Key finding: without detection, completion "possible" but from wrong premise
      expect(scenario.expectedWithoutDetection.completionPossible).toBe(true);
    });
    
    it('should have high oracle value for contradicting message', () => {
      expect(scenario.scenario.oracleAccess[scenario.newMessageId]).toBe(0.95);
    });
  });
  
  describe('Scenario 3: Config Supersede (supersede)', () => {
    const scenario = createConfigSupersededScenario();
    
    it('should create supersede scenario', () => {
      expect(scenario.contradictionType).toBe('supersede');
      expect(scenario.oldMessageId).toBe('feature-x-enabled');
      expect(scenario.newMessageId).toBe('feature-x-disabled');
    });
    
    it('should have very low oracle value for old config', () => {
      expect(scenario.scenario.oracleAccess[scenario.oldMessageId]).toBe(0.05);
    });
    
    it('should show explicit deprecation in new message', () => {
      const newMessage = scenario.scenario.candidates.find(
        c => c.id === scenario.newMessageId
      );
      const content = newMessage!.content.toLowerCase();
      expect(content).toContain('disabled');
    });
  });
  
  describe('Scenario Collection', () => {
    it('should generate all three scenarios', () => {
      const scenarios = generateAllContradictionScenarios();
      expect(scenarios).toHaveLength(3);
      
      const types = scenarios.map(s => s.contradictionType);
      expect(types).toContain('revise');
      expect(types).toContain('invalidate');
      expect(types).toContain('supersede');
    });
    
    it('should have unique IDs per scenario', () => {
      const scenarios = generateAllContradictionScenarios();
      const ids = scenarios.map(s => s.scenario.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(scenarios.length);
    });
    
    it('should have valid token budgets', () => {
      const scenarios = generateAllContradictionScenarios();
      for (const s of scenarios) {
        expect(s.scenario.tokenBudget).toBeGreaterThan(0);
        const totalTokens = s.scenario.candidates.reduce(
          (sum, c) => sum + c.estimatedTokens, 0
        );
        // Budget typically less than total to force decision
        expect(s.scenario.tokenBudget).toBeLessThanOrEqual(totalTokens);
      }
    });
  });
  
  describe('Baseline Conversion', () => {
    it('should strip contradiction signals for baseline', () => {
      const scenario = createDBMigrationScenario();
      const baseline = toBaselineScenario(scenario);
      
      // Check that contradiction signals are removed
      for (const candidate of baseline.candidates) {
        const hasContradiction = candidate.signals.some(
          s => s.signalType === 'contradiction'
        );
        expect(hasContradiction).toBe(false);
      }
    });
    
    it('should preserve other signal types in baseline', () => {
      // If other signals added later, they should stay
      const scenario = createAPIMythScenario();
      // Currently no other signals, but test structure ready
      const baseline = toBaselineScenario(scenario);
      expect(baseline.candidates.length).toBe(scenario.scenario.candidates.length);
    });
  });
  
  describe('Reality-Check Format', () => {
    it('should export to reality check format', () => {
      const scenario = createDBMigrationScenario();
      const format = toRealityCheckFormat(scenario);
      
      expect(format.chainId).toBe(scenario.scenario.id);
      expect(format.contradictionType).toBe(scenario.contradictionType);
      expect(format.expectedBehavior.withDetection).toBeDefined();
      expect(format.expectedBehavior.withoutDetection).toBeDefined();
    });
    
    it('should include both oracle conditions in export', () => {
      const scenarios = generateAllContradictionScenarios();
      for (const s of scenarios) {
        const format = toRealityCheckFormat(s);
        expect(format.expectedBehavior.withDetection.keptIds.length).toBeGreaterThan(0);
        expect(typeof format.expectedBehavior.withoutDetection.completionPossible).toBe('boolean');
      }
    });
  });
  
  describe('S61 Documentation', () => {
    it('documents revision scenario example', () => {
      const scenario = createDBMigrationScenario();
      const old = scenario.scenario.candidates.find(c => c.id === scenario.oldMessageId);
      const newMsg = scenario.scenario.candidates.find(c => c.id === scenario.newMessageId);
      
      // Old: "Use MySQL"
      // New: "MySQL insufficient - use PostgreSQL"
      expect(old!.content).toContain('MySQL');
      expect(newMsg!.content).toMatch(/mysql|postgresql/i);
    });
    
    it('documents invalidation scenario example', () => {
      const scenario = createAPIMythScenario();
      const old = scenario.scenario.candidates.find(c => c.id === scenario.oldMessageId);
      const newMsg = scenario.scenario.candidates.find(c => c.id === scenario.newMessageId);
      
      // Old: "optimal"
      // New: "fails"
      expect(old!.content).toMatch(/optimal|decision/i);
      expect(newMsg!.content).toMatch(/fails|test/i);
    });
    
    it('documents supersede scenario example', () => {
      const scenario = createConfigSupersededScenario();
      const old = scenario.scenario.candidates.find(c => c.id === scenario.oldMessageId);
      const newMsg = scenario.scenario.candidates.find(c => c.id === scenario.newMessageId);
      
      // Old: "enabled"
      // New: "disabled"
      expect(old!.content).toContain('enabled');
      expect(newMsg!.content).toContain('disabled');
      expect(newMsg!.content).toContain('disabled');
    });
  });
  
  describe('Integration with TradeOffBenchmark', () => {
    it('should be usable in TradeOffBenchmark format', () => {
      const scenario = createDBMigrationScenario();
      // TradeOffBenchmark expects: TradeOffScenario
      expect(scenario.scenario.candidates).toBeDefined();
      expect(scenario.scenario.tokenBudget).toBeDefined();
      expect(scenario.scenario.oracleAccess).toBeDefined();
      expect(scenario.scenario.expectedOutcome).toBeDefined();
    });
    
    it('should distinguish critical trade-offs', () => {
      const scenarios = generateAllContradictionScenarios();
      for (const s of scenarios) {
        expect(s.scenario.expectedOutcome.criticalTradeOffs.length).toBeGreaterThan(0);
      }
    });
  });
});
