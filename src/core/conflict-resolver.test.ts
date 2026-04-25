/**
 * Tests for ConflictResolver
 * 
 * Validates resolution strategies identified in Session 55-56 research:
 * - Entrenchment-based resolution (highest coverage uniqueness)
 * - Temporal resolution (latest/earliest)
 * - Confidence-based resolution
 * - Contextual resolution
 * 
 * Tests based on v24a's suggested cases + original Session 55 cases.
 */

import { ConflictResolver } from './conflict-resolver';
import type { ResolutionContext } from './conflict-resolver';
import type { ConflictGroup, Memory } from './conflict-detector';

describe('ConflictResolver', () => {
  const mockMemories = (): Memory[] => [
    {
      id: 'mem_old',
      content: 'User prefers Python',
      timestamp: 0,
      coverageUniqueness: 0.7,
      concepts: ['user', 'preference'],
      assertions: [{ subject: 'user', predicate: 'prefers', object: 'Python', confidence: 0.8 }]
    },
    {
      id: 'mem_new',
      content: 'User prefers Rust',
      timestamp: 100,
      coverageUniqueness: 0.5,
      concepts: ['user', 'preference'],
      assertions: [{ subject: 'user', predicate: 'prefers', object: 'Rust', confidence: 0.9 }]
    },
    {
      id: 'mem_highest_conf',
      content: 'API limit is 500',
      timestamp: 50,
      coverageUniqueness: 0.3,
      concepts: ['api', 'limit'],
      assertions: [{ subject: 'api', predicate: 'limit', object: '500', confidence: 0.95 }]
    },
    {
      id: 'mem_low_conf',
      content: 'API limit is 100',
      timestamp: 10,
      coverageUniqueness: 0.4,
      concepts: ['api', 'limit'],
      assertions: [{ subject: 'api', predicate: 'limit', object: '100', confidence: 0.6 }]
    }
  ];

  describe('resolveByEntrenchment', () => {
    it('should select memory with highest coverage uniqueness', () => {
      const memories = mockMemories();
      const resolver = new ConflictResolver(memories);

      const group: ConflictGroup = {
        memories: ['mem_old', 'mem_new'],
        dominantConcept: 'user',
        conflicts: [{
          memoryA: 'mem_old',
          memoryB: 'mem_new',
          type: 'preference',
          severity: 0.8,
          sharedConcepts: ['user'],
          assertions: {
            a: { subject: 'user', predicate: 'prefers', object: 'Python', confidence: 0.8 },
            b: { subject: 'user', predicate: 'prefers', object: 'Rust', confidence: 0.9 }
          }
        }]
      };

      const result = resolver.resolve(group, { type: 'preference' });

      expect(result.strategy).toBe('entrenchment-highest');
      expect(result.winnerId).toBe('mem_old');
      expect(result.confidence).toBeGreaterThan(0.8);
    });
  });

  describe('resolveByLatest', () => {
    it('should select most recent memory for preference drift', () => {
      const memories = mockMemories();
      const resolver = new ConflictResolver(memories);

      const group: ConflictGroup = {
        memories: ['mem_old', 'mem_new'],
        dominantConcept: 'user',
        conflicts: [{
          memoryA: 'mem_old',
          memoryB: 'mem_new',
          type: 'preference',
          severity: 0.8,
          sharedConcepts: ['user'],
          assertions: {
            a: { subject: 'user', predicate: 'prefers', object: 'Python', confidence: 0.8 },
            b: { subject: 'user', predicate: 'prefers', object: 'Rust', confidence: 0.9 }
          }
        }]
      };

      const context: ResolutionContext = {
        type: 'temporal',
        timestamp: 200
      };
      const result = resolver.resolve(group, context);

      expect(result.winnerId).toBe('mem_new');
    });
  });

  describe('resolveByConfidence', () => {
    it('should select highest confidence assertion for factual conflicts', () => {
      const memories = mockMemories();
      const resolver = new ConflictResolver(memories);

      const group: ConflictGroup = {
        memories: ['mem_highest_conf', 'mem_low_conf'],
        dominantConcept: 'api',
        conflicts: [{
          memoryA: 'mem_highest_conf',
          memoryB: 'mem_low_conf',
          type: 'factual',
          severity: 0.9,
          sharedConcepts: ['api', 'limit'],
          assertions: {
            a: { subject: 'api', predicate: 'limit', object: '500', confidence: 0.95 },
            b: { subject: 'api', predicate: 'limit', object: '100', confidence: 0.6 }
          }
        }]
      };

      const result = resolver.resolve(group, { type: 'factual' });

      expect(result.strategy).toBe('confidence-highest');
    });
  });

  describe('empty conflict group', () => {
    it('should handle empty memory list', () => {
      const resolver = new ConflictResolver([]);
      
      const group: ConflictGroup = {
        memories: [],
        dominantConcept: 'test',
        conflicts: []
      };

      const result = resolver.resolve(group, { type: 'default' });

      expect(result.winnerId).toBeNull();
      expect(result.strategy).toBe('ambiguous-preserve');
    });
  });

  describe('Session 55 test cases', () => {
    it('should handle preference drift: Python → Rust', () => {
      const memories = mockMemories();
      const resolver = new ConflictResolver(memories);

      const group: ConflictGroup = {
        memories: ['mem_old', 'mem_new'],
        dominantConcept: 'user',
        conflicts: [{
          memoryA: 'mem_old',
          memoryB: 'mem_new',
          type: 'preference',
          severity: 0.8,
          sharedConcepts: ['user'],
          assertions: {
            a: { subject: 'user', predicate: 'prefers', object: 'Python', confidence: 0.8 },
            b: { subject: 'user', predicate: 'prefers', object: 'Rust', confidence: 0.9 }
          }
        }]
      };

      const result = resolver.resolve(group, { type: 'preference' });
      
      expect(result.winnerId).toBe('mem_old');
      expect(result.winnerMemory?.assertions[0].object).toBe('Python');
    });

    it('should handle factual update: limit=100 → limit=500', () => {
      const memories = mockMemories();
      const resolver = new ConflictResolver(memories);

      const group: ConflictGroup = {
        memories: ['mem_low_conf', 'mem_highest_conf'],
        dominantConcept: 'api',
        conflicts: [{
          memoryA: 'mem_low_conf',
          memoryB: 'mem_highest_conf',
          type: 'factual',
          severity: 0.9,
          sharedConcepts: ['api', 'limit'],
          assertions: {
            a: { subject: 'api', predicate: 'limit', object: '100', confidence: 0.6 },
            b: { subject: 'api', predicate: 'limit', object: '500', confidence: 0.95 }
          }
        }]
      };

      const result = resolver.resolve(group, { type: 'factual' });
      
      expect(result.strategy).toBe('confidence-highest');
    });
  });
});
