import { AdaptiveSaliencyStrategy } from "../strategies/adaptive-saliency";
import type { SessionState } from "../refactoring";

interface AdaptiveWeights {
  goalMatch: number;
  insightContent: number;
  tagOverlap: number;
  recency: number;
  [key: string]: number;
}

interface ComparisonResult {
  rounds: number;
  initialWeights: AdaptiveWeights;
  finalWeights: AdaptiveWeights;
  weightChanges: { factor: string; change: number }[];
  finalAccuracy: Record<string, number>;
  utilizationRate: number;
}

interface TaskRound {
  round: number;
  query: string;
  tags: string[];
  content: string;
  shouldUse: boolean;
}

const TEST_ROUNDS: TaskRound[] = [
  { round: 1, query: "analyze memory findings", tags: ["analysis"], content: "Finding: memory buffer overflow discovered", shouldUse: true },
  { round: 2, query: "hypothesis review", tags: ["hypothesis"], content: "Conclusion: hypothesis confirmed by result", shouldUse: true },
  { round: 3, query: "test basic functionality", tags: ["test"], content: "Test passed successfully", shouldUse: false },
  { round: 4, query: "debug memory overflow", tags: ["debug", "memory"], content: "Memory overflow error found at line 42", shouldUse: true },
  { round: 5, query: "fix session storage", tags: ["storage"], content: "Storage configuration issue resolved", shouldUse: false },
  { round: 6, query: "optimize memory usage", tags: ["memory", "optimize"], content: "Optimization reduced memory usage by 50%", shouldUse: true },
];

export class AdaptiveComparisonBenchmark {
  async runComparison(rounds: TaskRound[] = TEST_ROUNDS): Promise<ComparisonResult> {
    const strategy = new AdaptiveSaliencyStrategy();
    await strategy.cleanup();

    const initialMetrics = strategy.getMetrics();
    const initialWeights: AdaptiveWeights = { ...initialMetrics.currentWeights };
    let utilizationCount = 0;
    let retrievalCount = 0;

    for (const round of rounds) {
      await strategy.setTaskContext(round.query, round.tags);

      const session: SessionState = {
        sessionId: Date.now() + round.round,
        timestamp: Date.now(),
        updatedCallers: ["benchmark"],
        files: [{
          path: `task-${round.round}.md`,
          content: round.content,
        }],
      };

      await strategy.store(session);
      await strategy.retrieve(round.query);
      retrievalCount++;

      await strategy.reportApplied(round.shouldUse);
      if (round.shouldUse) utilizationCount++;
    }

    const finalMetrics = strategy.getMetrics();
    const finalWeights: AdaptiveWeights = { ...finalMetrics.currentWeights };

    const weightChanges: { factor: string; change: number }[] = [
      { factor: "goalMatch", change: finalWeights.goalMatch - initialWeights.goalMatch },
      { factor: "insightContent", change: finalWeights.insightContent - initialWeights.insightContent },
      { factor: "tagOverlap", change: finalWeights.tagOverlap - initialWeights.tagOverlap },
      { factor: "recency", change: finalWeights.recency - initialWeights.recency },
    ];

    const result: ComparisonResult = {
      rounds: rounds.length,
      initialWeights,
      finalWeights,
      weightChanges,
      finalAccuracy: Object.fromEntries(
        Object.entries(finalMetrics.perFactorAccuracy).map(([k, v]) => [k, v.accuracy])
      ),
      utilizationRate: retrievalCount > 0 ? utilizationCount / retrievalCount : 0,
    };

    return result;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const benchmark = new AdaptiveComparisonBenchmark();
  benchmark.runComparison().catch(console.error);
}
