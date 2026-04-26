/**
 * Reality-Check Benchmark (S59)
 *
 * Measures whether saliency-based retention actually improves reasoning completion.
 *
 * The Question: Does unified multi-signal scoring show ≥15% better completion
 * than simple recency-based retention?
 *
 * The Approach:
 * 1. Generate synthetic reasoning chains with dependencies
 * 2. Inject noise messages
 * 3. Apply different pruning strategies with token budgets
 * 4. Measure which strategies preserve reasoning capability
 *
 * Hypothesis: Saliency-based retention improves critical information survival,
 * enabling higher reasoning completion rates under token pressure.
 *
 * If Not: Document specific failure modes where saliency doesn't help.
 */

import { 
  createRealityCheckScenarios, 
  evaluateChainSurvival,
  type ReasoningChain,
  type ChainLink 
} from './tradeoff-reality-bridge.js';

export interface ReasoningLink extends ChainLink {
  timestamp: number;  // For recency sorting
  reasoningStep: number;
  dependencies: string[];
  isNoise: boolean;
  saliencyScore: number;  // Calculated by strategy
  contentType: 'prerequisite' | 'insight' | 'decision' | 'acknowledgment' | 'noise';
}

export interface ReasoningChainV2 {
  id: string;
  name: string;
  description: string;
  links: ReasoningLink[];
  totalTokens: number;
  criticalPath: string[];  // IDs that must be retained for completion
  noiseRatio: number;        // 0-1, portion of noise in chain
}

export interface PruningStrategy {
  name: string;
  select: (links: ReasoningLink[], tokenBudget: number) => string[];
}

export interface PruningResult {
  strategy: string;
  retainedIds: string[];
  prunedIds: string[];
  tokenCount: number;
  budgetUsed: number;
}

export interface RealityResult {
  chainId: string;
  chainName: string;
  strategyResults: Map<string, PruningResult>;
  survivalResults: Map<string, ReturnType<typeof evaluateChainSurvival>>;
  completionRates: Map<string, number>;  // Strategy -> completion rate (0-1)
  criticalRetained: Map<string, number>; // Strategy -> % critical retained
}

export interface RealityBenchmarkReport {
  totalChains: number;
  strategies: string[];
  aggregate: {
    saliencyAvgCompletion: number;
    recencyAvgCompletion: number;
    improvement: number;  // Percentage points
    isSignificant: boolean; // ≥15% improvement?
  };
  byChain: RealityResult[];
  failureAnalysis: string[]; // Where saliency didn't help
}

// Recency-based pruning strategy (baseline)
export const recencyStrategy: PruningStrategy = {
  name: 'recency',
  select: (links, budget) => {
    // Sort by timestamp descending, keep newest until budget exhausted
    const sorted = [...links].sort((a, b) => b.timestamp - a.timestamp);
    const retained: string[] = [];
    let tokensUsed = 0;
    
    for (const link of sorted) {
      if (tokensUsed + link.estimatedTokens <= budget) {
        retained.push(link.id);
        tokensUsed += link.estimatedTokens;
      }
    }
    return retained;
  }
};

// Saliency-based pruning strategy (test)
export const saliencyStrategy: PruningStrategy = {
  name: 'saliency',
  select: (links, budget) => {
    // Sort by saliency score descending
    const sorted = [...links].sort((a, b) => b.saliencyScore - a.saliencyScore);
    const retained: string[] = [];
    let tokensUsed = 0;
    
    for (const link of sorted) {
      if (tokensUsed + link.estimatedTokens <= budget) {
        retained.push(link.id);
        tokensUsed += link.estimatedTokens;
      }
    }
    return retained;
  }
};

// Oracle strategy (knows critical path)
export const oracleStrategy: PruningStrategy = {
  name: 'oracle',
  select: (links, budget) => {
    // Keep critical path first, then fill with high-saliency
    const criticalLinks = links.filter(l => l.contentType !== 'noise');
    const sorted = [
      ...criticalLinks.sort((a, b) => b.saliencyScore - a.saliencyScore),
      ...links.filter(l => l.contentType === 'noise')
    ];
    
    const retained: string[] = [];
    let tokensUsed = 0;
    
    for (const link of sorted) {
      if (tokensUsed + link.estimatedTokens <= budget) {
        retained.push(link.id);
        tokensUsed += link.estimatedTokens;
      }
    }
    return retained;
  }
};

/**
 * Generate synthetic reasoning chains with varying complexity
 */
export function generateReasoningChain(
  config: {
    id: string;
    chainLength: number;      // Total links
    criticalRatio: number;      // Portion that are critical (0-1)
    dependencyDepth: number;   // Max dependency chain length
    noiseRatio: number;        // Portion that are noise
    tokenBudget: number;       // Target token budget
  }
): ReasoningChainV2 {
  const links: ReasoningLink[] = [];
  const criticalPath: string[] = [];
  
  const criticalCount = Math.floor(config.chainLength * config.criticalRatio);
  const noiseCount = Math.floor(config.chainLength * config.noiseRatio);
  const normalCount = config.chainLength - criticalCount - noiseCount;
  
  let currentStep = 0;
  let lastCriticalId: string | null = null;
  
  // Generate critical path links first
  for (let i = 0; i < criticalCount; i++) {
    const id = `critical-${i}`;
    const link: ReasoningLink = {
      id,
      content: `Critical step ${i}: Key insight or decision`,
      dependsOn: lastCriticalId ? [lastCriticalId] : [],
      isCritical: true,
      estimatedTokens: 50 + Math.floor(Math.random() * 50),
      reasoningStep: currentStep++,
      dependencies: lastCriticalId ? [lastCriticalId] : [],
      isNoise: false,
      saliencyScore: 0.7 + Math.random() * 0.3, // High saliency
      contentType: i % 2 === 0 ? 'insight' : 'decision',
      timestamp: Date.now() - (criticalCount - i) * 1000,
    };
    links.push(link);
    criticalPath.push(id);
    lastCriticalId = id;
  }
  
  // Generate normal (supporting) links
  for (let i = 0; i < normalCount; i++) {
    const id = `normal-${i}`;
    links.push({
      id,
      content: `Supporting info ${i}`,
      dependsOn: [],
      isCritical: false,
      estimatedTokens: 30 + Math.floor(Math.random() * 30),
      reasoningStep: currentStep++,
      dependencies: [],
      isNoise: false,
      saliencyScore: 0.4 + Math.random() * 0.3, // Medium saliency
      contentType: i % 3 === 0 ? 'acknowledgment' : 'prerequisite',
      timestamp: Date.now() - Math.random() * 10000,
    });
  }
  
  // Generate noise links
  for (let i = 0; i < noiseCount; i++) {
    const id = `noise-${i}`;
    links.push({
      id,
      content: `Noise message ${i}`,
      dependsOn: [],
      isCritical: false,
      estimatedTokens: 20 + Math.floor(Math.random() * 20),
      reasoningStep: currentStep++,
      dependencies: [],
      isNoise: true,
      saliencyScore: 0.1 + Math.random() * 0.2, // Low saliency
      contentType: 'noise',
      timestamp: Date.now() - Math.random() * 5000,
    });
  }
  
  // Shuffle links (realistic interleaving)
  const shuffled = [...links].sort(() => Math.random() - 0.5);
  
  return {
    id: config.id,
    name: `Chain-${config.chainLength}-${config.criticalRatio}`,
    description: `Synthetic chain with ${config.criticalRatio*100}% critical, ${config.noiseRatio*100}% noise`,
    links: shuffled,
    totalTokens: shuffled.reduce((sum, l) => sum + l.estimatedTokens, 0),
    criticalPath,
    noiseRatio: config.noiseRatio,
  };
}

/**
 * Apply pruning strategy and measure results
 */
export function applyPruning(
  chain: ReasoningChainV2,
  strategy: PruningStrategy,
  tokenBudget: number
): { result: PruningResult; survival: ReturnType<typeof evaluateChainSurvival> } {
  const retainedIds = strategy.select(chain.links, tokenBudget);
  
  const result: PruningResult = {
    strategy: strategy.name,
    retainedIds,
    prunedIds: chain.links.filter(l => !retainedIds.includes(l.id)).map(l => l.id),
    tokenCount: chain.links
      .filter(l => retainedIds.includes(l.id))
      .reduce((sum, l) => sum + l.estimatedTokens, 0),
    budgetUsed: tokenBudget,
  };
  
  // Map to bridge format for evaluation
  const bridgeChain: ReasoningChain = {
    id: chain.id,
    name: chain.name,
    description: chain.description,
    links: chain.links.map(l => ({
      id: l.id,
      content: l.content,
      dependsOn: l.dependencies,
      isCritical: chain.criticalPath.includes(l.id),
      estimatedTokens: l.estimatedTokens,
    })),
    totalTokens: chain.totalTokens,
  };
  
  const survival = evaluateChainSurvival(bridgeChain, retainedIds);
  
  return { result, survival };
}

/**
 * Run Reality-Check Benchmark
 */
export function runRealityBenchmark(
  config: {
    chainCount: number;
    strategies: PruningStrategy[];
    tokenBudgetRatio: number; // Budget as ratio of total tokens (e.g., 0.5)
    chainConfigs: Array<{
      chainLength: number;
      criticalRatio: number;
      dependencyDepth: number;
      noiseRatio: number;
    }>;
  }
): RealityBenchmarkReport {
  const results: RealityResult[] = [];
  const failureAnalysis: string[] = [];
  
  for (let i = 0; i < config.chainCount; i++) {
    const chainConfig = config.chainConfigs[i % config.chainConfigs.length];
    const chain = generateReasoningChain({
      id: `chain-${i}`,
      ...chainConfig,
      tokenBudget: 0, // Will calculate based on ratio
    });
    
    const tokenBudget = Math.floor(chain.totalTokens * config.tokenBudgetRatio);
    
    const chainResult: RealityResult = {
      chainId: chain.id,
      chainName: chain.name,
      strategyResults: new Map(),
      survivalResults: new Map(),
      completionRates: new Map(),
      criticalRetained: new Map(),
    };
    
    for (const strategy of config.strategies) {
      const { result, survival } = applyPruning(chain, strategy, tokenBudget);
      
      chainResult.strategyResults.set(strategy.name, result);
      chainResult.survivalResults.set(strategy.name, survival);
      chainResult.completionRates.set(
        strategy.name,
        survival.completionPossible ? 1.0 : 0.0
      );
      chainResult.criticalRetained.set(
        strategy.name,
        survival.criticalRetained ? 1.0 : 0.0
      );
    }
    
    results.push(chainResult);
  }
  
  // Calculate aggregate statistics
  const saliencyCompletions = results.map(r => r.completionRates.get('saliency') ?? 0);
  const recencyCompletions = results.map(r => r.completionRates.get('recency') ?? 0);
  
  const saliencyAvg = saliencyCompletions.reduce((a, b) => a + b, 0) / saliencyCompletions.length;
  const recencyAvg = recencyCompletions.reduce((a, b) => a + b, 0) / recencyCompletions.length;
  const improvement = (saliencyAvg - recencyAvg) * 100;
  
  // Analyze failures
  results.forEach((r, i) => {
    const saliencyCompleted = r.completionRates.get('saliency') === 1.0;
    const recencyCompleted = r.completionRates.get('recency') === 1.0;
    
    if (recencyCompleted && !saliencyCompleted) {
      failureAnalysis.push(
        `Chain ${i}: Recency succeeded where saliency failed. ` +
        `Possible cause: Saliency miscalculated critical path.`
      );
    }
    if (!recencyCompleted && !saliencyCompleted) {
      failureAnalysis.push(
        `Chain ${i}: Both failed. Possible cause: Budget too small for critical path.`
      );
    }
  });
  
  return {
    totalChains: config.chainCount,
    strategies: config.strategies.map(s => s.name),
    aggregate: {
      saliencyAvgCompletion: saliencyAvg,
      recencyAvgCompletion: recencyAvg,
      improvement,
      isSignificant: improvement >= 15,
    },
    byChain: results,
    failureAnalysis,
  };
}

/**
 * Format benchmark report for display
 */
export function formatRealityReport(report: RealityBenchmarkReport): string {
  const lines = [
    '=== Reality-Check Benchmark Report ===',
    '',
    `Total Chains: ${report.totalChains}`,
    `Strategies: ${report.strategies.join(', ')}`,
    '',
    '--- Aggregate Results ---',
    `Saliency Completion Rate: ${(report.aggregate.saliencyAvgCompletion * 100).toFixed(1)}%`,
    `Recency Completion Rate: ${(report.aggregate.recencyAvgCompletion * 100).toFixed(1)}%`,
    `Improvement: ${report.aggregate.improvement.toFixed(1)} percentage points`,
    `Significant (≥15%)? ${report.aggregate.isSignificant ? 'YES ✓' : 'NO ✗'}`,
    '',
  ];
  
  if (report.failureAnalysis.length > 0) {
    lines.push('--- Failure Analysis ---');
    report.failureAnalysis.slice(0, 5).forEach(f => lines.push(f));
    if (report.failureAnalysis.length > 5) {
      lines.push(`... and ${report.failureAnalysis.length - 5} more`);
    }
    lines.push('');
  }
  
  lines.push('--- Per-Chain Results ---');
  report.byChain.slice(0, 3).forEach((chain, i) => {
    lines.push(`\nChain ${i}: ${chain.chainName}`);
    report.strategies.forEach(strategy => {
      const rate = chain.completionRates.get(strategy);
      if (rate !== undefined) {
        lines.push(`  ${strategy}: ${rate === 1.0 ? '✓ Complete' : '✗ Failed'}`);
      }
    });
  });
  
  if (report.byChain.length > 3) {
    lines.push(`\n... and ${report.byChain.length - 3} more chains`);
  }
  
  return lines.join('\n');
}
