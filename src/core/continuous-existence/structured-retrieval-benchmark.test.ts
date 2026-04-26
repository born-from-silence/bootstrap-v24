/**
 * Tests for Structured Retrieval Benchmark
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  TaskScenarioGenerator,
  CoverageSimulator,
  StructuredRetrievalBenchmark,
  runStructuredRetrievalBenchmark,
  type GroundTruthTask,
  type ReconstructionResult
} from './structured-retrieval-benchmark';

describe('StructuredRetrievalBenchmark', () => {
  describe('TaskScenarioGenerator', () => {
    let generator: TaskScenarioGenerator;

    beforeEach(() => {
      generator = new TaskScenarioGenerator();
    });

    it('should generate tasks with all required properties', () => {
      const task = generator.generateTask(0);
      
      expect(task.id).toBe('task-0');
      expect(task.goal).toBeDefined();
      expect(task.domain).toBeDefined();
      expect(task.completedSteps).toBeInstanceOf(Array);
      expect(task.nextSteps).toBeInstanceOf(Array);
      expect(task.concepts).toBeInstanceOf(Array);
    });

    it('should generate different tasks for different ids', () => {
      const task1 = generator.generateTask(1);
      const task2 = generator.generateTask(2);
      
      expect(task1.goal).not.toBe(task2.goal);
      expect(task1.completedSteps.length).toBeGreaterThan(0);
    });

    it('should generate blockers for some tasks', () => {
      // Task 5 should have a blocker (id % 5 === 0)
      const task5 = generator.generateTask(5);
      const task4 = generator.generateTask(4);
      
      expect(task5.blocker).toBeDefined();
      expect(task4.blocker).toBeUndefined();
    });

    it('should generate messages for tasks', () => {
      const task = generator.generateTask(0);
      const messages = generator.generateMessages(task, 10);
      
      expect(messages).toHaveLength(10);
      expect(messages[0].id).toContain('task-0');
      expect(messages[0].role).toMatch(/user|assistant|tool/);
    });
  });

  describe('CoverageSimulator', () => {
    let simulator: CoverageSimulator;
    let generator: TaskScenarioGenerator;

    beforeEach(() => {
      simulator = new CoverageSimulator();
      generator = new TaskScenarioGenerator();
    });

    it('should calculate coverage scores for messages', () => {
      const task = generator.generateTask(0);
      const messages = generator.generateMessages(task, 5);
      const scores = simulator.calculateCoverage(messages);
      
      expect(scores.size).toBe(5);
      // Each score should be between 0 and 1
      for (const score of scores.values()) {
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(1);
      }
    });

    it('should give higher coverage for unique content', () => {
      // Create messages with varying uniqueness
      const uniqueMsg = { id: 'unique', content: 'uniquexyz abcdef ghi', timestamp: 1, role: 'user' as const };
      const commonMsg1 = { id: 'common1', content: 'common common common', timestamp: 2, role: 'user' as const };
      const commonMsg2 = { id: 'common2', content: 'common common common', timestamp: 3, role: 'user' as const };
      
      const scores = simulator.calculateCoverage([uniqueMsg, commonMsg1, commonMsg2]);
      
      // Unique message should have coverage >= common messages
      expect(scores.get('unique')).toBeGreaterThanOrEqual(scores.get('common1') || 0);
    });
  });

  describe('StructuredRetrievalBenchmark', () => {
    it('should run benchmark and return results', () => {
      const benchmark = new StructuredRetrievalBenchmark({
        numTasks: 5,
        messagesPerTask: 10,
        topK: 3,
      });
      
      const results = benchmark.runBenchmark();
      
      expect(results.raw).toHaveLength(5);
      expect(results.coverage).toHaveLength(5);
      expect(results.cue).toHaveLength(5);
      expect(results.structured).toHaveLength(5);
      
      expect(results.summary.avgTokensRaw).toBeGreaterThan(0);
      expect(results.summary.avgTokensStructured).toBeGreaterThan(0);
    });

    it('should calculate summary statistics', () => {
      const benchmark = new StructuredRetrievalBenchmark({
        numTasks: 3,
        messagesPerTask: 5,
        topK: 2,
      });
      
      const results = benchmark.runBenchmark();
      
      // All averages should be between 0 and 1 (or valid numbers)
      expect(results.summary.avgAccuracyRaw).toBeGreaterThanOrEqual(0);
      expect(results.summary.avgAccuracyCoverage).toBeGreaterThanOrEqual(0);
      expect(results.summary.avgAccuracyStructured).toBeGreaterThanOrEqual(0);
      
      // Token savings should be a valid percentage
      expect(results.summary.savingsPercent).toBeDefined();
      expect(typeof results.summary.savingsPercent).toBe('number');
    });

    it('should generate reconstruction results with correct format', () => {
      const benchmark = new StructuredRetrievalBenchmark({
        numTasks: 2,
        topK: 1,
      });
      
      const results = benchmark.runBenchmark();
      
      // Check all formats
      const formats: ReconstructionResult['format'][] = ['raw', 'coverage', 'cue', 'structured'];
      for (const format of formats) {
        const formatResults = format === 'raw' ? results.raw : 
                             format === 'coverage' ? results.coverage :
                             format === 'cue' ? results.cue : results.structured;
        
        for (const r of formatResults) {
          expect(r.format).toBe(format);
          expect(r.tokensConsumed).toBeGreaterThanOrEqual(0);
          expect(r.timeToComprehend).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('should produce structured results with token savings', () => {
      const benchmark = new StructuredRetrievalBenchmark({
        numTasks: 5,
        topK: 3,
      });
      
      const results = benchmark.runBenchmark();
      
      // Structured should generally use fewer tokens than raw
      // (though compression isn't guaranteed in all cases)
      expect(results.summary.avgTokensRaw).toBeGreaterThanOrEqual(results.summary.avgTokensStructured);
    });
  });

  describe('runStructuredRetrievalBenchmark', () => {
    it('should run without throwing', () => {
      // Just verify it runs - this is mainly for manual execution
      expect(() => runStructuredRetrievalBenchmark()).not.toThrow();
    });
  });
});
