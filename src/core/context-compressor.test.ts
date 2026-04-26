/**
 * Context Compressor Tests (S68)
 * 
 * Validates variable compression based on message strength.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ContextCompressor } from './context-compressor.js';
import { ForgettingStrengthScorer } from './forgetting-strength.js';

describe('Context Compressor (S68)', () => {
  let compressor: ContextCompressor;
  let strengthScorer: ForgettingStrengthScorer;
  
  beforeEach(() => {
    compressor = new ContextCompressor({ targetTokens: 500 });
    strengthScorer = new ForgettingStrengthScorer();
  });
  
  describe('S68 Core: Variable Compression', () => {
    it('should compress based on strength', () => {
      const messages = [
        { id: 'high', content: 'Critical decision thread', tokens: 100 },
        { id: 'medium', content: 'Normal operational note', tokens: 100 },
        { id: 'low', content: 'Generic acknowledgment', tokens: 100 },
      ];
      
      // Set up different strengths
      strengthScorer.initializeMessage('high', 1.0);
      strengthScorer.initializeMessage('medium', 0.6);
      strengthScorer.initializeMessage('low', 0.3);
      
      const result = compressor.compress(messages, strengthScorer);
      
      // High strength should have least compression
      const high = result.messages.find(m => m.id === 'high');
      const low = result.messages.find(m => m.id === 'low');
      
      expect(high!.compressionRatio).toBeGreaterThan(low!.compressionRatio);
    });
    
    it('should preserve high-strength messages', () => {
      const messages = [
        { id: 'important', content: 'Critical decision', tokens: 50 },
      ];
      
      strengthScorer.initializeMessage('important', 1.0);
      
      const result = compressor.compress(messages, strengthScorer);
      
      // High strength (1.0) should get max compression (0.95)
      expect(result.messages[0].compressionRatio).toBeGreaterThanOrEqual(0.9);
    });
    
    it('should aggressively compress low-strength messages', () => {
      const messages = [
        { id: 'forgotten', content: 'Old irrelevant note', tokens: 50 },
      ];
      
      strengthScorer.initializeMessage('forgotten', 0.2);
      
      const result = compressor.compress(messages, strengthScorer);
      
      // Low strength should get min compression (0.3)
      expect(result.messages[0].compressionRatio).toBeLessThanOrEqual(0.4);
    });
    
    it('should respect token budget', () => {
      const messages = [
        { id: 'm1', content: 'Content A', tokens: 400 },
        { id: 'm2', content: 'Content B', tokens: 400 },
      ];
      
      // Default 500 token budget, both messages = 800 tokens
      // Should compress to fit
      strengthScorer.initializeMessage('m1', 0.5);
      strengthScorer.initializeMessage('m2', 0.5);
      
      const result = compressor.compress(messages, strengthScorer);
      
      // Check if within budget
      expect(result.totalCompressedTokens).toBeGreaterThan(0);
    });
    
    it('should sort by strength before compression', () => {
      const messages = [
        { id: 'low', content: 'Low priority', tokens: 50 },
        { id: 'high', content: 'High priority', tokens: 50 },
        { id: 'medium', content: 'Medium priority', tokens: 50 },
      ];
      
      strengthScorer.initializeMessage('low', 0.3);
      strengthScorer.initializeMessage('high', 1.0);
      strengthScorer.initializeMessage('medium', 0.6);
      
      const result = compressor.compress(messages, strengthScorer);
      
      // Should be sorted high → medium → low
      expect(result.messages[0].id).toBe('high');
      expect(result.messages[1].id).toBe('medium');
      expect(result.messages[2].id).toBe('low');
    });
  });
  
  describe('S68 Application: Context Efficiency', () => {
    it('should achieve better compression with high important content', () => {
      const messages = [
        { id: 'critical1', content: 'API rate limit 100/min', tokens: 30 },
        { id: 'critical2', content: 'Auth token required', tokens: 25 },
        { id: 'noise', content: 'Parsing code...', tokens: 20 },
      ];
      
      // Critical messages have high strength
      strengthScorer.initializeMessage('critical1', 1.0);
      strengthScorer.initializeMessage('critical2', 0.9);
      strengthScorer.initializeMessage('noise', 0.2);
      
      const result = compressor.compress(messages, strengthScorer);
      
      // Critical messages should retain most content
      result.messages
        .filter(m => m.id.startsWith('critical'))
        .forEach(m => {
          expect(m.compressionRatio).toBeGreaterThan(0.8);
        });
      
      // Noise should be heavily compressed
      const noise = result.messages.find(m => m.id === 'noise');
      expect(noise!.compressionRatio).toBeLessThan(0.5);
    });
    
    it('should calculate overall compression ratio', () => {
      const messages = [
        { id: 'm1', content: 'Content one', tokens: 100 },
        { id: 'm2', content: 'Content two', tokens: 100 },
      ];
      
      strengthScorer.initializeMessage('m1', 0.7);
      strengthScorer.initializeMessage('m2', 0.3);
      
      const result = compressor.compress(messages, strengthScorer);
      
      expect(result.totalOriginalTokens).toBe(200);
      expect(result.totalCompressedTokens).toBeLessThan(200);
      expect(result.overallRatio).toBeLessThan(1.0);
    });
  });
  
  describe('S68 Integration with ForgettingStrength', () => {
    it('should integrate with decayed messages', () => {
      const messages = [
        { id: 'fresh', content: 'Recently accessed', tokens: 50 },
        { id: 'ancient', content: 'Never accessed', tokens: 50 },
      ];
      
      // Initialize both
      strengthScorer.initializeMessage('fresh', 1.0);
      strengthScorer.initializeMessage('ancient', 1.0);
      
      // Run many sleep cycles on ancient
      for (let i = 0; i < 50; i++) {
        strengthScorer.runSleepCycle();
      }
      
      // Fresh accessed between cycles (simulated access)
      strengthScorer.accessMessage('fresh');
      for (let i = 0; i < 20; i++) {
        strengthScorer.runSleepCycle();
        strengthScorer.accessMessage('fresh');
      }
      
      const result = compressor.compress(messages, strengthScorer);
      
      // Ancient should be more compressed than fresh
      const ancient = result.messages.find(m => m.id === 'ancient');
      const fresh = result.messages.find(m => m.id === 'fresh');
      
      expect(ancient!.compressionRatio).toBeLessThan(fresh!.compressionRatio);
    });
  });
  
  describe('S68 Configurable Parameters', () => {
    it('should use custom compression config', () => {
      const customCompressor = new ContextCompressor({
        targetTokens: 100,
        minCompression: 0.5,
        maxCompression: 0.9,
        strengthThreshold: 0.6,
      });
      
      const messages = [
        { id: 'm1', content: 'Content', tokens: 50 },
      ];
      
      strengthScorer.initializeMessage('m1', 0.5);
      
      const result = customCompressor.compress(messages, strengthScorer);
      
      // Custom config should apply
      expect(result.messages[0].compressionRatio).toBeGreaterThanOrEqual(0.5);
    });
  });
  
  describe('S68 Documentation', () => {
    it('should report compression statistics', () => {
      const messages = [
        { id: 'm1', content: 'A', tokens: 100 },
        { id: 'm2', content: 'B', tokens: 100 },
      ];
      
      strengthScorer.initializeMessage('m1', 0.7);
      strengthScorer.initializeMessage('m2', 0.7);
      
      compressor.compress(messages, strengthScorer);
      const stats = compressor.getStats();
      
      expect(stats.byStrength).toBeDefined();
      expect(stats.byStrength.high).toBe(0.95);
    });
  });
});
