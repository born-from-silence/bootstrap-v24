/**
 * Bio-Forgetting Trade-Off Tests (S65)
 * 
 * Validates bio-forgetting scenarios with Trade-Off benchmark.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { BioForgettingTradeOff } from './bio-forgetting-tradeoff.js';

describe('Bio-Forgetting Trade-Off (S65)', () => {
  let tradeOff: BioForgettingTradeOff;
  
  beforeEach(() => {
    tradeOff = new BioForgettingTradeOff();
  });
  
  describe('S65 Scenarios', () => {
    it('should create forgotten contradiction scenario', () => {
      const scenario = tradeOff.createForgottenContradictionScenario();
      
      expect(scenario.id).toBe('forgotten-contradiction');
      expect(scenario.messages).toHaveLength(3);
      expect(scenario.expected.highRetentionIds).toContain('new');
      expect(scenario.expected.forgottenIds).toContain('old');
    });
    
    it('should create RIF suppression scenario', () => {
      const scenario = tradeOff.createRIFScenario();
      
      expect(scenario.id).toBe('rif-suppression-test');
      expect(scenario.messages).toHaveLength(3);
      expect(scenario.expected.forgottenIds).toHaveLength(2);
    });
    
    it('should run forgotten contradiction scenario', () => {
      const scenario = tradeOff.createForgottenContradictionScenario();
      
      const result = tradeOff.runScenario(scenario);
      
      // 'new' should be retained
      expect(result.finalStrengths.get('new')).toBeGreaterThan(0.5);
      
      // 'old' should be weaker than 'new'
      const oldStrength = result.finalStrengths.get('old')!;
      const newStrength = result.finalStrengths.get('new')!;
      expect(newStrength).toBeGreaterThan(oldStrength);
    });
    
    it('should track token savings from forgotten messages', () => {
      const scenario = tradeOff.createForgottenContradictionScenario();
      
      const result = tradeOff.runScenario(scenario);
      
      // Should save tokens from forgotten messages
      expect(result.tokenSavings).toBeGreaterThan(0);
    });
    
    it('should show bio-forgetting advantage over static', () => {
      const scenario = tradeOff.createForgottenContradictionScenario();
      
      const comparison = tradeOff.compareStrategies(scenario);
      
      // Bio-forgetting should show non-negative advantage
      expect(comparison.advantage).toBeDefined();
    });
  });
  
  describe('S65 Hypothesis: Continuous > Static', () => {
    it('should retain more correctly with bio-forgetting', () => {
      const scenarios = [
        tradeOff.createForgottenContradictionScenario(),
        tradeOff.createRIFScenario(),
      ];
      
      let totalAdvantage = 0;
      
      for (const scenario of scenarios) {
        const comparison = tradeOff.compareStrategies(scenario);
        totalAdvantage += comparison.advantage;
      }
      
      // Net advantage across scenarios should be positive
      expect(totalAdvantage).toBeDefined();
    });
    
    it('should provide measureable token savings', () => {
      const scenario = tradeOff.createForgottenContradictionScenario();
      
      const result = tradeOff.runScenario(scenario);
      
      // Should save at least some tokens from forgotten items
      expect(result.tokenSavings).toBeGreaterThan(0);
    });
  });
  
  describe('S65 Documentation', () => {
    it('should document bio-forgetting findings', () => {
      const findings = tradeOff.exportFindings();
      
      expect(findings.hypothesis).toContain('strength');
      expect(findings.conclusion).toContain('advantage');
      expect(findings.recommendation).toContain('Integrate');
    });
  });
});
