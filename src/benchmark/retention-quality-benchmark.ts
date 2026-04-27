/**
 * Retention Quality Benchmark (v24d S82)
 * 
 * Measures whether retention strategies keep important messages.
 * Uses synthetic ground truth: messages marked as "will be needed later".
 * 
 * Key insight: Cache theory measures against OPT (optimal with future knowledge).
 * We can't predict the future, but we CAN synthesize it for benchmarking.
 */

export interface SyntheticMessage {
  id: string;
  content: string;
  tokenCount: number;
  timestamp: number;
  /**
   * Ground truth: Will this message be referenced/reused in the future?
   * This is the oracle that tells us if we kept the "right" things.
   */
  willBeNeededLater: boolean;
  /**
   * How many times will it be needed (for importance weighting)
   */
  futureAccessCount: number;
  /**
   * When will it be needed (for temporal locality testing)
   */
  nextAccessTime: number;
}

export interface RetentionStrategy {
  name: string;
  description: string;
  /**
   * Select which messages to keep given a token budget.
   * Returns the IDs of messages that should survive pruning.
   */
  selectMessages(
    messages: SyntheticMessage[],
    tokenBudget: number,
    context?: any
  ): string[];
}

export interface RetentionBenchmarkResult {
  strategyName: string;
  tokenBudget: number;
  messagesKept: number;
  tokensUsed: number;
  // Ground truth metrics
  truePositives: number;  // Kept AND needed later
  falsePositives: number; // Kept but NOT needed later
  falseNegatives: number; // NOT kept but WAS needed later
  trueNegatives: number;  // NOT kept and NOT needed later
  // Derived metrics
  precision: number;     // TP / (TP + FP)
  recall: number;        // TP / (TP + FN)
  f1Score: number;       // 2 * (precision * recall) / (precision + recall)
  tokenEfficiency: number; // Important messages kept / tokens used
  survivalRate: number;  // % of important messages that survived
}

export interface BenchmarkScenario {
  name: string;
  description: string;
  messages: SyntheticMessage[];
  tokenBudget: number;
  expectedSurvivalRate?: number;
}

/**
 * Retention Quality Benchmark
 * 
 * Runs retention strategies against synthetic sessions with ground truth.
 */
export class RetentionQualityBenchmark {
  private strategies: RetentionStrategy[] = [];
  private results: Map<string, RetentionBenchmarkResult[]> = new Map();

  registerStrategy(strategy: RetentionStrategy): void {
    this.strategies.push(strategy);
  }

  /**
   * Generate a synthetic session with temporal access patterns.
   * 
   * Pattern: Some messages will be accessed repeatedly (hot),
   * some once and then never (cold), some referenced after long gaps.
   */
  generateSyntheticSession(config: {
    messageCount: number;
    hotMessageRatio: number;      // % of messages that get repeated access
    temporalLocality: number;       // 0-1, how clustered are accesses
    avgTokenCount: number;
    tokenVariance: number;
    sessionDuration: number;      // Time span in ms
  }): SyntheticMessage[] {
    const messages: SyntheticMessage[] = [];
    const now = Date.now();
    const hotCount = Math.floor(config.messageCount * config.hotMessageRatio);
    const hotIndices = new Set<number>();
    
    // Mark which messages will be "hot"
    while (hotIndices.size < hotCount) {
      hotIndices.add(Math.floor(Math.random() * config.messageCount));
    }

    for (let i = 0; i < config.messageCount; i++) {
      const isHot = hotIndices.has(i);
      const tokenCount = config.avgTokenCount + 
        (Math.random() - 0.5) * 2 * config.tokenVariance;
      const timestamp = now + (i / config.messageCount) * config.sessionDuration;
      
      messages.push({
        id: `msg_${i}`,
        content: `Message content ${i}: ${isHot ? '[IMPORTANT]' : '[routine]'}`,
        tokenCount: Math.max(10, Math.floor(tokenCount)),
        timestamp,
        willBeNeededLater: isHot,
        futureAccessCount: isHot ? 3 + Math.floor(Math.random() * 5) : 0,
        nextAccessTime: isHot ? timestamp + (0.5 + Math.random() * 0.5) * config.sessionDuration : 0,
      });
    }

    return messages;
  }

  /**
   * Run all registered strategies against a scenario.
   */
  runScenario(scenario: BenchmarkScenario): Map<string, RetentionBenchmarkResult> {
    const scenarioResults = new Map<string, RetentionBenchmarkResult>();
    const importantMessages = scenario.messages.filter(m => m.willBeNeededLater);
    const totalImportant = importantMessages.length;
    const totalUnimportant = scenario.messages.length - totalImportant;

    for (const strategy of this.strategies) {
      const keptIds = strategy.selectMessages(scenario.messages, scenario.tokenBudget);
      const keptSet = new Set(keptIds);
      
      let tp = 0, fp = 0, fn = 0, tn = 0;
      let tokensUsed = 0;

      for (const msg of scenario.messages) {
        const isKept = keptSet.has(msg.id);
        const isImportant = msg.willBeNeededLater;
        
        if (isKept) tokensUsed += msg.tokenCount;
        
        if (isKept && isImportant) tp++;
        else if (isKept && !isImportant) fp++;
        else if (!isKept && isImportant) fn++;
        else tn++;
      }

      const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
      const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
      const f1 = precision + recall > 0 ? 2 * (precision * recall) / (precision + recall) : 0;
      
      const result: RetentionBenchmarkResult = {
        strategyName: strategy.name,
        tokenBudget: scenario.tokenBudget,
        messagesKept: tp + fp,
        tokensUsed,
        truePositives: tp,
        falsePositives: fp,
        falseNegatives: fn,
        trueNegatives: tn,
        precision,
        recall,
        f1Score: f1,
        tokenEfficiency: tokensUsed > 0 ? tp / tokensUsed : 0,
        survivalRate: totalImportant > 0 ? tp / totalImportant : 0,
      };

      scenarioResults.set(strategy.name, result);
      
      // Store for aggregation
      if (!this.results.has(scenario.name)) {
        this.results.set(scenario.name, []);
      }
      this.results.get(scenario.name)!.push(result);
    }

    return scenarioResults;
  }

  /**
   * Compare strategies and find the winner for a scenario.
   */
  compareStrategies(scenarioResults: Map<string, RetentionBenchmarkResult>): {
    byPrecision: string;
    byRecall: string;
    byF1: string;
    byTokenEfficiency: string;
    bySurvivalRate: string;
  } {
    const results = Array.from(scenarioResults.entries());
    
    return {
      byPrecision: results.sort((a, b) => b[1].precision - a[1].precision)[0][0],
      byRecall: results.sort((a, b) => b[1].recall - a[1].recall)[0][0],
      byF1: results.sort((a, b) => b[1].f1Score - a[1].f1Score)[0][0],
      byTokenEfficiency: results.sort((a, b) => b[1].tokenEfficiency - a[1].tokenEfficiency)[0][0],
      bySurvivalRate: results.sort((a, b) => b[1].survivalRate - a[1].survivalRate)[0][0],
    };
  }

  /**
   * Get aggregate statistics across all scenarios.
   */
  getAggregateStats(): Map<string, {
    avgPrecision: number;
    avgRecall: number;
    avgF1: number;
    avgTokenEfficiency: number;
    avgSurvivalRate: number;
  }> {
    const stats = new Map<string, {
      avgPrecision: number;
      avgRecall: number;
      avgF1: number;
      avgTokenEfficiency: number;
      avgSurvivalRate: number;
    }>();

    // Group by strategy
    const byStrategy = new Map<string, RetentionBenchmarkResult[]>();
    for (const [, results] of this.results) {
      for (const result of results) {
        if (!byStrategy.has(result.strategyName)) {
          byStrategy.set(result.strategyName, []);
        }
        byStrategy.get(result.strategyName)!.push(result);
      }
    }

    for (const [strategy, results] of byStrategy) {
      const avg = (vals: number[]) => vals.reduce((a, b) => a + b, 0) / vals.length;
      stats.set(strategy, {
        avgPrecision: avg(results.map(r => r.precision)),
        avgRecall: avg(results.map(r => r.recall)),
        avgF1: avg(results.map(r => r.f1Score)),
        avgTokenEfficiency: avg(results.map(r => r.tokenEfficiency)),
        avgSurvivalRate: avg(results.map(r => r.survivalRate)),
      });
    }

    return stats;
  }
}

/**
 * Baseline Strategies for Comparison
 */

/**
 * Recency-only strategy (FIFO/LRU equivalent)
 * Keeps newest messages within token budget.
 */
export const RecencyOnlyStrategy: RetentionStrategy = {
  name: "recency-only",
  description: "Keep newest messages first (baseline LRU/FIFO)",
  selectMessages(messages: SyntheticMessage[], tokenBudget: number): string[] {
    // Sort by timestamp descending (newest first)
    const sorted = [...messages].sort((a, b) => b.timestamp - a.timestamp);
    const kept: string[] = [];
    let tokensUsed = 0;
    
    for (const msg of sorted) {
      if (tokensUsed + msg.tokenCount <= tokenBudget) {
        kept.push(msg.id);
        tokensUsed += msg.tokenCount;
      } else {
        break;
      }
    }
    
    return kept;
  },
};

/**
 * Random strategy (sanity check baseline)
 */
export const RandomStrategy: RetentionStrategy = {
  name: "random",
  description: "Random selection within token budget",
  selectMessages(messages: SyntheticMessage[], tokenBudget: number): string[] {
    const shuffled = [...messages].sort(() => Math.random() - 0.5);
    const kept: string[] = [];
    let tokensUsed = 0;
    
    for (const msg of shuffled) {
      if (tokensUsed + msg.tokenCount <= tokenBudget) {
        kept.push(msg.id);
        tokensUsed += msg.tokenCount;
      }
    }
    
    return kept;
  },
};

/**
 * Oracle strategy (cheating - uses ground truth)
 * This is the theoretical upper bound. Any real strategy should be compared against this.
 */
export const OracleStrategy: RetentionStrategy = {
  name: "oracle",
  description: "Perfect future knowledge (upper bound reference)",
  selectMessages(messages: SyntheticMessage[], tokenBudget: number): string[] {
    // Sort by importance: future access count descending, then by next access time
    const sorted = [...messages].sort((a, b) => {
      if (a.futureAccessCount !== b.futureAccessCount) {
        return b.futureAccessCount - a.futureAccessCount;
      }
      return a.nextAccessTime - b.nextAccessTime;
    });
    
    const kept: string[] = [];
    let tokensUsed = 0;
    
    for (const msg of sorted) {
      if (tokensUsed + msg.tokenCount <= tokenBudget) {
        kept.push(msg.id);
        tokensUsed += msg.tokenCount;
      } else {
        break;
      }
    }
    
    return kept;
  },
};

/**
 * Token-size strategy (smallest first)
 * Maximizes message count but may miss important large messages.
 */
export const SmallestFirstStrategy: RetentionStrategy = {
  name: "smallest-first",
  description: "Keep smallest messages to maximize count",
  selectMessages(messages: SyntheticMessage[], tokenBudget: number): string[] {
    const sorted = [...messages].sort((a, b) => a.tokenCount - b.tokenCount);
    const kept: string[] = [];
    let tokensUsed = 0;
    
    for (const msg of sorted) {
      if (tokensUsed + msg.tokenCount <= tokenBudget) {
        kept.push(msg.id);
        tokensUsed += msg.tokenCount;
      }
    }
    
    return kept;
  },
};
