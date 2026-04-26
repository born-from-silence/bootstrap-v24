/**
 * RIF Suppressor Tests (S64)
 * 
 * Validates Retrieval-Induced Forgetting implementation.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { RIFSuppressor } from './rif-suppressor.js';

describe('RIF Suppressor (S64)', () => {
  let suppressor: RIFSuppressor;
  let mockStrengths: Map<string, number>;
  
  beforeEach(() => {
    suppressor = new RIFSuppressor();
    mockStrengths = new Map();
  });
  
  describe('S64 Core: Retrieval & Suppression', () => {
    it('should select best match for query', () => {
      const context = [
        { id: 'm1', content: 'Use JWT for authentication' },
        { id: 'm2', content: 'Store session in cookies' },
      ];
      
      mockStrengths.set('m1', 0.5);
      mockStrengths.set('m2', 0.5);
      
      const result = suppressor.retrieveAndSuppress(
        context,
        'JWT authentication',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      expect(result.selected).toContain('m1');
      expect(result.selected).not.toContain('m2');
    });
    
    it('should suppress similar competitors', () => {
      const context = [
        { id: 'm1', content: 'Use JWT for authentication' },
        { id: 'm2', content: 'JWT tokens should be short-lived' },
      ];
      
      mockStrengths.set('m1', 0.6);
      mockStrengths.set('m2', 0.6);
      
      const result = suppressor.retrieveAndSuppress(
        context,
        'JWT tokens',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      // Both are similar - one wins, one suppressed
      expect(result.suppressed.length).toBeGreaterThan(0);
      // Suppressed should have reduced strength
      const suppressedId = result.suppressed[0];
      expect(mockStrengths.get(suppressedId)).toBeLessThan(0.6);
    });
    
    it('should strengthen selected message', () => {
      const context = [
        { id: 'm1', content: 'Critical decision use PostgreSQL' },
      ];
      
      mockStrengths.set('m1', 0.5);
      
      suppressor.retrieveAndSuppress(
        context,
        'database choice',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      expect(mockStrengths.get('m1')).toBeGreaterThan(0.5); // 0.5 + 0.2
    });
    
    it('should cap strength at 1.0', () => {
      const context = [
        { id: 'm1', content: 'Important JWT configuration' },
      ];
      
      mockStrengths.set('m1', 0.9);
      
      suppressor.retrieveAndSuppress(
        context,
        'JWT configuration',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      expect(mockStrengths.get('m1')).toBe(1.0); // Capped
    });
  });
  
  describe('S64 Application: Interference Reduction', () => {
    it('should reduce false positive risk from competitors', () => {
      // Setup: Three similar authentication messages
      const context = [
        { id: 'm1', content: 'Use session-based auth for simplicity' },
        { id: 'm2', content: 'JWT tokens for stateless authentication' },
        { id: 'm3', content: 'OAuth for third-party integration' },
      ];
      
      context.forEach(m => mockStrengths.set(m.id, 1.0));
      
      // Query for authentication
      const result = suppressor.retrieveAndSuppress(
        context,
        'JWT authentication',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      // Winner should be strengthened
      const winnerStrength = mockStrengths.get(result.selected[0]);
      expect(winnerStrength!).toBeGreaterThanOrEqual(1.0);
      
      // Competitors should be weakened
      result.suppressed.forEach(id => {
        expect(mockStrengths.get(id)!).toBeLessThan(1.0);
      });
    });
    
    it('should log RIF events', () => {
      const context = [
        { id: 'm1', content: 'Test content' },
        { id: 'm2', content: 'Similar test' },
      ];
      
      context.forEach(m => mockStrengths.set(m.id, 0.5));
      
      suppressor.retrieveAndSuppress(
        context,
        'test query',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      const stats = suppressor.exportStats();
      expect(stats.eventCount).toBe(1);
      expect(stats.totalSuppressions).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe('S64 Interaction with ForgettingStrength', () => {
    it('should work with strength-based forgetting system', () => {
      // Simulate: Message decays then gets accessed
      const context = [
        { id: 'decayed', content: 'Old JWT approach' },
      ];
      
      // Start with strength=0.5 (already decayed)
      mockStrengths.set('decayed', 0.5);
      
      // Access and strengthen
      const result = suppressor.retrieveAndSuppress(
        context,
        'authentication',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      // Should strengthen from decayed state
      expect(mockStrengths.get('decayed')).toBeGreaterThan(0.5);
    });
    
    it('should handle multiple retrievals with cumulative suppression', () => {
      const context = [
        { id: 'm1', content: 'Primary auth method' },
        { id: 'm2', content: 'Alternative auth method' },
      ];
      
      // Simulate repeated suppression
      for (let i = 0; i < 3; i++) {
        context.forEach(m => {
          if (!mockStrengths.has(m.id)) mockStrengths.set(m.id, 1.0);
        });
        
        suppressor.retrieveAndSuppress(
          context,
          'primary authentication',
          (id) => mockStrengths.get(id) || 0,
          (id, strength) => mockStrengths.set(id, strength)
        );
      }
      
      // Alternative should be heavily suppressed
      const alt = mockStrengths.get('m2');
      expect(alt).toBeLessThan(0.6); // Suppressed 3 times
      
      // Primary should be strengthened
      const primary = mockStrengths.get('m1');
      expect(primary).toBeGreaterThan(1.0);
    });
  });
  
  describe('S64 Edge Cases', () => {
    it('should handle empty context', () => {
      const result = suppressor.retrieveAndSuppress(
        [],
        'query',
        () => 0,
        () => {}
      );
      
      expect(result.selected).toHaveLength(0);
      expect(result.suppressed).toHaveLength(0);
    });
    
    it('should handle no similar matches', () => {
      const context = [
        { id: 'm1', content: 'Database configuration' },
      ];
      
      mockStrengths.set('m1', 0.5);
      
      // Query doesn't match content
      const result = suppressor.retrieveAndSuppress(
        context,
        'authentication',
        (id) => mockStrengths.get(id) || 0,
        (id, strength) => mockStrengths.set(id, strength)
      );
      
      // May still return top match without suppression
      expect(result.suppressed).toHaveLength(0);
    });
  });
});
