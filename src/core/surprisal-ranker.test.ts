import { describe, it, expect, beforeEach } from 'vitest';
import { SurprisalRanker } from './surprisal-ranker';
import type { SurprisalInput } from './surprisal-ranker';

describe('SurprisalRanker', () => {
  let ranker: SurprisalRanker;
  
  beforeEach(() => {
    ranker = new SurprisalRanker();
  });
  
  describe('Vocabulary-Only Surprisal', () => {
    it('should calculate combined surprisal with vocabulary only', () => {
      const input: SurprisalInput = {
        messageId: 'test-1',
        scenario: 'test',
        vocabularySurprisal: 0.8
      };
      
      const score = ranker.calculateCombinedSurprisal(input);
      // 0.5 * 0.8 + 0.5 * 0.5 (default) = 0.4 + 0.25 = 0.65
      expect(score).toBeCloseTo(0.65, 2);
    });
    
    it('should handle low vocabulary surprisal', () => {
      const input: SurprisalInput = {
        messageId: 'test-2',
        scenario: 'test',
        vocabularySurprisal: 0.2
      };
      
      const score = ranker.calculateCombinedSurprisal(input);
      // 0.5 * 0.2 + 0.5 * 0.5 = 0.1 + 0.25 = 0.35
      expect(score).toBeCloseTo(0.35, 2);
    });
    
    it('should clamp values to 0-1 range', () => {
      const input: SurprisalInput = {
        messageId: 'test-3',
        scenario: 'test',
        vocabularySurprisal: 1.5
      };
      
      const score = ranker.calculateCombinedSurprisal(input);
      expect(score).toBeLessThanOrEqual(1.0);
    });
  });
  
  describe('Combined Surprisal with Structural', () => {
    it('should combine vocabulary and structural surprisal', () => {
      const input: SurprisalInput = {
        messageId: 'test-4',
        scenario: 'test',
        vocabularySurprisal: 0.6,
        structuralSurprisal: 0.8
      };
      
      const score = ranker.calculateCombinedSurprisal(input);
      // 0.5 * 0.6 + 0.5 * 0.8 = 0.3 + 0.4 = 0.7
      expect(score).toBeCloseTo(0.70, 2);
    });
    
    it('should boost structural surprisal for complex ambiguity', () => {
      const input: SurprisalInput = {
        messageId: 'test-5',
        scenario: 'test',
        vocabularySurprisal: 0.5,
        structuralSurprisal: 0.6,
        ambiguityType: 'complex'
      };
      
      const score = ranker.calculateCombinedSurprisal(input);
      // 0.5 * 0.5 + 0.5 * (0.6 * 1.2) = 0.25 + 0.36 = 0.61
      expect(score).toBeGreaterThan(0.5);
    });
    
    it('should reduce structural for gradual ambiguity', () => {
      const input: SurprisalInput = {
        messageId: 'test-6',
        scenario: 'test',
        vocabularySurprisal: 0.5,
        structuralSurprisal: 0.6,
        ambiguityType: 'gradual'
      };
      
      const score = ranker.calculateCombinedSurprisal(input);
      // 0.5 * 0.5 + 0.5 * (0.6 * 0.9) = 0.25 + 0.27 = 0.52
      expect(score).toBeCloseTo(0.52, 2);
    });
  });
  
  describe('Batch Scoring', () => {
    it('should score multiple messages', () => {
      const inputs: SurprisalInput[] = [
        { messageId: 'msg-1', scenario: 'A', vocabularySurprisal: 0.8 },
        { messageId: 'msg-2', scenario: 'A', vocabularySurprisal: 0.4 },
        { messageId: 'msg-3', scenario: 'B', vocabularySurprisal: 0.6 }
      ];
      
      const scores = ranker.scoreBatch(inputs);
      
      expect(scores).toHaveLength(3);
      expect(scores[0].messageId).toBe('msg-1');
      expect(scores[0].combinedSurprisal).toBeGreaterThan(scores[1].combinedSurprisal);
    });
    
    it('should sort by combined surprisal', () => {
      const inputs: SurprisalInput[] = [
        { messageId: 'low', scenario: 'test', vocabularySurprisal: 0.2 },
        { messageId: 'high', scenario: 'test', vocabularySurprisal: 0.9 },
        { messageId: 'mid', scenario: 'test', vocabularySurprisal: 0.5 }
      ];
      
      const priority = ranker.getRetentionPriority(inputs);
      
      // High surprisal should be first
      expect(priority[0]).toBe('high');
      expect(priority[priority.length - 1]).toBe('low');
    });
  });
  
  describe('Utility Estimation', () => {
    it('should estimate higher utility for high surprisal', () => {
      const highSurprisal: SurprisalInput = {
        messageId: 'high',
        scenario: 'test',
        vocabularySurprisal: 0.9
      };
      
      const lowSurprisal: SurprisalInput = {
        messageId: 'low',
        scenario: 'test',
        vocabularySurprisal: 0.2
      };
      
      const highUtility = ranker.estimateUtility(highSurprisal);
      const lowUtility = ranker.estimateUtility(lowSurprisal);
      
      expect(highUtility).toBeGreaterThan(lowUtility);
      // High: 0.3 + 0.6 * 0.70 = 0.72 (0.70 is combined surprisal)
      // Low: 0.3 + 0.6 * 0.35 = 0.51
      expect(highUtility).toBeCloseTo(0.72, 2);
      expect(lowUtility).toBeCloseTo(0.51, 2);
    });
  });
  
  describe('Utility Correlation', () => {
    it('should calculate positive correlation when surprisal predicts utility', () => {
      const inputs: SurprisalInput[] = [
        { messageId: '1', scenario: 'A', vocabularySurprisal: 0.2, ablationUtility: 0.3 },
        { messageId: '2', scenario: 'A', vocabularySurprisal: 0.4, ablationUtility: 0.4 },
        { messageId: '3', scenario: 'A', vocabularySurprisal: 0.6, ablationUtility: 0.6 },
        { messageId: '4', scenario: 'A', vocabularySurprisal: 0.8, ablationUtility: 0.8 }
      ];
      
      const result = ranker.calculateUtilityCorrelation(inputs);
      
      expect(result.vocabulary.pearson).toBeGreaterThan(0.9);
      expect(result.vocabulary.rSquared).toBeGreaterThan(0.8);
    });
    
    it('should report sample count', () => {
      const inputs: SurprisalInput[] = [
        { messageId: '1', scenario: 'A', vocabularySurprisal: 0.5 },
        { messageId: '2', scenario: 'A', vocabularySurprisal: 0.6 },
        { messageId: '3', scenario: 'A', vocabularySurprisal: 0.7 }
      ];
      
      const result = ranker.calculateUtilityCorrelation(inputs);
      
      expect(result.vocabulary.count).toBe(3);
      expect(result.combined.count).toBe(3);
    });
  });
  
  describe('Custom Weights', () => {
    it('should accept custom vocabulary/structural weights', () => {
      const weightedRanker = new SurprisalRanker({
        vocabularyWeight: 0.8,
        structuralWeight: 0.2,
        useAmbiguityBoost: false
      });
      
      const input: SurprisalInput = {
        messageId: 'test',
        scenario: 'test',
        vocabularySurprisal: 0.6,
        structuralSurprisal: 0.8
      };
      
      const score = weightedRanker.calculateCombinedSurprisal(input);
      // 0.8 * 0.6 + 0.2 * 0.8 = 0.48 + 0.16 = 0.64
      expect(score).toBeCloseTo(0.64, 2);
    });
  });
  
  describe('Edge Cases', () => {
    it('should handle empty input array', () => {
      const result = ranker.calculateUtilityCorrelation([]);
      
      expect(result.vocabulary.pearson).toBe(0);
      expect(result.vocabulary.count).toBe(0);
    });
    
    it('should handle single input', () => {
      const inputs: SurprisalInput[] = [
        { messageId: 'only', scenario: 'test', vocabularySurprisal: 0.5 }
      ];
      
      const result = ranker.calculateUtilityCorrelation(inputs);
      const scores = ranker.scoreBatch(inputs);
      
      expect(result.vocabulary.count).toBe(1);
      expect(scores).toHaveLength(1);
    });
    
    it('should handle all same values', () => {
      const inputs: SurprisalInput[] = [
        { messageId: '1', scenario: 'A', vocabularySurprisal: 0.5, ablationUtility: 0.5 },
        { messageId: '2', scenario: 'A', vocabularySurprisal: 0.5, ablationUtility: 0.5 },
        { messageId: '3', scenario: 'A', vocabularySurprisal: 0.5, ablationUtility: 0.5 }
      ];
      
      const result = ranker.calculateUtilityCorrelation(inputs);
      
      // No variance = correlation is undefined, should return 0
      expect(result.vocabulary.pearson).toBe(0);
    });
  });
});
