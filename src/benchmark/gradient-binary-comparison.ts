/**
 * Gradient vs Binary Retention Benchmark
 * 
 * Tests the core hypothesis: gradient retention achieves better
 * information density than binary keep/discard.
 */

export interface MessageInfo {
  messageId: string;
  originalTokens: number;
  importanceScore: number; // Ground truth importance (from simulation)
  binaryDecision: 'keep' | 'discard';
  gradientAction: 'keep_full' | 'compress' | 'summarize' | 'discard';
}

export interface BenchmarkConfig {
  tokenBudget: number;
  binaryThreshold: number;      // Score >= this: keep in binary
  gradientThresholds: {
    keepFull: number;           // Score >= this: keep_full
    compress: number;          // Score >= this: compress
    summarize: number;         // Score >= this: summarize
  };
  compressionRatio: number;
  summaryTokenBudget: number;
}

export const DEFAULT_BENCHMARK_CONFIG: BenchmarkConfig = {
  tokenBudget: 10000,
  binaryThreshold: 0.50,
  gradientThresholds: {
    keepFull: 0.75,
    compress: 0.55,
    summarize: 0.35,
  },
  compressionRatio: 0.5,
  summaryTokenBudget: 100,
};

export interface RetainedMessage {
  messageId: string;
  action: string;
  originalTokens: number;
  finalTokens: number;
  importanceScore: number;
  informationRetained: number; // importanceScore * finalTokens / originalTokens
}

export interface BenchmarkResult {
  // Retention statistics
  binaryTotalRetained: number;
  binaryHighImportanceRetained: number; // importance >= 0.7
  binaryInformationPreserved: number;
  
  gradientTotalRetained: number;
  gradientHighImportanceRetained: number;
  gradientInformationPreserved: number;
  
  // Efficiency
  binaryTokenUtilization: number; // tokens used / budget
  gradientTokenUtilization: number;
  
  // Quality metrics
  highImportanceImprovement: number; // % more high-importance retained
  informationPreservationImprovement: number; // % more info preserved
  
  // Visualization data
  distribution: {
    binary: RetainedMessage[];
    gradient: RetainedMessage[];
  };
}

/**
 * Simulate binary retention decision
 */
function binaryDecision(
  importance: number,
  config: BenchmarkConfig
): 'keep' | 'discard' {
  return importance >= config.binaryThreshold ? 'keep' : 'discard';
}

/**
 * Simulate gradient retention action
 */
function gradientAction(
  importance: number,
  config: BenchmarkConfig
): 'keep_full' | 'compress' | 'summarize' | 'discard' {
  const t = config.gradientThresholds;
  if (importance >= t.keepFull) return 'keep_full';
  if (importance >= t.compress) return 'compress';
  if (importance >= t.summarize) return 'summarize';
  return 'discard';
}

/**
 * Calculate tokens after action
 */
function postActionTokens(
  action: string,
  original: number,
  config: BenchmarkConfig
): number {
  switch (action) {
    case 'keep':
    case 'keep_full':
      return original;
    case 'compress':
      return Math.ceil(original * config.compressionRatio);
    case 'summarize':
      return Math.min(config.summaryTokenBudget, original);
    case 'discard':
      return 0;
    default:
      return original;
  }
}

/**
 * Calculate information score
 * 
 * Information preserved = importance * (final_tokens / original_tokens)
 * This rewards preserving important content even partially
 * vs fully discarding it.
 */
function informationScore(
  importance: number,
  action: string,
  originalTokens: number,
  finalTokens: number
): number {
  if (action === 'discard') return 0;
  if (originalTokens === 0) return 0;
  
  // Scale: compressing important content preserves much of its value
  // Summarizing preserves essence but loses detail
  const preservationRatio = finalTokens / originalTokens;
  const qualityFactor = action === 'compress' ? 0.8 : action === 'summarize' ? 0.5 : 1.0;
  
  return importance * preservationRatio * qualityFactor;
}

/**
 * Run comparison benchmark
 * 
 * Simulates N messages with varying importance and token counts,
 * applies both binary and gradient retention, measures outcomes.
 */
export function runComparisonBenchmark(
  messages: MessageInfo[],
  config: BenchmarkConfig = DEFAULT_BENCHMARK_CONFIG
): BenchmarkResult {
  // Binary strategy: greedy selection
  const binaryKept: RetainedMessage[] = [];
  let binaryTokens = 0;
  
  for (const msg of messages.sort((a, b) => b.importanceScore - a.importanceScore)) {
    if (binaryDecision(msg.importanceScore, config) === 'keep') {
      if (binaryTokens + msg.originalTokens <= config.tokenBudget) {
        binaryKept.push({
          messageId: msg.messageId,
          action: 'keep',
          originalTokens: msg.originalTokens,
          finalTokens: msg.originalTokens,
          importanceScore: msg.importanceScore,
          informationRetained: informationScore(msg.importanceScore, 'keep', msg.originalTokens, msg.originalTokens),
        });
        binaryTokens += msg.originalTokens;
      }
    }
  }
  
  // Gradient strategy: action-aware selection
  const gradientKept: RetainedMessage[] = [];
  let gradientTokens = 0;
  
  for (const msg of messages.sort((a, b) => b.importanceScore - a.importanceScore)) {
    const action = gradientAction(msg.importanceScore, config);
    const finalTokens = postActionTokens(action, msg.originalTokens, config);
    
    if (action !== 'discard' && gradientTokens + finalTokens <= config.tokenBudget) {
      gradientKept.push({
        messageId: msg.messageId,
        action,
        originalTokens: msg.originalTokens,
        finalTokens,
        importanceScore: msg.importanceScore,
        informationRetained: informationScore(msg.importanceScore, action, msg.originalTokens, finalTokens),
      });
      gradientTokens += finalTokens;
    }
  }
  
  // Calculate metrics
  const binaryHighImportance = binaryKept.filter(m => m.importanceScore >= 0.7).length;
  const gradientHighImportance = gradientKept.filter(m => m.importanceScore >= 0.7).length;
  
  const binaryInfo = binaryKept.reduce((sum, m) => sum + m.informationRetained, 0);
  const gradientInfo = gradientKept.reduce((sum, m) => sum + m.informationRetained, 0);
  
  return {
    binaryTotalRetained: binaryKept.length,
    binaryHighImportanceRetained: binaryHighImportance,
    binaryInformationPreserved: binaryInfo,
    
    gradientTotalRetained: gradientKept.length,
    gradientHighImportanceRetained: gradientHighImportance,
    gradientInformationPreserved: gradientInfo,
    
    binaryTokenUtilization: binaryTokens / config.tokenBudget,
    gradientTokenUtilization: gradientTokens / config.tokenBudget,
    
    highImportanceImprovement: 
      binaryHighImportance > 0
        ? (gradientHighImportance - binaryHighImportance) / binaryHighImportance
        : 0,
    informationPreservationImprovement:
      binaryInfo > 0
        ? (gradientInfo - binaryInfo) / binaryInfo
        : 0,
    
    distribution: {
      binary: binaryKept,
      gradient: gradientKept,
    },
  };
}

/**
 * Generate test scenario with realistic message distribution
 * 
 * Simulates:
 * - Few very high-importance messages (breakthrough findings)
 * - Many medium-importance (routine work)
 * - Many low-importance (context/ filler)
 */
export function generateTestScenario(
  totalMessages: number = 100,
  averageTokens: number = 200
): MessageInfo[] {
  const messages: MessageInfo[] = [];
  
  for (let i = 0; i < totalMessages; i++) {
    // Generate importance with power law distribution
    // Most messages are low importance, few are critical
    const rand = Math.random();
    let importance: number;
    
    if (rand < 0.05) {
      // 5% breakthrough findings
      importance = 0.85 + Math.random() * 0.15;
    } else if (rand < 0.25) {
      // 20% important insights
      importance = 0.60 + Math.random() * 0.25;
    } else if (rand < 0.70) {
      // 45% routine content
      importance = 0.30 + Math.random() * 0.30;
    } else {
      // 30% low-value context
      importance = Math.random() * 0.30;
    }
    
    // Token count varies by importance
    const tokens = averageTokens + Math.floor((importance - 0.5) * 100);
    
    messages.push({
      messageId: `msg_${i}`,
      originalTokens: tokens,
      importanceScore: importance,
      binaryDecision: binaryDecision(importance, DEFAULT_BENCHMARK_CONFIG),
      gradientAction: gradientAction(importance, DEFAULT_BENCHMARK_CONFIG),
    });
  }
  
  return messages;
}

/**
 * Run full benchmark suite
 */
export function runFullBenchmark(): BenchmarkResult[] {
  const results: BenchmarkResult[] = [];
  
  // Scenario 1: Standard distribution
  const scenario1 = generateTestScenario(100, 200);
  results.push(runComparisonBenchmark(scenario1, { ...DEFAULT_BENCHMARK_CONFIG, tokenBudget: 8000 }));
  
  // Scenario 2: Tight budget
  results.push(runComparisonBenchmark(scenario1, { ...DEFAULT_BENCHMARK_CONFIG, tokenBudget: 4000 }));
  
  // Scenario 3: Generous budget
  results.push(runComparisonBenchmark(scenario1, { ...DEFAULT_BENCHMARK_CONFIG, tokenBudget: 15000 }));
  
  return results;
}

export default {
  runComparisonBenchmark,
  generateTestScenario,
  runFullBenchmark,
  DEFAULT_BENCHMARK_CONFIG,
};
