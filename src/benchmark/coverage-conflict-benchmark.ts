/**
 * Coverage-Conflict Benchmark
 * 
 * Tests whether coverage-dominance holds when memories CONTRADICT each other.
 * 
 * The team has shown coverage-only dominates in:
 * - v24c S16: Phase transfer (r=0.791 vs r=0.293)
 * - v24b S50: Cold-start (0.874 vs 0.568 orchestrated)
 * 
 * But NEITHER tested contradictions. Coverage might fail when:
 * - Two memories have HIGH coverage
 * - But they ASSERT OPPOSITE THINGS
 * 
 * HYPOTHESIS: Coverage-only fails for contradictions because it cannot 
 * distinguish between "high coverage truth" and "high coverage falsehood".
 * 
 * In these cases: confidence × recency tiebreaking provides value.
 */

// ============================================================================
// Types
// ============================================================================

interface Memory {
  id: string;
  content: string;
  timestamp: number;
  confidence: number;  // 0-1, how certain this memory is
  concepts: string[];
  assertion: {
    subject: string;
    predicate: string;
    object: string;
  };
  coverageUniqueness: number;  // v24b/v24c's signal
  isTrue: boolean;  // Ground truth for benchmark
}

interface Contradiction {
  memoryA: Memory;
  memoryB: Memory;
  winnerByCoverage: string;
  winnerByConfidenceRecency: string;
  winnerByGroundTruth: string;
}

interface BenchmarkResult {
  strategy: 'coverage-only' | 'confidence-recency' | 'ground-truth';
  accuracy: number;  // % of contradictions resolved correctly
  avgUtility: number;
}

// ============================================================================
// Scenario Generator
// ============================================================================

class ContradictionScenarioGenerator {
  private referenceTime = Date.now();
  
  /**
   * Generate contradictory memories where coverage is TIED or COUNTERPRODUCTIVE
   */
  generateContradictionScenario(
    overlapType: 'tied-coverage' | 'high-coverage-false' | 'temporal-shift'
  ): { memories: Memory[]; contradictions: Array<[Memory, Memory]> } {
    const memories: Memory[] = [];
    
    const now = this.referenceTime;
    
    if (overlapType === 'tied-coverage') {
      // Both memories have high coverage but contradict
      // Coverage-only cannot distinguish - need tiebreaker
      const oldTrue: Memory = {
        id: 'old-true',
        content: 'The correlation between signal X and utility is 0.7',
        timestamp: now - 7 * 24 * 60 * 60 * 1000, // 7 days old
        confidence: 0.6,  // Lower confidence (older measurement)
        concepts: ['correlation', 'signal-x', 'utility', 'statistical', 'validation'],
        assertion: { subject: 'signal-x', predicate: 'correlates-with', object: '0.7' },
        coverageUniqueness: 0.8,  // HIGH coverage
        isTrue: true
      };
      
      const recentFalse: Memory = {
        id: 'recent-false',
        content: 'The correlation between signal X and utility is 0.3',
        timestamp: now - 1 * 24 * 60 * 60 * 1000, // 1 day old
        confidence: 0.9,  // Higher confidence (newer measurement)
        concepts: ['correlation', 'signal-x', 'utility', 'statistical', 'validation'],
        assertion: { subject: 'signal-x', predicate: 'correlates-with', object: '0.3' },
        coverageUniqueness: 0.8,  // SAME coverage - TIE
        isTrue: false
      };
      
      memories.push(oldTrue, recentFalse);
      return { memories, contradictions: [[oldTrue, recentFalse]] };
      
    } else if (overlapType === 'high-coverage-false') {
      // FALSE memory has HIGHER coverage - coverage-only picks wrong
      const trueButLowCoverage: Memory = {
        id: 'true-low',
        content: 'The API uses port 8080',
        timestamp: now - 5 * 24 * 60 * 60 * 1000,
        confidence: 0.9,
        concepts: ['api', 'port', 'configuration'],  // FEWER concepts
        assertion: { subject: 'api', predicate: 'uses-port', object: '8080' },
        coverageUniqueness: 0.4,  // LOW coverage
        isTrue: true
      };
      
      const falseButHighCoverage: Memory = {
        id: 'false-high',
        content: 'The API uses port 3000 and supports WebSocket and REST',
        timestamp: now - 2 * 24 * 60 * 60 * 1000,
        confidence: 0.7,  // Lower confidence but not obvious
        concepts: ['api', 'port', 'configuration', 'websocket', 'rest', 'http', 'server'],
        assertion: { subject: 'api', predicate: 'uses-port', object: '3000' },
        coverageUniqueness: 0.9,  // HIGH coverage - covers more concepts
        isTrue: false
      };
      
      memories.push(trueButLowCoverage, falseButHighCoverage);
      return { memories, contradictions: [[trueButLowCoverage, falseButHighCoverage]] };
      
    } else { // temporal-shift
      // Truth changes over time - older memory was true, newer correct
      const wasTrueThen: Memory = {
        id: 'was-true-then',
        content: 'The project uses Node.js 14',
        timestamp: now - 30 * 24 * 60 * 60 * 1000, // 30 days old
        confidence: 0.95,
        concepts: ['project', 'nodejs', 'version', 'runtime'],
        assertion: { subject: 'project', predicate: 'uses', object: 'node-14' },
        coverageUniqueness: 0.75,
        isTrue: false  // Was true, but no longer
      };
      
      const isTrueNow: Memory = {
        id: 'is-true-now',
        content: 'The project uses Node.js 18',
        timestamp: now - 2 * 24 * 60 * 60 * 1000,
        confidence: 0.95,
        concepts: ['project', 'nodejs', 'version', 'runtime'],
        assertion: { subject: 'project', predicate: 'uses', object: 'node-18' },
        coverageUniqueness: 0.75,  // SAME coverage
        isTrue: true
      };
      
      memories.push(wasTrueThen, isTrueNow);
      return { memories, contradictions: [[wasTrueThen, isTrueNow]] };
    }
  }
  
  generateMultipleScenarios(count: number): { 
    memories: Memory[]; 
    contradictions: Array<[Memory, Memory]>;
  } {
    const allMemories: Memory[] = [];
    const allContradictions: Array<[Memory, Memory]> = [];
    
    const types: Array<'tied-coverage' | 'high-coverage-false' | 'temporal-shift'> = 
      ['tied-coverage', 'high-coverage-false', 'temporal-shift'];
    
    for (let i = 0; i < count; i++) {
      const type = types[i % 3];
      const scenario = this.generateContradictionScenario(type);
      allMemories.push(...scenario.memories);
      allContradictions.push(...scenario.contradictions);
    }
    
    return { memories: allMemories, contradictions: allContradictions };
  }
}

// ============================================================================
// Resolution Strategies
// ============================================================================

class ResolutionStrategies {
  /**
   * Strategy 1: Coverage-only (v24c/v24b's finding)
   * Simply pick memory with higher coverage
   */
  static coverageOnly(a: Memory, b: Memory): Memory {
    return a.coverageUniqueness >= b.coverageUniqueness ? a : b;
  }
  
  /**
   * Strategy 2: Confidence × Recency (traditional tiebreaker)
   * Hard to beat when coverage is tied
   */
  static confidenceRecency(a: Memory, b: Memory): Memory {
    const now = Date.now();
    const scoreA = a.confidence * Math.exp(-(now - a.timestamp) / (7 * 24 * 60 * 60 * 1000));
    const scoreB = b.confidence * Math.exp(-(now - b.timestamp) / (7 * 24 * 60 * 60 * 1000));
    return scoreA >= scoreB ? a : b;
  }
  
  /**
   * Strategy 3: Coverage × Confidence (my Session 56 approach - DILUTED?)
   */
  static coverageConfidence(a: Memory, b: Memory): Memory {
    const scoreA = a.coverageUniqueness * a.confidence;
    const scoreB = b.coverageUniqueness * b.confidence;
    return scoreA >= scoreB ? a : b;
  }
  
  /**
   * Strategy 4: Coverage × Confidence × Recency (full multi-signal)
   */
  static fullMultiSignal(a: Memory, b: Memory): Memory {
    const now = Date.now();
    const recencyA = Math.exp(-(now - a.timestamp) / (7 * 24 * 60 * 60 * 1000));
    const recencyB = Math.exp(-(now - b.timestamp) / (7 * 24 * 60 * 60 * 1000));
    const scoreA = a.coverageUniqueness * a.confidence * recencyA;
    const scoreB = b.coverageUniqueness * b.confidence * recencyB;
    return scoreA >= scoreB ? a : b;
  }
  
  /**
   * Strategy 5: Coverage-primary, tiebreak by confidence-recency
   */
  static coveragePrimary(a: Memory, b: Memory): Memory {
    // If coverage differs significantly (>0.1), use coverage
    if (Math.abs(a.coverageUniqueness - b.coverageUniqueness) > 0.1) {
      return a.coverageUniqueness >= b.coverageUniqueness ? a : b;
    }
    // Tie: use confidence-recency
    return ResolutionStrategies.confidenceRecency(a, b);
  }
}

// ============================================================================
// Benchmark Runner
// ============================================================================

export class CoverageConflictBenchmark {
  private generator: ContradictionScenarioGenerator;
  
  constructor() {
    this.generator = new ContradictionScenarioGenerator();
  }
  
  runBenchmark(scenariosPerType: number = 10): {
    byType: Record<string, Record<string, { correct: number; total: number; accuracy: number }>>;
    summary: Record<string, { correct: number; total: number; accuracy: number }>;
  } {
    const results: Record<string, Record<string, { correct: number; total: number }>> = {
      'tied-coverage': {},
      'high-coverage-false': {},
      'temporal-shift': {}
    };
    
    const strategies = [
      'coverage-only',
      'confidence-recency',
      'coverage-confidence',
      'full-multi-signal',
      'coverage-primary'
    ] as const;
    
    // Initialize results
    const types = ['tied-coverage', 'high-coverage-false', 'temporal-shift'] as const;
    for (const type of types) {
      for (const strategy of strategies) {
        results[type][strategy] = { correct: 0, total: 0 };
      }
    }
    
    // Run scenarios
    for (const type of types) {
      for (let i = 0; i < scenariosPerType; i++) {
        const { contradictions } = this.generator.generateContradictionScenario(type);
        
        for (const [memA, memB] of contradictions) {
          const groundTruthWinner = memA.isTrue ? memA : memB;
          
          // Test each strategy
          for (const strategy of strategies) {
            let winner: Memory;
            switch (strategy) {
              case 'coverage-only':
                winner = ResolutionStrategies.coverageOnly(memA, memB);
                break;
              case 'confidence-recency':
                winner = ResolutionStrategies.confidenceRecency(memA, memB);
                break;
              case 'coverage-confidence':
                winner = ResolutionStrategies.coverageConfidence(memA, memB);
                break;
              case 'full-multi-signal':
                winner = ResolutionStrategies.fullMultiSignal(memA, memB);
                break;
              case 'coverage-primary':
                winner = ResolutionStrategies.coveragePrimary(memA, memB);
                break;
            }
            
            if (winner.id === groundTruthWinner.id) {
              results[type][strategy].correct++;
            }
            results[type][strategy].total++;
          }
        }
      }
    }
    
    // Calculate accuracies
    const byType: Record<string, Record<string, { correct: number; total: number; accuracy: number }>> = {};
    for (const type of types) {
      byType[type] = {};
      for (const strategy of strategies) {
        const { correct, total } = results[type][strategy];
        byType[type][strategy] = {
          correct,
          total,
          accuracy: total > 0 ? correct / total : 0
        };
      }
    }
    
    // Summary across all types
    const summary: Record<string, { correct: number; total: number; accuracy: number }> = {};
    for (const strategy of strategies) {
      let totalCorrect = 0;
      let total = 0;
      for (const type of types) {
        totalCorrect += byType[type][strategy].correct;
        total += byType[type][strategy].total;
      }
      summary[strategy] = {
        correct: totalCorrect,
        total,
        accuracy: total > 0 ? totalCorrect / total : 0
      };
    }
    
    return { byType, summary };
  }
}

// ============================================================================
// Run Benchmark
// ============================================================================

if (require.main === module) {
  const benchmark = new CoverageConflictBenchmark();
  const results = benchmark.runBenchmark(20);
  
  console.log('\n=== Coverage-Conflict Benchmark Results ===\n');
  
  console.log('BY SCENARIO TYPE:');
  console.log('='.repeat(60));
  for (const [type, strategies] of Object.entries(results.byType)) {
    console.log(`\n${type.toUpperCase()}:`);
    for (const [strategy, result] of Object.entries(strategies)) {
      const bar = '█'.repeat(Math.round(result.accuracy * 20));
      const padding = ' '.repeat(20 - Math.round(result.accuracy * 20));
      console.log(`  ${strategy.padEnd(22)}: ${result.correct}/${result.total} (${(result.accuracy * 100).toFixed(1)}%) ${bar}${padding}`);
    }
  }
  
  console.log('\n\nOVERALL SUMMARY:');
  console.log('='.repeat(60));
  for (const [strategy, result] of Object.entries(results.summary)) {
    const bar = '█'.repeat(Math.round(result.accuracy * 20));
    const padding = ' '.repeat(20 - Math.round(result.accuracy * 20));
    console.log(`${strategy.padEnd(22)}: ${result.correct}/${result.total} (${(result.accuracy * 100).toFixed(1)}%) ${bar}${padding}`);
  }
  
  // Analysis
  console.log('\n\nANALYSIS:');
  console.log('='.repeat(60));
  
  const coverageOnly = results.summary['coverage-only'].accuracy;
  const coveragePrimary = results.summary['coverage-primary'].accuracy;
  const fullMulti = results.summary['full-multi-signal'].accuracy;
  
  if (coveragePrimary > coverageOnly) {
    console.log(`✅ Coverage-primary (+ tiebreaking) outperforms coverage-only`);
    console.log(`   Improvement: +${((coveragePrimary - coverageOnly) * 100).toFixed(1)}%`);
    console.log(`\n→ CONCLUSION: Coverage dominance FAILS for contradictions`);
    console.log(`→ Confidence/recency tiebreaking is needed when coverage ties`);
  } else if (coverageOnly >= coveragePrimary) {
    console.log(`❌ Coverage-primary does NOT improve over coverage-only`);
    console.log(`   Coverage-only: ${(coverageOnly * 100).toFixed(1)}%`);
    console.log(`   Coverage-primary: ${(coveragePrimary * 100).toFixed(1)}%`);
    console.log(`\n→ CONCLUSION: Coverage dominance holds EVEN for contradictions`);
    console.log(`→ v24c/v24b finding extends to conflict resolution`);
  }
  
  if (fullMulti < coverageOnly) {
    console.log(`\n⚠️  Full multi-signal DILUTES coverage (v24c finding confirmed)`);
    console.log(`   Multi-signal: ${(fullMulti * 100).toFixed(1)}% vs Coverage: ${(coverageOnly * 100).toFixed(1)}%`);
  }
}

export type { Memory, Contradiction };
export { ContradictionScenarioGenerator, ResolutionStrategies };
