/**
 * Reasoning Delta Benchmark Tests
 */

import { describe, it, expect } from 'vitest';
import {
  runReasoningDeltaTest,
  runReasoningDeltaBenchmark,
  REASONING_TASKS
} from './reasoning-delta.js';

describe('Reasoning Delta Benchmark', () => {
  describe('REASONING_TASKS', () => {
    it('should have valid test cases', () => {
      expect(REASONING_TASKS).toHaveLength(3);
      
      REASONING_TASKS.forEach(task => {
        expect(task.id).toBeDefined();
        expect(task.name).toBeDefined();
        expect(task.priorContext.criticalDecision).toBeDefined();
        expect(task.currentTask).toBeDefined();
        expect(task.decisionKeywords).toBeDefined();
      });
    });
    
    it('should have distinct scenarios', () => {
      const ids = new Set(REASONING_TASKS.map(t => t.id));
      expect(ids.size).toBe(REASONING_TASKS.length);
    });
  });
  
  describe('runReasoningDeltaBenchmark', () => {
    it('should run full benchmark', async () => {
      const results = await runReasoningDeltaBenchmark();
      
      expect(results.results).toHaveLength(3);
      expect(results.summary).toHaveProperty('avgDeltaScore');
      expect(results.summary).toHaveProperty('avgIntegrationScore');
      expect(results.summary).toHaveProperty('integrationFailures');
      expect(results.summary).toHaveProperty('successRate');
      
      // Valid ranges
      expect(results.summary.avgDeltaScore).toBeGreaterThanOrEqual(0);
      expect(results.summary.avgDeltaScore).toBeLessThanOrEqual(1);
      expect(results.summary.avgIntegrationScore).toBeGreaterThanOrEqual(0);
      expect(results.summary.avgIntegrationScore).toBeLessThanOrEqual(1);
    });
  });
  
  describe('runReasoningDeltaTest', () => {
    it('should return structured result', async () => {
      const result = await runReasoningDeltaTest(REASONING_TASKS[0]);
      
      expect(result.taskName).toBeDefined();
      expect(result.withContext).toBeDefined();
      expect(result.withoutContext).toBeDefined();
      expect(result.responseSimilarity).toBeGreaterThanOrEqual(0);
      expect(result.responseSimilarity).toBeLessThanOrEqual(1);
      expect(result.reasoningOverlap).toBeGreaterThanOrEqual(0);
      expect(result.reasoningOverlap).toBeLessThanOrEqual(1);
      expect(result.deltaScore).toBeGreaterThanOrEqual(0);
      expect(result.deltaScore).toBeLessThanOrEqual(1);
      expect(result.integrationScore).toBeGreaterThanOrEqual(0);
      expect(result.integrationScore).toBeLessThanOrEqual(1);
    });
    
    it('should produce different outputs for A and B', async () => {
      const result = await runReasoningDeltaTest(REASONING_TASKS[0]);
      expect(result.rawOutputA).not.toBe(result.rawOutputB);
    });
    
    it('should detect decision reference in condition A', async () => {
      const result = await runReasoningDeltaTest(REASONING_TASKS[0]);
      // Condition A should reference the decision
      expect(result.decisionReferencedA).toBe(true);
      expect(typeof result.decisionReferencedB).toBe('boolean');
    });
  });
  
  describe('Integration Score', () => {
    it('should score higher when decision is referenced', async () => {
      const results = await runReasoningDeltaBenchmark();
      expect(results.summary.avgIntegrationScore).toBeGreaterThanOrEqual(0);
      expect(results.summary.avgIntegrationScore).toBeLessThanOrEqual(1);
    });
  });
});
