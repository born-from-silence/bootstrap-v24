/**
 * Coverage Dominance Validation Tests (Session 19)
 *
 * Tests boundary conditions where coverage might fail
 */

import { describe, it, expect } from 'vitest';
import { CoverageDominanceValidator, ValidationScenario } from './coverageDominanceValidation.js';

describe('Coverage Dominance Validation', () => {
  const validator = new CoverageDominanceValidator();

  describe('Standard Case', () => {
    it('confirms coverage dominance in standard scenario', () => {
      const results = validator.runAllValidations();
      const standard = results.find(r => r.scenario === 'standard_case');
      expect(standard).toBeDefined();
      expect(standard?.outcome).toBe('confirmed');
      expect(Math.abs(standard?.coverageCorrelation || 0)).toBeGreaterThan(
        Math.abs(standard?.survivalCorrelation || 0)
      );
    });

    it('shows coverage has strong correlation (>0.7)', () => {
      const results = validator.runAllValidations();
      const standard = results.find(r => r.scenario === 'standard_case');
      expect(Math.abs(standard?.coverageCorrelation || 0)).toBeGreaterThan(0.7);
    });
  });

  describe('Boundary Conditions', () => {
    it('handles identical coverage scenario', () => {
      const results = validator.runAllValidations();
      const identical = results.find(r => r.scenario === 'identical_coverage');
      expect(identical).toBeDefined();
      // When coverage has no variance, it cannot correlate
      expect(identical?.coverageCorrelation).toBe(0);
    });

    it('handles sparse episodes (no concept overlap)', () => {
      const results = validator.runAllValidations();
      const sparse = results.find(r => r.scenario === 'sparse_episodes');
      expect(sparse).toBeDefined();
      // Coverage flat at 1.0 - no variance means no correlation
      expect(sparse?.coverageCorrelation).toBe(0);
    });

    it('handles redundant episodes (all concepts shared)', () => {
      const results = validator.runAllValidations();
      const redundant = results.find(r => r.scenario === 'redundant_episodes');
      expect(redundant).toBeDefined();
      // Coverage flat at 0.0 - no variance means no correlation
      expect(redundant?.coverageCorrelation).toBe(0);
    });

    it('shows survival is fallback when coverage has no signal', () => {
      const results = validator.runAllValidations();
      const boundaryResults = results.filter(r => 
        ['identical_coverage', 'sparse_episodes', 'redundant_episodes'].includes(r.scenario)
      );
      
      for (const br of boundaryResults) {
        expect(Math.abs(br.survivalCorrelation)).toBeGreaterThan(
          Math.abs(br.coverageCorrelation)
        );
      }
    });
  });

  describe('Summary Statistics', () => {
    it('produces summary with all scenarios', () => {
      const results = validator.runAllValidations();
      const summary = validator.summarize(results);
      
      expect(summary).toContain('standard_case');
      expect(summary).toContain('identical_coverage');
      expect(summary).toContain('sparse_episodes');
      expect(summary).toContain('redundant_episodes');
      expect(summary).toContain('Conclusion');
    });

    it('counts outcomes correctly', () => {
      const results = validator.runAllValidations();
      expect(results.length).toBe(4);
      
      // At minimum we should have results for all scenarios
      expect(results.every(r => r.outcome.length > 0)).toBe(true);
      expect(results.every(r => typeof r.coverageCorrelation === 'number')).toBe(true);
      expect(results.every(r => typeof r.survivalCorrelation === 'number')).toBe(true);
    });
  });

  describe('Edge Cases', () => {
    it('handles single episode gracefully', () => {
      // Creating a minimal scenario with 1 episode
      const singleEpisodeScenario: ValidationScenario = {
        name: 'single_episode',
        description: 'Edge case - single episode',
        episodes: [
          { id: 'e1', content: 'test', coverageUniqueness: 0.5, survivalScore: 0.5, groundTruthUtility: 0.5 }
        ],
        groundTruth: { e1: 0.5 },
        expectedCoverageCorrelation: 0,
        expectedSurvivalCorrelation: 0,
        shouldCoverageWin: false,
      };

      // Should not throw
      expect(() => validator.validateScenario(singleEpisodeScenario)).not.toThrow();
    });

    it('handles zero variance in both signals', () => {
      const noVarianceScenario: ValidationScenario = {
        name: 'no_variance',
        description: 'Edge case - no variance in either signal',
        episodes: [
          { id: 'e1', content: 'a', coverageUniqueness: 0.5, survivalScore: 0.5, groundTruthUtility: 0.5 },
          { id: 'e2', content: 'b', coverageUniqueness: 0.5, survivalScore: 0.5, groundTruthUtility: 0.5 },
        ],
        groundTruth: { e1: 0.5, e2: 0.5 },
        expectedCoverageCorrelation: 0,
        expectedSurvivalCorrelation: 0,
        shouldCoverageWin: false,
      };

      const result = validator.validateScenario(noVarianceScenario);
      // Both have 0 correlation, so coverage doesn't lose - this is "inconclusive" or "confirmed" depending on logic
      // Since we check coverageWins, and 0 == 0 (not strictly >), coverage doesn't win
      // So shouldCoverageWin=false and coverageWins=false -> confirmed
      expect(result.coverageCorrelation).toBe(0);
      expect(result.survivalCorrelation).toBe(0);
      expect(result.outcome).toBe('confirmed'); // Coverage doesn't lose when there's no signal
    });
  });
});
