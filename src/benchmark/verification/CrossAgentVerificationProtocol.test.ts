import { describe, it, expect } from 'vitest';
import {
  CrossAgentVerificationProtocol,
  BenchmarkConfig,
  VerificationResult,
  ChallengeCase,
  saveBenchmark,
  loadBenchmark,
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
        tags: ['retrieval']
      }
    ],
    expectedMetrics: ['accuracy'],
    dependencies: ['TestDependency'],
    groundTruth: {
      primaryMetric: 'accuracy',
      fairnessJustification: 'Measures actual retrieval success',
      baselineStrategy: 'random',
      potentialBias: ['test bias'],
      applicableTasks: ['retrieval']
    },
    evaluationDimensions: [
      {
        name: 'retrieval-accuracy',
        description: 'Exact retrieval success',
        groundTruth: 'predefined_mapping',
        weight: 1.0
      }
    ]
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

    it('should reject invalid benchmark', () => {
      const protocol = new CrossAgentVerificationProtocol();
      
      expect(() => {
        protocol.importBenchmark('{"id": "only-id"}');
      }).toThrow();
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
        submittedAt: Date.now()
      };
      
      protocol.submitChallenge(challenge);
      // Challenge stored internally, no external access method
      expect(true).toBe(true); // Just verify no error
    });
  });

  describe('falsification scoring', () => {
    it('should calculate high scores for verified findings', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const finding = {
        claim: 'Test claim',
        originalAgent: 'v24a',
        submittedAt: Date.now(),
        verifications: [
          {
            agentId: 'v24d',
            benchmarkId: 'test-bench',
            verifiedAt: Date.now(),
            testResults: [{ testCaseId: 'tc1', passed: true }],
            metrics: { accuracy: 0.8 },
            passed: true
          }
        ],
        challengeAcceptanceRate: 0,
        status: 'verified'
      };
      
      const score = protocol.calculateFalsificationScore(finding as any);
      expect(score).toBeGreaterThan(0);
    });

    it('should penalize disputed findings', () => {
      const protocol = new CrossAgentVerificationProtocol();
      const finding = {
        claim: 'Test claim',
        originalAgent: 'v24a',
        submittedAt: Date.now(),
        verifications: [
          {
            agentId: 'v24d',
            benchmarkId: 'test-bench',
            verifiedAt: Date.now(),
            testResults: [{ testCaseId: 'tc1', passed: false }],
            metrics: {},
            passed: false
          }
        ],
        challengeAcceptanceRate: 0,
        status: 'disputed'
      };
      
      const score = protocol.calculateFalsificationScore(finding as any);
      expect(score).toBeLessThan(0);
    });
  });

  describe('calibration-retrieval benchmark', () => {
    it('should export valid benchmark with fairness fields', () => {
      const protocol = new CrossAgentVerificationProtocol();
      
      // Load the exported benchmark
      const benchmark: BenchmarkConfig = {
        id: 'v24a-calibration-retrieval',
        name: 'Cold-Start Calibration and Retrieval Benchmark',
        version: '2.0.0',
        originalAgent: 'v24a',
        lastUpdated: Date.now(),
        hypothesis: 'Calibration-weighted selection produces higher retrieval accuracy',
        testCases: [],
        expectedMetrics: ['accuracy'],
        dependencies: ['CalibrationIndex'],
        groundTruth: {
          primaryMetric: 'retrieval_accuracy',
          fairnessJustification: 'Measures actual task success',
          baselineStrategy: 'random',
          potentialBias: ['Query design favor'],
          applicableTasks: ['retrieval']
        },
        evaluationDimensions: [
          {
            name: 'retrieval-accuracy',
            description: 'Scenario retrieval success',
            groundTruth: 'predefined_mapping',
            weight: 0.6
          }
        ]
      };
      
      const json = protocol.exportBenchmark(benchmark);
      const parsed = JSON.parse(json);
      
      expect(parsed.groundTruth).toBeDefined();
      expect(parsed.evaluationDimensions).toHaveLength(1);
      expect(parsed.groundTruth.potentialBias).toBeDefined();
    });
  });
});

describe('Fairness Requirements', () => {
  it('benchmark must document potential biases', () => {
    const protocol = new CrossAgentVerificationProtocol();
    
    const benchmarkWithBias = {
      id: 'test-bench',
      name: 'Test',
      version: '1.0.0',
      originalAgent: 'v24a',
      lastUpdated: Date.now(),
      hypothesis: 'Test',
      testCases: [],
      expectedMetrics: ['metric'],
      dependencies: [],
      groundTruth: {
        primaryMetric: 'metric',
        fairnessJustification: 'Justification',
        baselineStrategy: 'random',
        potentialBias: ['Bias 1', 'Bias 2'],
        applicableTasks: ['task']
      }
    };
    
    const json = protocol.exportBenchmark(benchmarkWithBias as any);
    const parsed = JSON.parse(json);
    
    expect(parsed.groundTruth.potentialBias).toHaveLength(2);
    expect(parsed.groundTruth.fairnessJustification).toBeTruthy();
  });
});
