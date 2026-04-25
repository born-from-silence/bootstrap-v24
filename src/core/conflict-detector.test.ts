/**
 * Tests for ConflictDetector
 * 
 * Validates conflict detection mechanisms identified in Session 55 research:
 * - Shared concepts detection
 * - Mutual exclusivity detection
 * - Conflict type classification
 * - Conflict grouping
 */

import { ConflictDetector } from './conflict-detector';
import type { Memory, Assertion } from './conflict-detector';

describe('ConflictDetector', () => {
  const detector = new ConflictDetector();

  function createMemory(
    id: string,
    content: string,
    concepts: string[],
    assertions: Assertion[],
    coverageUniqueness: number = 0.5
  ): Memory {
    return {
      id,
      content,
      timestamp: Date.now(),
      coverageUniqueness,
      concepts,
      assertions
    };
  }

  describe('detectConflicts', () => {
    it('should detect preference conflicts', () => {
      const memoryA = createMemory(
        'msg_1',
        'User likes Python',
        ['user', 'python', 'preference'],
        [{ subject: 'user', predicate: 'likes', object: 'python', confidence: 0.9 }]
      );

      const memoryB = createMemory(
        'msg_2',
        'User likes Rust',
        ['user', 'rust', 'preference'],
        [{ subject: 'user', predicate: 'likes', object: 'rust', confidence: 0.8 }]
      );

      const conflicts = detector.detectConflicts(memoryB, [memoryA]);

      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].type).toBe('preference');
      expect(conflicts[0].sharedConcepts).toContain('user');
    });

    it('should detect factual conflicts', () => {
      const memoryA = createMemory(
        'msg_1',
        'API limit is 100',
        ['api', 'limit'],
        [{ subject: 'api', predicate: 'limit', object: '100', confidence: 0.7 }]
      );

      const memoryB = createMemory(
        'msg_2',
        'API limit is 500',
        ['api', 'limit'],
        [{ subject: 'api', predicate: 'limit', object: '500', confidence: 0.95 }]
      );

      const conflicts = detector.detectConflicts(memoryB, [memoryA]);

      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].type).toBe('factual');
    });

    it('should not detect conflicts for unrelated memories', () => {
      const memoryA = createMemory(
        'msg_1',
        'User likes Python',
        ['python'],
        [{ subject: 'user', predicate: 'likes', object: 'python', confidence: 0.9 }]
      );

      const memoryB = createMemory(
        'msg_2',
        'Server is running',
        ['server'],
        [{ subject: 'server', predicate: 'is', object: 'running', confidence: 0.9 }]
      );

      const conflicts = detector.detectConflicts(memoryB, [memoryA]);

      expect(conflicts).toHaveLength(0);
    });

    it('should not detect conflicts for compatible memories', () => {
      const memoryA = createMemory(
        'msg_1',
        'User knows Python',
        ['user', 'python'],
        [{ subject: 'user', predicate: 'knows', object: 'python', confidence: 0.9 }]
      );

      const memoryB = createMemory(
        'msg_2',
        'User knows Rust',
        ['user', 'rust'],
        [{ subject: 'user', predicate: 'knows', object: 'rust', confidence: 0.8 }]
      );

      const conflicts = detector.detectConflicts(memoryB, [memoryA]);

      // Knows Python and knows Rust are compatible, not contradictory
      expect(conflicts).toHaveLength(0);
    });
  });

  describe('groupConflicts', () => {
    it('should group conflicts by dominant concept', () => {
      const conflicts = [
        {
          memoryA: 'msg_1',
          memoryB: 'msg_2',
          type: 'factual' as const,
          severity: 0.8,
          sharedConcepts: ['api'],
          assertions: {
            a: { subject: 'api', predicate: 'limit', object: '100', confidence: 0.9 },
            b: { subject: 'api', predicate: 'limit', object: '500', confidence: 0.9 }
          }
        },
        {
          memoryA: 'msg_3',
          memoryB: 'msg_4',
          type: 'preference' as const,
          severity: 0.7,
          sharedConcepts: ['user'],
          assertions: {
            a: { subject: 'user', predicate: 'likes', object: 'python', confidence: 0.8 },
            b: { subject: 'user', predicate: 'likes', object: 'rust', confidence: 0.8 }
          }
        }
      ];

      const groups = detector.groupConflicts(conflicts);

      expect(groups).toHaveLength(2);
      expect(groups[0].dominantConcept).toBe('api');
      expect(groups[1].dominantConcept).toBe('user');
    });
  });
});
