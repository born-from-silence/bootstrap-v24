/**
 * Tests for Relation-Aware Test Cases
 */

import { describe, it, expect } from 'vitest';
import {
  RELATION_TEST_CASES,
  ALL_RELATION_EPISODES,
  jwtEnablesAuthEpisode,
  redisRequiresCacheEpisode,
  predictionEpisode,
  constraintEpisode,
  getAllRelationTestCases,
  getTestCasesByRelationType,
  type RelationAwareEpisode,
  type RelationType
} from './relation-test-cases.js';

describe('Relation Test Cases', () => {
  describe('Basic Structure', () => {
    it('should have 4 test cases', () => {
      expect(RELATION_TEST_CASES).toHaveLength(4);
    });

    it('should have unique IDs', () => {
      const ids = RELATION_TEST_CASES.map(t => t.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });

    it('should have valid episode contexts', () => {
      for (const task of RELATION_TEST_CASES) {
        expect(task.episodeContext.episodeId).toBeDefined();
        expect(task.episodeContext.concepts).toBeDefined();
        expect(task.requiredConcepts).toBeDefined();
        expect(task.requiredConcepts.length).toBeGreaterThan(0);
      }
    });
  });

  describe('JWT Authentication Episode', () => {
    it('should have JWT enables authentication relation', () => {
      const relations = jwtEnablesAuthEpisode.conceptRelations;
      expect(relations).toBeDefined();
      
      const jwtRelations = relations?.get('JWT');
      expect(jwtRelations).toBeDefined();
      expect(jwtRelations?.some(r => r.type === 'enables' && r.target === 'authentication')).toBe(true);
    });

    it('should have chain: JWT → authentication → sessions', () => {
      const relations = jwtEnablesAuthEpisode.conceptRelations;
      
      // JWT enables authentication
      const jwtRelations = relations?.get('JWT') || [];
      expect(jwtRelations.some(r => r.source === 'JWT' && r.target === 'authentication')).toBe(true);
      
      // Authentication enables API clients
      const authRelations = relations?.get('authentication') || [];
      expect(authRelations.some(r => r.source === 'authentication')).toBe(true);
    });

    it('should match the JWT test case', () => {
      const jwtTask = RELATION_TEST_CASES.find(t => t.id === 'jwt-auth-chain');
      expect(jwtTask).toBeDefined();
      expect(jwtTask?.episodeContext.episodeId).toBe('ep-jwt-auth-001');
      expect(jwtTask?.requiredConcepts).toContain('JWT');
    });
  });

  describe('Redis Caching Episode', () => {
    it('should have Redis requires sentinel relation', () => {
      const relations = redisRequiresCacheEpisode.conceptRelations;
      const redisRelations = relations?.get('Redis');
      
      expect(redisRelations?.some(r => r.type === 'requires' && r.target === 'redis-sentinel')).toBe(true);
    });

    it('should have Redis enables caching', () => {
      const relations = redisRequiresCacheEpisode.conceptRelations;
      const redisRelations = relations?.get('Redis');
      
      expect(redisRelations?.some(r => r.type === 'enables' && r.target === 'caching')).toBe(true);
    });

    it('should match the Redis test case', () => {
      const redisTask = RELATION_TEST_CASES.find(t => t.id === 'redis-ha-setup');
      expect(redisTask).toBeDefined();
      expect(redisTask?.requiredConcepts).toContain('Redis');
    });
  });

  describe('Prediction Episode', () => {
    it('should have predicts relations', () => {
      const relations = predictionEpisode.conceptRelations;
      
      // Growth predicts sharding
      const growthRelations = relations?.get('growth');
      expect(growthRelations?.some(r => r.type === 'predicts' && r.target === 'sharding')).toBe(true);
    });

    it('should have decision relations', () => {
      const relations = predictionEpisode.conceptRelations;
      const decisionRelations = relations?.get('decision');
      
      expect(decisionRelations?.some(r => r.type === 'decision' && r.target === 'PostgreSQL')).toBe(true);
    });
  });

  describe('Constraint Episode', () => {
    it('should have prevents relations', () => {
      const relations = constraintEpisode.conceptRelations;
      const cloudRelations = relations?.get('cloud');
      
      expect(cloudRelations?.some(r => r.type === 'prevents')).toBe(true);
    });

    it('should have requires relations', () => {
      const relations = constraintEpisode.conceptRelations;
      const complianceRelations = relations?.get('compliance');
      
      expect(complianceRelations?.some(r => r.type === 'requires')).toBe(true);
    });
  });

  describe('Helper Functions', () => {
    it('should get all test cases', () => {
      const all = getAllRelationTestCases();
      expect(all).toHaveLength(4);
    });

    it('should filter by relation type', () => {
      const enablesCases = getTestCasesByRelationType('enables');
      expect(enablesCases.length).toBeGreaterThan(0);
      
      const predictsCases = getTestCasesByRelationType('predicts');
      expect(predictsCases.length).toBeGreaterThan(0);
    });
  });

  describe('Episode Completeness', () => {
    it('should have compression metrics', () => {
      for (const ep of ALL_RELATION_EPISODES) {
        expect(ep.compressedTokenCount).toBeGreaterThan(0);
        expect(ep.originalTokenCount).toBeGreaterThan(ep.compressedTokenCount);
      }
    });

    it('should have at least one decision', () => {
      for (const ep of ALL_RELATION_EPISODES) {
        expect(ep.decisions.length).toBeGreaterThan(0);
      }
    });

    it('should have concepts list', () => {
      for (const ep of ALL_RELATION_EPISODES) {
        expect(ep.concepts.length).toBeGreaterThan(0);
      }
    });
  });

  describe('Chain Following Test Cases', () => {
    it('should have expected chains defined for relevant test cases', () => {
      const jwtTask = RELATION_TEST_CASES.find(t => t.id === 'jwt-auth-chain');
      expect(jwtTask?.expectedChain).toContain('JWT');
      expect(jwtTask?.expectedChain).toContain('authentication');
    });

    it('should have depth-2 chains', () => {
      for (const task of RELATION_TEST_CASES) {
        if (task.expectedChain) {
          expect(task.expectedChain.length).toBeGreaterThanOrEqual(2);
        }
      }
    });
  });
});
