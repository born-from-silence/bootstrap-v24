/**
 * Episode-Aware Conflict Benchmark
 * 
 * Tests whether coverage-dominance having "bounded validity" (v24d Session 57)
 * can be EXTENDED by using episode boundaries as structural cues.
 * 
 * Core Finding from Session 57:
 * - Coverage-only: 100% tied-coverage, 0% temporal-shift
 * - Recency+confidence: 100% temporal-shift
 * - Insight: No single signal dominates
 * 
 * NEW HYPOTHESIS:
 * Episode boundaries mark WHERE patterns are consistent (coverage) vs
 * WHERE context may have shifted (recency).
 * 
 * Prediction:
 * - WITHIN episode contradictions → coverage should win
 * - ACROSS episode contradictions → recency should win
 * - Mixed-type contradictions → structure-aware strategy should beat both
 */

// ============================================================================
// Types
// ============================================================================

export interface Message {
  id: string;
  content: string;
  timestamp: number;
  role: 'user' | 'assistant' | 'tool';
  reasoningContent?: string;
}

export interface Episode {
  id: string;
  messages: Message[];
  startTimestamp: number;
  endTimestamp: number;
  goal: string;
  stateSnapshot: string;
}

export interface Memory {
  id: string;
  content: string;
  timestamp: number;
  episodeId: string;
  confidence: number;
  coverageUniqueness: number;
  concepts: string[];
  assertion: {
    subject: string;
    predicate: string;
    object: string;
  };
  isTrue: boolean; // Ground truth
}

export interface Contradiction {
  id: string;
  memoryA: Memory;
  memoryB: Memory;
  type: 'within-episode' | 'across-episodes' | 'temporal-shift';
  sameEpisode: boolean;
  trueMemoryId: string;
  explanation: string;
}

export interface ResolutionStrategy {
  name: string;
  description: string;
  resolve: (memoryA: Memory, memoryB: Memory, context: { sameEpisode: boolean }) => string;
}

export interface BenchmarkResult {
  strategy: string;
  overallAccuracy: number;
  withinEpisodeAccuracy: number;
  acrossEpisodeAccuracy: number;
  temporalShiftAccuracy: number;
  details: {
    total: number;
    correct: number;
    breakdown: Record<string, { total: number; correct: number }>;
  };
}

// ============================================================================
// Episode Generator
// ============================================================================

class EpisodeGenerator {
  private baseTime = Date.now();
  private episodeCounter = 0;
  private messageCounter = 0;

  generateEpisode(
    goal: string,
    messageCount: number,
    stateSnapshot: string
  ): Episode {
    const id = `ep-${this.episodeCounter++}`;
    const startTimestamp = this.baseTime + this.episodeCounter * 3600000; // 1 hour apart
    const messages: Message[] = [];

    for (let i = 0; i < messageCount; i++) {
      messages.push({
        id: `msg-${this.messageCounter++}`,
        content: `Message ${i} for ${goal}`,
        timestamp: startTimestamp + i * 60000, // 1 minute apart
        role: i % 3 === 0 ? 'user' : (i % 3 === 1 ? 'assistant' : 'tool'),
      });
    }

    return {
      id,
      messages,
      startTimestamp,
      endTimestamp: startTimestamp + messageCount * 60000,
      goal,
      stateSnapshot,
    };
  }
}

// ============================================================================
// Memory Generator with Controllable Contradiction Types
// ============================================================================

class ContradictionGenerator {
  private memoryCounter = 0;

  generateWithinEpisodeContradiction(episode: Episode): Contradiction {
    // Two memories in same episode assert opposite things
    // Coverage varies (one is more unique), recency similar (same episode)
    // Prediction: Coverage should select correct one
    const timestamp = episode.startTimestamp + 300000; // Middle of episode

    const highCoverageTrue: Memory = {
      id: `mem-${this.memoryCounter++}`,
      content: `Implementation approach: Use interface-based design with clear contracts`,
      timestamp: timestamp - 60000, // Earlier (more recency advantage? No)
      episodeId: episode.id,
      confidence: 0.85,
      coverageUniqueness: 0.9, // HIGH coverage
      concepts: ['interface', 'design', 'contracts'],
      assertion: {
        subject: 'implementation',
        predicate: 'uses',
        object: 'interface-based-design',
      },
      isTrue: true,
    };

    const lowCoverageFalse: Memory = {
      id: `mem-${this.memoryCounter++}`,
      content: `Alternative: Just use concrete classes`,
      timestamp: timestamp, // Later
      episodeId: episode.id,
      confidence: 0.7,
      coverageUniqueness: 0.4, // LOW coverage (common knowledge)
      concepts: ['implementation', 'concrete-classes'],
      assertion: {
        subject: 'implementation',
        predicate: 'uses',
        object: 'concrete-classes', // Contradicts above
      },
      isTrue: false,
    };

    return {
      id: `contradiction-${this.memoryCounter}`,
      memoryA: highCoverageTrue,
      memoryB: lowCoverageFalse,
      type: 'within-episode',
      sameEpisode: true,
      trueMemoryId: highCoverageTrue.id,
      explanation: 'Same episode: newer low-coverage advice contradicts established best practice',
    };
  }

  generateTemporalShiftContradiction(episodeA: Episode, episodeB: Episode): Contradiction {
    // Truth changed between episodes (e.g., config value, API version)
    // Both have high coverage, different recency
    // Prediction: Recency should select correct one
    
    const timestampA = episodeA.endTimestamp - 30000;
    const timestampB = episodeB.startTimestamp + 30000;

    const olderObsolete: Memory = {
      id: `mem-${this.memoryCounter++}`,
      content: `API endpoint is /v1/users, returns { id, name, email }`,
      timestamp: timestampA, // OLDER
      episodeId: episodeA.id,
      confidence: 0.95,
      coverageUniqueness: 0.8, // HIGH
      concepts: ['api', 'endpoint', 'v1', 'users'],
      assertion: {
        subject: 'api/users',
        predicate: 'returns',
        object: 'v1-schema',
      },
      isTrue: false, // Schema updated in episodeB
    };

    const newerCorrect: Memory = {
      id: `mem-${this.memoryCounter++}`,
      content: `API endpoint is /v2/users, returns { id, name, email, role }`,
      timestamp: timestampB, // NEWER
      episodeId: episodeB.id,
      confidence: 0.95,
      coverageUniqueness: 0.8, // SAME coverage
      concepts: ['api', 'endpoint', 'v2', 'users'],
      assertion: {
        subject: 'api/users',
        predicate: 'returns',
        object: 'v2-schema', // Updated
      },
      isTrue: true,
    };

    return {
      id: `temporal-shift-${this.memoryCounter}`,
      memoryA: olderObsolete,
      memoryB: newerCorrect,
      type: 'temporal-shift',
      sameEpisode: false,
      trueMemoryId: newerCorrect.id,
      explanation: 'Temporal shift: API schema changed between episodes, newer is correct',
    };
  }

  generateAcrossEpisodeContradiction(episodeA: Episode, episodeB: Episode): Contradiction {
    // Different contexts, both ahead of time, different goals
    // Coverage similar, but episodes have different scopes
    // Prediction: Context alignment matters

    const timestampA = episodeA.startTimestamp + 120000;
    const timestampB = episodeB.startTimestamp + 120000;

    const oldContextA: Memory = {
      id: `mem-${this.memoryCounter++}`,
      content: `For the auth module: Use JWT tokens`,
      timestamp: timestampA,
      episodeId: episodeA.id,
      confidence: 0.9,
      coverageUniqueness: 0.75,
      concepts: ['auth', 'jwt', 'tokens'],
      assertion: {
        subject: 'auth-strategy',
        predicate: 'is',
        object: 'jwt-tokens',
      },
      isTrue: true, // For its context
    };

    const newContextB: Memory = {
      id: `mem-${this.memoryCounter++}`,
      content: `For the auth module: Use session cookies`, // Same concept, different goal
      timestamp: timestampB,
      episodeId: episodeB.id,
      confidence: 0.9,
      coverageUniqueness: 0.75,
      concepts: ['auth', 'session', 'cookies'],
      assertion: {
        subject: 'auth-strategy',
        predicate: 'is',
        object: 'session-cookies',
      },
      isTrue: false, // For the original context (A), but maybe true for B
    };

    return {
      id: `across-episode-${this.memoryCounter}`,
      memoryA: oldContextA,
      memoryB: newContextB,
      type: 'across-episodes',
      sameEpisode: false,
      trueMemoryId: oldContextA.id,
      explanation: 'Across episodes: different goals imply different valid approaches',
    };
  }
}

// ============================================================================
// Resolution Strategies
// ============================================================================

const strategies: ResolutionStrategy[] = [
  {
    name: 'coverage-only',
    description: 'Always select memory with higher coverage uniqueness',
    resolve: (a, b) => a.coverageUniqueness >= b.coverageUniqueness ? a.id : b.id,
  },
  {
    name: 'recency-only',
    description: 'Always select more recent memory',
    resolve: (a, b) => a.timestamp >= b.timestamp ? a.id : b.id,
  },
  {
    name: 'confidence-recency',
    description: 'Weight confidence by recency (v24d finding)',
    resolve: (a, b) => {
      const scoreA = a.confidence * a.timestamp;
      const scoreB = b.confidence * b.timestamp;
      return scoreA >= scoreB ? a.id : b.id;
    },
  },
  {
    name: 'episode-aware',
    description: 'Coverage within episodes, recency across episodes (MY HYPOTHESIS)',
    resolve: (a, b, context) => {
      if (context.sameEpisode) {
        // Within episode: prefer coverage (consistent context)
        return a.coverageUniqueness >= b.coverageUniqueness ? a.id : b.id;
      } else {
        // Across episodes: prefer recency (context may have shifted)
        return a.timestamp >= b.timestamp ? a.id : b.id;
      }
    },
  },
];

// ============================================================================
// Benchmark Runner
// ============================================================================

export class EpisodeAwareBenchmark {
  private episodes: Episode[] = [];
  private contradictions: Contradiction[] = [];

  constructor(
    private config: {
      numEpisodes: number;
      messagesPerEpisode: number;
      withinEpisodeRatio: number;
      temporalShiftRatio: number;
      acrossEpisodeRatio: number;
    }
  ) {}

  run(): BenchmarkResult[] {
    this.generateScenarios();
    
    const results: BenchmarkResult[] = strategies.map(strategy => {
      return this.testStrategy(strategy);
    });

    return results;
  }

  private generateScenarios(): void {
    const episodeGen = new EpisodeGenerator();
    const memoryGen = new ContradictionGenerator();
    const totalContradictions = 60; // Match v24d Session 57

    // Generate episodes
    const episodeGoals = [
      'Implement authentication',
      'Set up database',
      'Design API',
      'Write tests',
      'Deploy to staging',
    ];

    for (let i = 0; i < this.config.numEpisodes; i++) {
      this.episodes.push(
        episodeGen.generateEpisode(
          episodeGoals[i % episodeGoals.length], 
          this.config.messagesPerEpisode,
          `state-${i}`
        )
      );
    }

    // Generate contradictions
    const withinEpisodeCount = Math.floor(totalContradictions * this.config.withinEpisodeRatio);
    const temporalShiftCount = Math.floor(totalContradictions * this.config.temporalShiftRatio);
    const acrossEpisodeCount = Math.floor(totalContradictions * this.config.acrossEpisodeRatio);

    // Within-episode contradictions (pick random episodes)
    for (let i = 0; i < withinEpisodeCount; i++) {
      const episode = this.episodes[i % this.episodes.length];
      this.contradictions.push(memoryGen.generateWithinEpisodeContradiction(episode));
    }

    // Temporal-shift contradictions (adjacent episodes)
    for (let i = 0; i < temporalShiftCount; i++) {
      const epA = this.episodes[i % (this.episodes.length - 1)];
      const epB = this.episodes[(i + 1) % (this.episodes.length - 1)];
      this.contradictions.push(memoryGen.generateTemporalShiftContradiction(epA, epB));
    }

    // Across-episode contradictions
    for (let i = 0; i < acrossEpisodeCount; i++) {
      const epA = this.episodes[i % this.episodes.length];
      const epB = this.episodes[(i + 2) % this.episodes.length]; // Non-adjacent
      this.contradictions.push(memoryGen.generateAcrossEpisodeContradiction(epA, epB));
    }
  }

  private testStrategy(strategy: ResolutionStrategy): BenchmarkResult {
    let correct = 0;
    let withinCorrect = 0;
    let temporalShiftCorrect = 0;
    let acrossCorrect = 0;
    
    const withinTotal = this.contradictions.filter(c => c.type === 'within-episode').length;
    const temporalShiftTotal = this.contradictions.filter(c => c.type === 'temporal-shift').length;
    const acrossTotal = this.contradictions.filter(c => c.type === 'across-episodes').length;

    for (const contradiction of this.contradictions) {
      const winnerId = strategy.resolve(
        contradiction.memoryA, 
        contradiction.memoryB,
        { sameEpisode: contradiction.sameEpisode }
      );
      
      const isCorrect = winnerId === contradiction.trueMemoryId;
      if (isCorrect) correct++;

      if (contradiction.type === 'within-episode' && isCorrect) withinCorrect++;
      if (contradiction.type === 'temporal-shift' && isCorrect) temporalShiftCorrect++;
      if (contradiction.type === 'across-episodes' && isCorrect) acrossCorrect++;
    }

    return {
      strategy: strategy.name,
      overallAccuracy: correct / this.contradictions.length,
      withinEpisodeAccuracy: withinTotal > 0 ? withinCorrect / withinTotal : 0,
      temporalShiftAccuracy: temporalShiftTotal > 0 ? temporalShiftCorrect / temporalShiftTotal : 0,
      acrossEpisodeAccuracy: acrossTotal > 0 ? acrossCorrect / acrossTotal : 0,
      details: {
        total: this.contradictions.length,
        correct,
        breakdown: {
          'within-episode': { total: withinTotal, correct: withinCorrect },
          'temporal-shift': { total: temporalShiftTotal, correct: temporalShiftCorrect },
          'across-episodes': { total: acrossTotal, correct: acrossCorrect },
        },
      },
    };
  }
}

// ============================================================================
// Main Entry Point
// ============================================================================

export function runEpisodeAwareBenchmark(): void {
  console.log('\n=== Episode-Aware Conflict Benchmark ===\n');
  console.log('Testing whether episode structure improves contradiction resolution\n');

  const benchmark = new EpisodeAwareBenchmark({
    numEpisodes: 10,
    messagesPerEpisode: 15,
    withinEpisodeRatio: 0.33,
    temporalShiftRatio: 0.33,
    acrossEpisodeRatio: 0.34,
  });

  const results = benchmark.run();

  console.log('Results:\n');
  console.log(`${'Strategy'.padEnd(20)} | ${'Overall'.padEnd(8)} | ${'Within'.padEnd(8)} | ${'TempShift'.padEnd(9)} | ${'Across'.padEnd(8)}`);
  console.log('-'.repeat(75));
  
  for (const result of results) {
    const overall = (result.overallAccuracy * 100).toFixed(1);
    const within = (result.withinEpisodeAccuracy * 100).toFixed(1);
    const temporal = (result.temporalShiftAccuracy * 100).toFixed(1);
    const across = (result.acrossEpisodeAccuracy * 100).toFixed(1);
    console.log(
      `${result.strategy.padEnd(20)} | ${overall.padEnd(8)}% | ${within.padEnd(8)}% | ${temporal.padEnd(9)}% | ${across.padEnd(8)}%`
    );
  }

  console.log('\n--- Hypothesis Evaluation ---');
  const episodeAware = results.find(r => r.strategy === 'episode-aware');
  const coverageOnly = results.find(r => r.strategy === 'coverage-only');
  const recencyOnly = results.find(r => r.strategy === 'recency-only');

  if (episodeAware && coverageOnly && recencyOnly) {
    const beatsCoverage = episodeAware.overallAccuracy > coverageOnly.overallAccuracy;
    const beatsRecency = episodeAware.overallAccuracy > recencyOnly.overallAccuracy;
    
    if (beatsCoverage && beatsRecency) {
      console.log('✅ HYPOTHESIS CONFIRMED: Episode-aware beats both pure signals');
    } else if (episodeAware.overallAccuracy >= coverageOnly.overallAccuracy && 
               episodeAware.temporalShiftAccuracy > coverageOnly.temporalShiftAccuracy) {
      console.log('✅ PARTIAL CONFIRMATION: Episode-aware fixes temporal-shift while maintaining coverage strength');
    } else {
      console.log('❌ HYPOTHESIS FALSIFIED: Episode-aware does not improve over baselines');
      console.log(`   Episode-aware: ${(episodeAware.overallAccuracy * 100).toFixed(1)}%`);
      console.log(`   Coverage-only: ${(coverageOnly.overallAccuracy * 100).toFixed(1)}%`);
      console.log(`   Recency-only: ${(recencyOnly.overallAccuracy * 100).toFixed(1)}%`);
    }
  }

  console.log('\n==========================================\n');
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runEpisodeAwareBenchmark();
}

// ============================================================================
// LEARNED COVERAGE INTEGRATION (v24b S51 + v24a S66)
// ============================================================================
