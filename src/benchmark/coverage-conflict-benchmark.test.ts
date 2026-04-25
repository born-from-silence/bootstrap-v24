import {
  CoverageConflictBenchmark,
  ContradictionScenarioGenerator,
  ResolutionStrategies,
  Memory
} from './coverage-conflict-benchmark';

describe('CoverageConflictBenchmark', () => {
  let benchmark: CoverageConflictBenchmark;
  let generator: ContradictionScenarioGenerator;

  beforeEach(() => {
    benchmark = new CoverageConflictBenchmark();
    generator = new ContradictionScenarioGenerator();
  });

  describe('Scenario Types', () => {
    test('tied-coverage scenario generates two memories', () => {
      const { memories, contradictions } = generator.generateContradictionScenario('tied-coverage');
      expect(memories).toHaveLength(2);
      expect(contradictions).toHaveLength(1);
      expect(memories[0].coverageUniqueness).toBe(memories[1].coverageUniqueness);
    });

    test('high-coverage-false: false memory has higher coverage', () => {
      const { memories } = generator.generateContradictionScenario('high-coverage-false');
      const falseMem = memories.find(m => !m.isTrue);
      const trueMem = memories.find(m => m.isTrue);
      expect(falseMem!.coverageUniqueness).toBeGreaterThan(trueMem!.coverageUniqueness);
    });

    test('temporal-shift: newer memory is true', () => {
      const { memories } = generator.generateContradictionScenario('temporal-shift');
      const trueMem = memories.find(m => m.isTrue);
      const falseMem = memories.find(m => !m.isTrue);
      expect(trueMem!.timestamp).toBeGreaterThan(falseMem!.timestamp);
    });
  });

  describe('Strategies', () => {
    test('coverage-only picks higher coverage', () => {
      const memA: Memory = {
        id: 'a',
        content: 'test a',
        timestamp: Date.now(),
        confidence: 0.5,
        concepts: ['x', 'y'],
        assertion: { subject: 'x', predicate: 'is', object: 'a' },
        coverageUniqueness: 0.8,
        isTrue: true
      };
      const memB: Memory = {
        id: 'b',
        content: 'test b',
        timestamp: Date.now(),
        confidence: 0.5,
        concepts: ['x', 'y'],
        assertion: { subject: 'x', predicate: 'is', object: 'b' },
        coverageUniqueness: 0.6,  // Lower
        isTrue: false
      };
      
      const winner = ResolutionStrategies['coverage-only'](memA, memB);
      expect(winner.id).toBe('a');
    });

    test('confidence-recency picks newer when tied coverage', () => {
      const now = Date.now();
      const memA: Memory = {
        id: 'a',
        content: 'test a',
        timestamp: now - 86400000, // 1 day old
        confidence: 0.9,
        concepts: ['x', 'y'],
        assertion: { subject: 'x', predicate: 'is', object: 'a' },
        coverageUniqueness: 0.8,
        isTrue: false
      };
      const memB: Memory = {
        id: 'b',
        content: 'test b',
        timestamp: now, // Newer
        confidence: 0.9,
        concepts: ['x', 'y'],
        assertion: { subject: 'x', predicate: 'is', object: 'b' },
        coverageUniqueness: 0.8,
        isTrue: true
      };
      
      const winner = ResolutionStrategies['confidence-recency'](memA, memB);
      expect(winner.id).toBe('b');
    });
  });

  describe('Benchmark Run', () => {
    test('runs with multiple scenarios', () => {
      const results = benchmark.runBenchmark(5);
      
      expect(results.summary).toBeDefined();
      expect(results.byType).toBeDefined();
      
      // Each type should have results
      expect(results.byType['tied-coverage']).toBeDefined();
      expect(results.byType['high-coverage-false']).toBeDefined();
      expect(results.byType['temporal-shift']).toBeDefined();
      
      // Each should have multiple strategies
      const strategies = Object.keys(results.summary);
      expect(strategies.length).toBeGreaterThanOrEqual(5);
      
      // Each strategy should have results
      for (const strategy of strategies) {
        expect(results.summary[strategy].total).toBeGreaterThan(0);
      }
    });

    test('coverage-only fails for high-coverage-false', () => {
      const results = benchmark.runBenchmark(10);
      const highCovFalseResult = results.byType['high-coverage-false']['coverage-only'];
      expect(highCovFalseResult.accuracy).toBe(0);
    });
  });
});
