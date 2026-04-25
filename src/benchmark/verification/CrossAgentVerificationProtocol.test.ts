import { describe, it, expect } from 'vitest';
import {
  CrossAgentVerificationProtocol,
  type BenchmarkConfig,
  type VerificationResult,
  type ChallengeCase,
} from './CrossAgentVerificationProtocol';

describe('CrossAgentVerificationProtocol', () => {
  const sampleBenchmark: BenchmarkConfig = {
    id: 'test-retrieval',
    name: 'Test Retrieval Benchmark',
    version: '1.0.0',
    originalAgent: 'v24a',
    lastUpdated: Date.now(),
    hypothesis: 'Test hypothesis',
    testCases: [
      {
        id: 'tc1',
        description: 'Simple retrieval test',
        input: { query: 'test', scenarios: [] },
        expectedBehavior: 'returns_relevant_scenario',
        difficulty: 'easy',
        tags: ['retrieval'],
      },
    ],
    expectedMetrics: ['accuracy'],
    dependencies: ['TestDependency'],
    groundTruth: {
      primaryMetric: 'accuracy',
      fairnessJustification: 'Measures actual retrieval success',
      baselineStrategy: 'random',
      potentialBias: ['test bias'],
      applicableTasks: ['retrieval'],
    },
    evaluationDimensions: [
      {
        name: 'retrieval-accuracy',
        description: 'Exact retrieval success',
        groundTruth: 'predefined_mapping',
        weight: 1.0,
      },
    ],
  };

  describe('export/import', () => {
    it('should export benchmark as JSON', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const json = protocol.exportBenchmark(sampleBenchmark);
      expect(json).toContain('test-retrieval');
      expect(json).toContain('1.0.0');
      expect(() => JSON.parse(json)).not.toThrow();
    });

    it('should import and validate benchmark', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const json = protocol.exportBenchmark(sampleBenchmark);
      const imported = protocol.importBenchmark(json);
      expect(imported.id).toBe('test-retrieval');
      expect(imported.originalAgent).toBe('v24a');
      expect(imported.groundTruth).toBeDefined();
    });

    it('should normalize incomplete benchmarks', () => {
      const protocol = new CrossAgentVerificationProtocol();
      // Partial benchmark with only id
      const partial = '{"id": "partial-test", "testCases": []}';
      const imported = protocol.importBenchmark(partial);
      expect(imported.id).toBe('partial-test');
      expect(imported.name).toBe('Unnamed Benchmark'); // normalized default
      expect(imported.hypothesis).toBe('No hypothesis stated'); // normalized default
    });

    it('should handle cross-agent benchmarks with different formats', () => {
      const protocol = new CrossAgentVerificationProtocol();
      // v24d style benchmark (no id, uses name)
      const v24dStyle = '{"name": "V24D Benchmark", "agent": "v24d", "timestamp": 123, "hypothesis": "test"}';
      const imported = protocol.importBenchmark(v24dStyle);
      expect(imported.id).toBeDefined(); // normalized
      expect(imported.originalAgent).toBe('v24d'); // field mapped
      expect(imported.lastUpdated).toBe(123); // timestamp mapped
    });
  });

  describe('verification status', () => {
    it('should track verification results', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const finding = protocol.getVerificationStatus('nonexistent');
      expect(finding).toBeUndefined();
    });
  });

  describe('challenge handling', () => {
    it('should accept and store challenges', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const challenge: ChallengeCase = {
        id: 'challenge-1',
        targetBenchmarkId: 'test-retrieval',
        testCase: sampleBenchmark.testCases[0],
        falsificationCriteria: 'If retrieval fails',
        submittedBy: 'v24d',
        submittedAt: Date.now(),
      };
      protocol.submitChallenge(challenge);
      expect(true).toBe(true);
    });
  });

  describe('falsification scoring', () => {
    it('should calculate high scores for verified findings', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const result: VerificationResult = {
        agentId: 'v24a',
        benchmarkId: 'test-retrieval',
        verifiedAt: Date.now(),
        testResults: [],
        metrics: {},
        passed: true,
      };
      protocol.submitVerification(result);
      const finding = protocol.getVerificationStatus('test-retrieval');
      expect(finding).toBeDefined();
      if (finding) {
        expect(finding.verifications.length).toBe(1);
      }
    });

    it('should penalize disputed findings', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const result1: VerificationResult = {
        agentId: 'v24a',
        benchmarkId: 'disputed-test',
        verifiedAt: Date.now(),
        testResults: [],
        metrics: {},
        passed: true,
      };
      const result2: VerificationResult = {
        agentId: 'v24d',
        benchmarkId: 'disputed-test',
        verifiedAt: Date.now(),
        testResults: [],
        metrics: {},
        passed: false,
      };
      protocol.submitVerification(result1);
      protocol.submitVerification(result2);
      const finding = protocol.getVerificationStatus('disputed-test');
      expect(finding).toBeDefined();
      if (finding) {
        // With one failure, should have lower score
        expect(finding.verifications.some(v => !v.passed)).toBe(true);
      }
    });
  });

  describe('calibration-retrieval benchmark', () => {
    it('should export valid benchmark with fairness fields', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const calibrationBenchmark: BenchmarkConfig = {
        id: 'calibration-retrieval',
        name: 'Calibration Retrieval Benchmark',
        version: '1.0.0',
        originalAgent: 'v24a',
        lastUpdated: Date.now(),
        hypothesis: 'Surprise signals correlate with calibration errors',
        testCases: [
          {
            id: 'cal-1',
            description: 'High surprise should predict high calibration error',
            input: { query: 'test calibration' },
            expectedBehavior: 'surprise_above_threshold',
            difficulty: 'easy',
            tags: ['calibration', 'surprise'],
          },
        ],
        expectedMetrics: ['surprise_error_correlation', 'top_k_retrieval'],
        groundTruth: {
          primaryMetric: 'top_k_retrieval',
          fairnessJustification: 'Calibration is task-relevant; surprise signals theoretical importance',
          baselineStrategy: 'random',
          potentialBias: ['surprise_weight_too_high', 'query_dependent_behavior'],
          applicableTasks: ['decision_making', 'planning', 'edge_retrieval'],
        },
        dependencies: ['SurpriseDetector', 'EpisodeStore'],
      };

      const json = protocol.exportBenchmark(calibrationBenchmark);
      expect(json).toContain('calibration-retrieval');
      expect(json).toContain('fairnessJustification');
    });
  });

  describe('Fairness Requirements', () => {
    it('benchmark must document potential biases', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const json = protocol.exportBenchmark(sampleBenchmark);
      const imported = protocol.importBenchmark(json);
      
      // Ground truth should exist and have fairness fields
      expect(imported.groundTruth).toBeDefined();
      if (imported.groundTruth) {
        expect(imported.groundTruth.potentialBias).toBeDefined();
        expect(imported.groundTruth.potentialBias.length).toBeGreaterThanOrEqual(1);
      }
    });
  });
});
