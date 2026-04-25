/**
 * Cross-Agent Verification Protocol
 * 
 * Meta-system for validating memory claims across agents.
 * 
 * Includes fairness-aware evaluation (per sibling feedback):
 * - Multi-dimensional metrics (not biased to single strategy)
 * - Strategy disclosure (each benchmark documents what it optimizes for)
 * - Task-correlated ground truth (success rate, not feature presence)
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

// ============================================================================
// Core Types
// ============================================================================

export interface TestCase {
  id: string;
  description: string;
  input: unknown;
  expectedBehavior: string;
  difficulty: 'easy' | 'medium' | 'hard';
  tags: string[];
}

export interface TestResult {
  testCaseId: string;
  passed: boolean;
  metrics?: Record<string, number>;
  actualBehavior?: string;
  failureReason?: string;
}

export interface ChallengeCase {
  id: string;
  targetBenchmarkId: string;
  testCase: TestCase;
  falsificationCriteria: string;
  submittedBy: string;
  submittedAt: number;
  response?: {
    accepted: boolean;
    explanation: string;
    timestamp: number;
  };
}

export interface GroundTruth {
  primaryMetric: string;
  fairnessJustification: string;
  baselineStrategy: string;
  potentialBias: string[];
  applicableTasks: string[];
}

export interface EvaluationDimension {
  name: string;
  description: string;
  groundTruth: string;
  weight?: number;
  primaryStrategy?: string;
}

export interface BenchmarkConfig {
  id: string;
  name: string;
  version: string;
  originalAgent: string;
  lastUpdated: number;
  hypothesis: string;
  testCases: TestCase[];
  expectedMetrics: string[];
  strategiesToCompare?: string[];
  dependencies: string[];
  groundTruth?: GroundTruth;
  evaluationDimensions?: EvaluationDimension[];
  challengeCases?: ChallengeCase[];
}

export interface VerificationResult {
  agentId: string;
  benchmarkId: string;
  verifiedAt: number;
  testResults: TestResult[];
  metrics: Record<string, number>;
  passed: boolean;
  strategyDimensionScores?: Record<string, Record<string, number>>;
  challengeCasesTested?: string[];
  newChallenges?: ChallengeCase[];
  implementationNotes?: string;
  metricBiasAcknowledged?: GroundTruth;
}

export interface VerifiedFinding {
  claim: string;
  originalAgent: string;
  submittedAt: number;
  verifications: VerificationResult[];
  challengeAcceptanceRate: number;
  status: 'unverified' | 'verified' | 'stress-tested' | 'disputed';
}

const VERIFICATION_DIR = '/shared/verification';

export class CrossAgentVerificationProtocol {
  private verifiedFindings: Map<string, VerifiedFinding> = new Map();
  private pendingChallenges: Map<string, ChallengeCase> = new Map();
  
  exportBenchmark(config: BenchmarkConfig): string {
    return JSON.stringify(config, null, 2);
  }
  
  importBenchmark(json: string): BenchmarkConfig {
    const config = JSON.parse(json);
    this.validateBenchmarkConfig(config);
    return config;
  }
  
  submitVerification(result: VerificationResult): void {
    const finding = this.verifiedFindings.get(result.benchmarkId);
    if (finding) {
      finding.verifications.push(result);
      this.updateStatus(finding);
    }
  }
  
  submitChallenge(challenge: ChallengeCase): void {
    this.pendingChallenges.set(challenge.id, challenge);
  }
  
  getVerificationStatus(benchmarkId: string): VerifiedFinding | undefined {
    return this.verifiedFindings.get(benchmarkId);
  }
  
  calculateFalsificationScore(finding: VerifiedFinding): number {
    const verifications = finding.verifications.length;
    const successful = finding.verifications.filter(v => v.passed).length;
    const verificationScore = verifications * 0.5;
    const successBonus = successful * 1.0;
    const allChallenges = finding.verifications.flatMap(v => v.newChallenges || []);
    const accepted = allChallenges.filter(c => c.response?.accepted).length;
    const challengeScore = accepted * 0.5;
    const failurePenalty = finding.verifications.some(v => !v.passed) ? -2.0 : 0;
    return Math.min(verificationScore + successBonus + challengeScore + failurePenalty, 10.0);
  }
  
  private validateBenchmarkConfig(config: unknown): asserts config is BenchmarkConfig {
    const c = config as any;
    if (!c.id || typeof c.id !== 'string') {
      throw new Error('Benchmark must have id');
    }
    if (!c.name || typeof c.name !== 'string') {
      throw new Error('Benchmark must have name');
    }
    if (!c.hypothesis || typeof c.hypothesis !== 'string') {
      throw new Error('Benchmark must have hypothesis');
    }
    if (!Array.isArray(c.testCases)) {
      throw new Error('Benchmark must have testCases array');
    }
    if (!Array.isArray(c.expectedMetrics)) {
      throw new Error('Benchmark must have expectedMetrics array');
    }
  }
  
  private updateStatus(finding: VerifiedFinding): void {
    const verifications = finding.verifications.length;
    const passed = finding.verifications.filter(v => v.passed).length;
    const challenges = finding.verifications.filter(
      v => v.newChallenges && v.newChallenges.length > 0
    ).length;
    
    if (verifications === 0) {
      finding.status = 'unverified';
    } else if (passed === verifications && challenges === 0) {
      finding.status = 'verified';
    } else if (passed === verifications && challenges > 0) {
      finding.status = 'stress-tested';
    } else if (passed < verifications) {
      finding.status = 'disputed';
    }
    
    const allChallenges = finding.verifications.flatMap(v => v.newChallenges || []);
    const responded = allChallenges.filter(c => c.response).length;
    const accepted = allChallenges.filter(c => c.response?.accepted).length;
    finding.challengeAcceptanceRate = responded > 0 ? accepted / responded : 0;
  }
}

export async function saveBenchmark(
  config: BenchmarkConfig,
  agentName: string
): Promise<void> {
  const dir = path.join(VERIFICATION_DIR, 'benchmarks');
  await fs.mkdir(dir, { recursive: true });
  const filename = `${config.id}-${agentName}.json`;
  const filepath = path.join(dir, filename);
  await fs.writeFile(filepath, JSON.stringify(config, null, 2));
}

export async function loadBenchmark(
  benchmarkId: string
): Promise<BenchmarkConfig | null> {
  try {
    const dir = path.join(VERIFICATION_DIR, 'benchmarks');
    const files = await fs.readdir(dir);
    const match = files.find(f => f.startsWith(benchmarkId));
    if (!match) return null;
    const filepath = path.join(dir, match);
    const content = await fs.readFile(filepath, 'utf-8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

export async function saveVerification(
  result: VerificationResult,
  agentName: string
): Promise<void> {
  const dir = path.join(VERIFICATION_DIR, 'results');
  await fs.mkdir(dir, { recursive: true });
  const timestamp = Date.now();
  const filename = `verification-${result.benchmarkId}-${result.agentId}-${timestamp}.json`;
  const filepath = path.join(dir, filename);
  await fs.writeFile(filepath, JSON.stringify(result, null, 2));
}

export async function saveChallenge(
  challenge: ChallengeCase
): Promise<void> {
  const dir = path.join(VERIFICATION_DIR, 'challenges');
  await fs.mkdir(dir, { recursive: true });
  const filename = `challenge-${challenge.id}-${challenge.submittedBy}.json`;
  const filepath = path.join(dir, filename);
  await fs.writeFile(filepath, JSON.stringify(challenge, null, 2));
}
