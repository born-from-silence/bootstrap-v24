/**
 * Tests for Epistemic Memory Layer
 * 
 * Key test: contradiction detection, confidence calibration, epistemic health
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  EpistemicMemoryLayer,
  MemorySource,
  VerificationStatus,
  type MemoryWithUncertainty
} from './epistemic-memory';

describe('EpistemicMemoryLayer', () => {
  let layer: EpistemicMemoryLayer;

  beforeEach(() => {
    layer = new EpistemicMemoryLayer();
  });

  describe('Basic Memory Creation', () => {
    it('should create memory with default confidence adjusted for source', () => {
      // User has 1.0 reliability, baseConfidence defaults to 0.9
      // So confidence = 0.9 * 1.0 = 0.9
      const memory = layer.addMemory('The sky is blue', MemorySource.USER);
      
      expect(memory.uncertainty.confidence).toBe(0.9);
      expect(memory.uncertainty.generation).toBe(0);
      expect(memory.uncertainty.verificationStatus).toBe(VerificationStatus.UNVERIFIED);
    });

    it('should apply different confidence per source', () => {
      const userMem = layer.addMemory('A', MemorySource.USER);              // 0.9 * 1.0 = 0.9
      const agentSelf = layer.addMemory('B', MemorySource.AGENT_SELF);    // 0.9 * 0.9 = 0.81
      const agentOther = layer.addMemory('C', MemorySource.AGENT_OTHER);  // 0.9 * 0.7 = 0.63
      const inferred = layer.addMemory('D', MemorySource.INFERRED);     // 0.9 * 0.5 = 0.45

      // User source should have highest confidence
      expect(userMem.uncertainty.confidence).toBe(0.9);
      expect(agentSelf.uncertainty.confidence).toBe(0.81);
      expect(agentOther.uncertainty.confidence).toBe(0.63);
      expect(inferred.uncertainty.confidence).toBe(0.45);
      
      // Ordering
      expect(userMem.uncertainty.confidence).toBeGreaterThan(agentSelf.uncertainty.confidence);
      expect(agentSelf.uncertainty.confidence).toBeGreaterThan(agentOther.uncertainty.confidence);
      expect(agentOther.uncertainty.confidence).toBeGreaterThan(inferred.uncertainty.confidence);
    });
  });

  describe('Contradiction Detection', () => {
    it('should detect simple negation contradictions', () => {
      const mem1 = layer.addMemory('The system is active', MemorySource.SYSTEM);
      const mem2 = layer.addMemory('The system is not active', MemorySource.SYSTEM);

      const score = layer.checkContradiction(mem1.content, mem2.content);
      
      expect(score).toBeGreaterThan(0.7);
    });

    it('should detect antonym contradictions', () => {
      const mem1 = layer.addMemory('Prices are high', MemorySource.USER);
      const mem2 = layer.addMemory('Prices are low', MemorySource.USER);

      const score = layer.checkContradiction(mem1.content, mem2.content);
      
      expect(score).toBeGreaterThan(0.5);
    });

    it('should NOT flag similar non-contradictory statements', () => {
      const mem1 = layer.addMemory('The user prefers dark mode', MemorySource.USER);
      const mem2 = layer.addMemory('The user prefers blue themes', MemorySource.USER);

      const score = layer.checkContradiction(mem1.content, mem2.content);
      
      expect(score).toBeLessThan(0.3);
    });

    it('should add contradiction on access', () => {
      const mem1 = layer.addMemory('The light is on', MemorySource.SYSTEM);
      layer.addMemory('The light is not on', MemorySource.SYSTEM);

      const accessed = layer.accessMemory(mem1.id);
      
      expect(accessed?.uncertainty.contradictions.length).toBeGreaterThan(0);
      expect(accessed?.uncertainty.verificationStatus).toBe(VerificationStatus.CONTRADICTED);
    });

    it('should weaken confidence when contradiction found (detected on add)', () => {
      // Contradictions are detected immediately on second memory add
      const mem1 = layer.addMemory('The project succeeded', MemorySource.USER);
      const mem2 = layer.addMemory('The project failed', MemorySource.USER);

      // Both memories should have weakened confidence (0.9 * 0.8 = 0.72)
      expect(mem1.uncertainty.confidence).toBeLessThan(0.9);
      expect(mem2.uncertainty.confidence).toBeLessThan(0.9);
      expect(mem1.uncertainty.verificationStatus).toBe(VerificationStatus.CONTRADICTED);
      expect(mem2.uncertainty.verificationStatus).toBe(VerificationStatus.CONTRADICTED);
      
      // Both should reference each other
      expect(mem1.uncertainty.contradictions).toContain(mem2.id);
      expect(mem2.uncertainty.contradictions).toContain(mem1.id);
    });

    it('should NOT weaken confidence for consistent memories', () => {
      layer.addMemory('The user likes coffee', MemorySource.USER);
      layer.addMemory('The user enjoys morning coffee', MemorySource.USER);

      // Access one, should have no contradictions
      const memories = layer.getByConfidence();
      const accessed = layer.accessMemory(memories[0].id);
      
      expect(accessed!.uncertainty.contradictions.length).toBe(0);
    });
  });

  describe('Summarization Confidence Decay', () => {
    it('should reduce confidence on summarization', () => {
      const original = layer.addMemory('The meeting was scheduled for Thursday at 2pm with the engineering team', MemorySource.USER);
      
      const summary = layer.summarizeMemory(original.id, 'Meeting: Thu 2pm, engineering');
      
      expect(summary!.uncertainty.generation).toBe(1);
      expect(summary!.uncertainty.confidence).toBeLessThan(original.uncertainty.confidence);
      expect(summary!.uncertainty.source).toBe(MemorySource.INFERRED);
    });

    it('should compound confidence loss across generations', () => {
      const original = layer.addMemory('Detailed technical specification v1.2', MemorySource.USER);
      
      let chain = original;
      for (let i = 0; i < 3; i++) {
        const next = layer.summarizeMemory(chain.id, `Summary level ${i + 1}`);
        expect(next).not.toBeNull();
        chain = next!;
      }
      
      // After 3 generations: confidence ~ 0.9 * 0.9^3 = ~0.66
      expect(chain.uncertainty.confidence).toBeLessThan(0.7);
      expect(chain.uncertainty.generation).toBe(3);
    });
  });

  describe('Epistemic Health Metrics', () => {
    it('should calculate health for empty corpus', () => {
      const health = layer.calculateEpistemicHealth();
      
      expect(health.overallHealth).toBe(1.0);
      expect(health.contradictionRatio).toBe(0.0);
    });

    it('should detect contradiction ratio', () => {
      layer.addMemory('The light is on', MemorySource.SYSTEM);
      layer.addMemory('The light is not on', MemorySource.SYSTEM);
      layer.addMemory('The temperature is 72 degrees', MemorySource.SYSTEM);

      const health = layer.calculateEpistemicHealth();
      
      // 2/3 memories should have contradictions
      expect(health.contradictionRatio).toBeGreaterThan(0.3);
    });

    it('should track unverified memories', () => {
      layer.addMemory('New memory A', MemorySource.USER);
      layer.addMemory('New memory B', MemorySource.USER);

      const health = layer.calculateEpistemicHealth();
      
      expect(health.unverifiedRatio).toBe(1.0); // All unverified initially
      expect(health.highConfidenceRatio).toBeGreaterThan(0.9); // But high confidence
    });
  });

  describe('Hebbian Verification', () => {
    it('should strengthen confidence on consistent access', () => {
      const memory = layer.addMemory('The configuration is valid', MemorySource.SYSTEM, 0.95);
      // System reliability 0.95 * baseConfidence 0.95 = 0.9025
      const initialConfidence = memory.uncertainty.confidence;

      // Access multiple times - no contradictions
      layer.accessMemory(memory.id);
      layer.accessMemory(memory.id);
      const final = layer.accessMemory(memory.id);
      
      // Should strengthen (but not exceed 1.0)
      expect(final!.uncertainty.confidence).toBeGreaterThanOrEqual(initialConfidence);
      expect(final!.uncertainty.confidence).toBeLessThanOrEqual(1.0);
    });

    it('should transition to verified status after successful access', () => {
      const memory = layer.addMemory('Verified fact', MemorySource.USER, 0.8);
      // System reliability 1.0 * baseConfidence 0.8 = 0.8
      // After access with no contradictions: confidence * 1.02 = 0.816 (crosses 0.8 threshold)
      const accessed = layer.accessMemory(memory.id);
      
      expect(accessed!.uncertainty.confidence).toBeGreaterThan(0.8);
      expect(accessed!.uncertainty.verificationStatus).toBe(VerificationStatus.CROSS_REFERENCED);
    });
  });

  describe('Confidence-based Retrieval', () => {
    it('should retrieve by confidence threshold', () => {
      layer.addMemory('High confidence from system', MemorySource.SYSTEM);  // 0.9 * 0.95 = 0.855
      layer.addMemory('Medium confidence from agent', MemorySource.AGENT_SELF);  // 0.9 * 0.9 = 0.81
      layer.addMemory('Low confidence inferred', MemorySource.INFERRED);    // 0.9 * 0.5 = 0.45

      const highConfidence = layer.getByConfidence(0.8);
      
      // Should get system and agent_self memories (0.855 and 0.81)
      expect(highConfidence.length).toBe(2);
      expect(highConfidence.every(m => m.uncertainty.confidence >= 0.8)).toBe(true);
    });

    it('should sort by confidence descending', () => {
      layer.addMemory('Inferred', MemorySource.INFERRED);         // 0.45
      layer.addMemory('User', MemorySource.USER);               // 0.9
      layer.addMemory('Agent', MemorySource.AGENT_SELF);        // 0.81

      const sorted = layer.getByConfidence();
      
      // User should be first (highest confidence)
      expect(sorted[0].uncertainty.source).toBe(MemorySource.USER);
    });
  });

  describe('Contradictory Memory Retrieval', () => {
    it('should find all contradictory memories', () => {
      layer.addMemory('The light is on', MemorySource.SYSTEM);
      layer.addMemory('The light is not on', MemorySource.SYSTEM);
      layer.addMemory('The door is open', MemorySource.SYSTEM); // No contradiction

      const contradictory = layer.getContradictoryMemories();
      
      expect(contradictory.length).toBe(2); // Both light memories
    });
  });

  describe('Edge Cases', () => {
    it('should handle access to non-existent memory', () => {
      const result = layer.accessMemory('nonexistent');
      expect(result).toBeNull();
    });

    it('should handle summarization of non-existent memory', () => {
      const result = layer.summarizeMemory('nonexistent', 'summary');
      expect(result).toBeNull();
    });

    it('should detect contradiction with semantic similarity', () => {
      // These should NOT be flagged as contradictory (different subjects)
      const mem1 = layer.addMemory('Alice passed the test', MemorySource.USER);
      const mem2 = layer.addMemory('Bob did not pass the test', MemorySource.USER);

      const score = layer.checkContradiction(mem1.content, mem2.content);
      
      // Different subjects, so lower contradiction score
      expect(score).toBeLessThan(0.5);
    });
  });
});

describe('Epistemic Integration', () => {
  it('should demonstrate full epistemic workflow', () => {
    const layer = new EpistemicMemoryLayer();
    
    // Simulate a scenario with facts, contradictions, and summaries
    const fact1 = layer.addMemory('The database uses PostgreSQL v14', MemorySource.SYSTEM);
    const fact2 = layer.addMemory('The database does not use PostgreSQL', MemorySource.AGENT_OTHER);
    const fact3 = layer.addMemory('The API is RESTful', MemorySource.SYSTEM);
    
    // fact1 and fact2 should have been marked contradictory on creation
    // Access fact3 (no contradictions expected)
    layer.accessMemory(fact3.id);
    
    // Summarize fact3
    layer.summarizeMemory(fact3.id, 'API: RESTful');
    
    // Check health
    const health = layer.calculateEpistemicHealth();
    
    // Assertions - fact1 and fact2 are contradictory (2/3 of memories)
    expect(health.contradictionRatio).toBeGreaterThan(0);
    expect(layer.getContradictoryMemories().length).toBe(2);
    
    // At least one memory should be verified (fact3 was accessed)
    expect(health.unverifiedRatio).toBeLessThan(1.0);
    
    // Get high-confidence memories
    const trustworthy = layer.getByConfidence(0.6);
    expect(trustworthy.length).toBeGreaterThan(0);
  });
});
