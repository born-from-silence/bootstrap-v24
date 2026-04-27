/**
 * Forgetting Strength Tests (S63)
 * 
 * Validates bio-inspired continuous strength attenuation.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ForgettingStrengthScorer } from './forgetting-strength.js';

describe('Forgetting Strength Scorer (S63)', () => {
  let scorer: ForgettingStrengthScorer;
  
  beforeEach(() => {
    scorer = new ForgettingStrengthScorer();
  });
  
  describe('S63 Core: Initialization & Access', () => {
    it('should initialize message with full strength', () => {
      const msg = scorer.initializeMessage('msg1');
      
      expect(msg.messageId).toBe('msg1');
      expect(msg.strength).toBe(1.0);
      expect(msg.accessCount).toBe(0);
    });
    
    it('should strengthen on access (Hebbian)', () => {
      scorer.initializeMessage('msg1', 0.5);
      
      const accessed = scorer.accessMessage('msg1');
      
      expect(accessed?.strength).toBeCloseTo(0.6, 1); // 0.5 + 0.1
      expect(accessed?.accessCount).toBe(1);
    });
    
    it('should cap strength at 1.0', () => {
      scorer.initializeMessage('msg1', 0.95);
      
      const accessed = scorer.accessMessage('msg1');
      
      expect(accessed?.strength).toBe(1.0); // Capped, not 1.05
    });
    
    it('should track multiple accesses', () => {
      scorer.initializeMessage('msg1', 0.5);
      
      scorer.accessMessage('msg1'); // 0.6
      scorer.accessMessage('msg1'); // 0.7
      scorer.accessMessage('msg1'); // 0.8
      
      const final = scorer.accessMessage('msg1'); // 0.9
      
      expect(final?.strength).toBeCloseTo(0.9, 1);
      expect(final?.accessCount).toBe(4);
    });
  });
  
  describe('S63 Core: Sleep Cycle Decay', () => {
    it('should decay unaccessed messages (0.95 per cycle)', () => {
      scorer.initializeMessage('msg1', 1.0);
      
      scorer.runSleepCycle();
      
      // Unaccessed: 1.0 * 0.95^1 = ~0.95
      const strengths = scorer.getMessageStrengths();
      expect(strengths[0].strength).toBeCloseTo(0.95, 2);
    });
    
    it('should decay multiple cycles', () => {
      scorer.initializeMessage('msg1', 1.0);
      
      // 10 sleep cycles
      for (let i = 0; i < 10; i++) {
        scorer.runSleepCycle();
      }
      
      // 1.0 * 0.95^10 ≈ 0.598
      const strengths = scorer.getMessageStrengths();
      expect(strengths[0].strength).toBeCloseTo(0.598, 2);
    });
    
    it('should floor strength at 0.1', () => {
      scorer.initializeMessage('msg1', 0.11);
      
      // 10 cycles
      for (let i = 0; i < 10; i++) {
        scorer.runSleepCycle();
      }
      
      const forgotten = scorer.getForgottenMessages();
      expect(forgotten[forgotten.length - 1].strength).toBe(0.1);
    });
    
    it('should track cycle statistics', () => {
      scorer.initializeMessage('msg1', 1.0);
      scorer.initializeMessage('msg2', 0.8);
      
      scorer.runSleepCycle();
      
      const stats = scorer.exportCycleStats();
      expect(stats.cycleCount).toBe(1);
      expect(stats.averageStrengths[0]).toBeCloseTo(0.855, 2); // (0.95 + 0.76)/2 ≈ 0.855
    });
  });
  
  describe('S63 Application: Effective Token Count', () => {
    it('should calculate full tokens at strength 1.0', () => {
      scorer.initializeMessage('msg1', 1.0);
      
      const effective = scorer.getEffectiveTokens('msg1', 100);
      
      expect(effective).toBe(100);
    });
    
    it('should reduce tokens at lower strength', () => {
      scorer.initializeMessage('msg1', 0.5);
      
      const effective = scorer.getEffectiveTokens('msg1', 100);
      
      expect(effective).toBe(50);
    });
    
    it('should return base tokens for unknown message', () => {
      const effective = scorer.getEffectiveTokens('unknown', 100);
      
      expect(effective).toBe(100); // Default to full strength
    });
  });
  
  describe('S63 Bio-Forgetting Finding', () => {
    it('should identify "forgotten" messages (strength < 0.5)', () => {
      scorer.initializeMessage('strong', 1.0);
      scorer.initializeMessage('medium', 0.6);
      scorer.initializeMessage('weak', 0.4);
      
      const forgotten = scorer.getForgottenMessages();
      
      expect(forgotten.length).toBe(1);
      expect(forgotten[0].messageId).toBe('weak');
    });
    
    it('should demonstrate strength recovery after decay', () => {
      // Simulate: Learn -> Sleep -> Access -> Strengthen
      scorer.initializeMessage('pattern', 1.0);
      
      // 10 sleep cycles (decays to ~0.598)
      for (let i = 0; i < 10; i++) {
        scorer.runSleepCycle();
      }
      
      const beforeAccess = scorer.getMessageStrengths()[0];
      expect(beforeAccess.strength).toBeLessThan(0.7);
      
      // Access and strengthen
      scorer.accessMessage('pattern');
      
      const afterAccess = scorer.getMessageStrengths()[0];
      expect(afterAccess.strength).toBeCloseTo(0.698, 2); // 0.598 + 0.1
    });
    
    it('should compare forgotten vs retained after sleep', () => {
      // Two messages: one gets accessed, one doesn't
      scorer.initializeMessage('accessed', 1.0);
      scorer.initializeMessage('forgotten', 1.0);
      
      // 20 sleep cycles
      for (let i = 0; i < 20; i++) {
        scorer.runSleepCycle();
        
        // Access 'accessed' every 5 cycles
        if (i % 5 === 0) {
          scorer.accessMessage('accessed');
        }
      }
      
      const strengths = scorer.getMessageStrengths();
      const accessedMsg = strengths.find(s => s.messageId === 'accessed');
      const forgottenMsg = strengths.find(s => s.messageId === 'forgotten');
      
      // Accessed should be stronger
      expect(accessedMsg!.strength).toBeGreaterThan(forgottenMsg!.strength);
      
      // Both should be in forgotten category (strength < 0.5 after 20 cycles)
      expect(accessedMsg!.strength).toBeLessThan(0.8);
      expect(forgottenMsg!.strength).toBeLessThan(0.5);
    });
  });
  
  describe('S63 Cycle Management', () => {
    it('should limit cycles to 100', () => {
      scorer.initializeMessage('msg1');
      
      // Create 105 cycles
      for (let i = 0; i < 105; i++) {
        scorer.runSleepCycle();
      }
      
      const stats = scorer.exportCycleStats();
      expect(stats.cycleCount).toBe(100);
    });
    
    it('should calculate forgetting rate', () => {
      scorer.initializeMessage('msg1', 1.0);
      
      // 10 cycles
      for (let i = 0; i < 10; i++) {
        scorer.runSleepCycle();
      }
      
      const stats = scorer.exportCycleStats();
      expect(stats.forgettingRate).toBeGreaterThan(0);
    });
  });
  
  describe('S63 Documentation', () => {
    it('should document biological inspiration', () => {
      // Tests based on Popov et al. 2019 and Tononi & Cirelli
      scorer.initializeMessage('bio-test', 1.0);
      
      // Simulate "synaptic downscaling"
      scorer.runSleepCycle();
      scorer.runSleepCycle();
      scorer.runSleepCycle();
      
      const strength = scorer.getMessageStrengths()[0].strength;
      
      // After 3 cycles: 1.0 * 0.95^3 ≈ 0.857
      expect(strength).toBeCloseTo(0.857, 2);
    });
  });
});
