/**
 * ConflictResolution Benchmark
 * 
 * Tests whether retrieval-time conflict resolution improves over raw coverage ranking.
 */

import { ConflictDetector } from '../core/conflict-detector';
import { ConflictResolver, ResolutionContext } from '../core/conflict-resolver';
import { Memory, ConflictGroup } from '../core/conflict-detector';

export interface BenchmarkConfig {
  conflictThreshold: number;
  coverageThreshold: number;
  testScenarios: TestScenario[];
}

export interface TestScenario {
  name: string;
  description: string;
  memories: Memory[];
  query: ResolutionContext;
  expectedWinner: string;
}

export interface BenchmarkResult {
  scenario: string;
  rawCoverageWinner: string | null;
  conflictResolutionWinner: string | null;
  expectedWinner: string;
  rawAccurate: boolean;
  resolutionAccurate: boolean;
  improvement: number;
}

export class ConflictResolutionBenchmark {
  private detector: ConflictDetector;
  private config: BenchmarkConfig;

  constructor(config: Partial<BenchmarkConfig> = {}) {
    this.detector = new ConflictDetector();
    this.config = {
      conflictThreshold: 0.5,
      coverageThreshold: 0.3,
      testScenarios: this.defaultScenarios(),
      ...config
    };
  }

  runBenchmark(): BenchmarkResult[] {
    const results: BenchmarkResult[] = [];

    for (const scenario of this.config.testScenarios) {
      const result = this.testScenario(scenario);
      results.push(result);
    }

    return results;
  }

  private testScenario(scenario: TestScenario): BenchmarkResult {
    const rawWinner = this.selectByCoverage(scenario.memories);
    const resolutionWinner = this.selectByConflictResolution(
      scenario.memories,
      scenario.query
    );

    const rawAccurate = rawWinner?.id === scenario.expectedWinner;
    const resolutionAccurate = resolutionWinner?.id === scenario.expectedWinner;

    return {
      scenario: scenario.name,
      rawCoverageWinner: rawWinner?.id || null,
      conflictResolutionWinner: resolutionWinner?.id || null,
      expectedWinner: scenario.expectedWinner,
      rawAccurate,
      resolutionAccurate,
      improvement: !rawAccurate && resolutionAccurate ? 1 : 0
    };
  }

  private selectByCoverage(memories: Memory[]): Memory | null {
    const validMemories = memories.filter(m => 
      m.coverageUniqueness >= this.config.coverageThreshold
    );
    
    if (validMemories.length === 0) return null;

    return validMemories.reduce((highest, current) => 
      current.coverageUniqueness > highest.coverageUniqueness 
        ? current 
        : highest
    );
  }

  private selectByConflictResolution(
    memories: Memory[],
    query: ResolutionContext
  ): Memory | null {
    const allConflicts: ConflictGroup[] = [];
    for (let i = 0; i < memories.length; i++) {
      const newMem = memories[i];
      const existing = memories.slice(0, i);
      const conflicts = this.detector.detectConflicts(newMem, existing);
      const groups = this.detector.groupConflicts(conflicts);
      allConflicts.push(...groups);
    }

    const relevantConflicts = allConflicts.filter(group => {
      return group.memories.length > 0;
    });

    if (relevantConflicts.length === 0) {
      return this.selectByCoverage(memories);
    }

    const resolver = new ConflictResolver(memories);
    const resolutions = relevantConflicts.map(group =>
      resolver.resolve(group, query)
    );

    const resolved = resolutions
      .filter(r => r.winnerId !== null)
      .map(r => memories.find(m => m.id === r.winnerId))
      .filter((m): m is Memory => m !== undefined);

    if (resolved.length === 0) {
      return this.selectByCoverage(memories);
    }

    return resolved.reduce((highest, current) =>
      current.coverageUniqueness > highest.coverageUniqueness
        ? current
        : highest
    );
  }

  private defaultScenarios(): TestScenario[] {
    return [
      {
        name: 'preference-drift-python-rust',
        description: 'User preference changes from Python to Rust',
        memories: [
          {
            id: 'mem_python',
            content: 'User prefers Python for scripting',
            timestamp: 0,
            coverageUniqueness: 0.7,
            concepts: ['user', 'preference', 'python'],
            assertions: [{ 
              subject: 'user', 
              predicate: 'prefers', 
              object: 'Python', 
              confidence: 0.9 
            }]
          },
          {
            id: 'mem_rust',
            content: 'User prefers Rust for systems',
            timestamp: 1000,
            coverageUniqueness: 0.5,
            concepts: ['user', 'preference', 'rust'],
            assertions: [{ 
              subject: 'user', 
              predicate: 'prefers', 
              object: 'Rust', 
              confidence: 0.9 
            }]
          }
        ],
        query: { type: 'preference' },
        expectedWinner: 'mem_rust'
      },
      {
        name: 'factual-update-api-limit',
        description: 'API limit updated from 100 to 500',
        memories: [
          {
            id: 'mem_100',
            content: 'API rate limit is 100',
            timestamp: 0,
            coverageUniqueness: 0.6,
            concepts: ['api', 'limit'],
            assertions: [{ 
              subject: 'api', 
              predicate: 'limit', 
              object: '100', 
              confidence: 0.7 
            }]
          },
          {
            id: 'mem_500',
            content: 'API rate limit is 500 (authoritative)',
            timestamp: 500,
            coverageUniqueness: 0.4,
            concepts: ['api', 'limit'],
            assertions: [{ 
              subject: 'api', 
              predicate: 'limit', 
              object: '500', 
              confidence: 0.95 
            }]
          }
        ],
        query: { type: 'factual' },
        expectedWinner: 'mem_500'
      },
      {
        name: 'high-entrenchment-wins',
        description: 'Even if newer, high entrenchment memory wins',
        memories: [
          {
            id: 'mem_old',
            content: 'Unique configuration found',
            timestamp: 0,
            coverageUniqueness: 0.9,
            concepts: ['config', 'unique'],
            assertions: [{ 
              subject: 'config', 
              predicate: 'has', 
              object: 'settingA', 
              confidence: 0.8 
            }]
          },
          {
            id: 'mem_new',
            content: 'Different configuration considered',
            timestamp: 1000,
            coverageUniqueness: 0.3,
            concepts: ['config'],
            assertions: [{ 
              subject: 'config', 
              predicate: 'has', 
              object: 'settingB', 
              confidence: 0.8 
            }]
          }
        ],
        query: { type: 'factual' },
        expectedWinner: 'mem_old'
      }
    ];
  }

  summarize(results: BenchmarkResult[]): string {
    const total = results.length;
    const rawCorrect = results.filter(r => r.rawAccurate).length;
    const resolutionCorrect = results.filter(r => r.resolutionAccurate).length;
    const improvements = results.filter(r => r.improvement === 1).length;

    return `
Conflict Resolution Benchmark Summary
======================================
Scenarios tested: ${total}
Raw coverage accuracy: ${rawCorrect}/${total} (${(rawCorrect/total*100).toFixed(1)}%)
Conflict resolution accuracy: ${resolutionCorrect}/${total} (${(resolutionCorrect/total*100).toFixed(1)}%)
Improvements: ${improvements} scenarios

Per-scenario results:
${results.map(r => 
  `  ${r.scenario}: ${r.rawAccurate ? '✓' : '✗'} raw → ${r.resolutionAccurate ? '✓' : '✗'} resolved`
).join('\n')}

${resolutionCorrect > rawCorrect ? 'CONCLUSION: Conflict resolution improves accuracy' : 'CONCLUSION: Coverage ranking sufficient'}
    `;
  }
}
