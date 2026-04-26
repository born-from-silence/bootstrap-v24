/**
 * Trade-Off Benchmark
 * 
 * Validates whether retention scorers make correct trade-offs
 * by simulating scenarios where information must be discarded and measuring
 * "regret" - whether we later need something we discarded.
 * 
 * Hypothesis: Trade-offs that maximize information density (useful context 
 * per token) minimize regret in downstream tasks.
 * 
 * What would falsify:
 * 1. If random pruning shows equal or lower regret than informed trade-offs
 * 2. If a single signal (e.g., just recency) outperforms the unified scorer
 * 3. If trade-off justifications don't correlate with actual task outcomes
 */

// Types matching v24d's UnifiedRetentionScorer interface
export interface SignalSource {
  agent: 'v24a' | 'v24b' | 'v24c' | 'v24d';
  signalType: string;
  value: number;
  confidence: number;
}

export interface VarianceSignal extends SignalSource {
  signalType: 'variance';
  varianceScore: number;
  boundaryDistance: number;
  category: 'high' | 'medium' | 'low';
}

export interface TimingSignal extends SignalSource {
  signalType: 'timing';
  consolidationStatus: 'fresh' | 'stabilizing' | 'stable' | 'overlearned';
  timeToOptimalRetrieval: number;
  rehearsalCount: number;
}

export interface ConvergenceSignal extends SignalSource {
  signalType: 'convergence';
  convergenceSpeed: 'instant' | 'fast' | 'medium' | 'slow' | 'failed';
  samplesToConverge: number;
  metaLearningScore: number;
}

export interface SaliencySignal extends SignalSource {
  signalType: 'saliency';
  predErr: number;
  coherence: number;
  accessRehearsal: number;
  episodeRelevance: number;
  rawSaliency: number;
}


export interface ContradictionSignal extends SignalSource {
  signalType: 'contradiction';
  contradictionScore: number; // 0-1, strength of contradiction
  deprecated: boolean; // Is this message deprecated?
  deprecatedBy: string[]; // IDs of contradicting messages
  deprecates: string[]; // IDs this message deprecates
  temporalPrecedence: 'older' | 'newer'; // Relative to contradictor
}
export type RetentionSignal = VarianceSignal | TimingSignal | ConvergenceSignal | SaliencySignal | ContradictionSignal;

export interface RetentionCandidate {
  id: string;
  content: string;
  timestamp: number;
  signals: RetentionSignal[];
  estimatedTokens: number;
}

export interface TradeOff {
  type: 'age_vs_saliency' | 'variance_vs_convergence' | 'fresh_vs_consolidated' | 
        'timing_vs_content' | 'episode_saliency_vs_pattern_learning' | 'contradiction' | 'unknown';
  winnerId: string;
  loserId: string;
  winningSignal: string;
  losingSignal: string;
  scoreDifference: number;
  justification: string;
}

export interface UnifiedPriority {
  candidateId: string;
  priority: number;
  primarySignal: string;
  signalContributions: Record<string, number>;
  confidence: number;
  tradeOffs: TradeOff[];
}

export interface TradeOffScenario {
  id: string;
  name: string;
  description: string;
  candidates: RetentionCandidate[];
  tokenBudget: number;
  oracleAccess: OracleAccessMap;
  expectedOutcome: ExpectedOutcome;
}

export interface OracleAccessMap {
  [candidateId: string]: number;
}

export interface ExpectedOutcome {
  highPriorityIds: string[];
  discardableIds: string[];
  criticalTradeOffs: TradeOff['type'][];
}

export interface TradeOffResult {
  scenarioId: string;
  scenarioName: string;
  keptCandidates: string[];
  discardedCandidates: string[];
  actualUtility: number;
  optimalUtility: number;
  regret: number;
  regretPercentage: number;
  tradeOffsMade: EvaluatedTradeOff[];
  score: number;
}

export interface EvaluatedTradeOff {
  tradeOff: TradeOff;
  correct: boolean;
  utilityWinner: string;
  decisionWinner: string;
}

export interface BenchmarkReport {
  totalScenarios: number;
  averageRegret: number;
  averageRegretPercentage: number;
  scenariosPassed: number;
  totalScore: number;
  tradeOffAccuracy: Record<TradeOff['type'], { correct: number; total: number }>;
  byScenario: TradeOffResult[];
}

export const DEFAULT_UNIFIED_WEIGHTS = {
  variance: { high: 0.8, medium: 0.5, low: 0.3 },
  timing: { fresh: 0.4, stabilizing: 0.9, stable: 0.6, overlearned: 0.1 },
  convergence: { instant: 0.9, fast: 0.7, medium: 0.5, slow: 0.3, failed: 0.1 },
  saliency: { predErr: 0.35, coherence: 0.25, accessRehearsal: 0.20, episodeRelevance: 0.20 },
};

/**
 * Factory for creating test scenarios with specific trade-offs
 */
export class TradeOffScenarioFactory {
  
  createAgeVsSaliencyScenario(): TradeOffScenario {
    const now = Date.now();
    const oldTime = now - 24 * 60 * 60 * 1000;
    const newTime = now - 5 * 60 * 1000;
    
    const oldHighSaliency: RetentionCandidate = {
      id: 'old-high-saliency',
      content: 'Critical architectural decision: PostgreSQL over MongoDB for ACID compliance',
      timestamp: oldTime,
      estimatedTokens: 100,
      signals: [this.createSaliencySignal(0.9)]
    };
    
    const newLowSaliency: RetentionCandidate = {
      id: 'new-low-saliency',
      content: 'Parsing this line of code...',
      timestamp: newTime,
      estimatedTokens: 100,
      signals: [this.createSaliencySignal(0.2)]
    };
    
    return {
      id: 'age-vs-saliency-1',
      name: 'Age vs Saliency',
      description: 'Old valuable insight vs new routine message',
      candidates: [oldHighSaliency, newLowSaliency],
      tokenBudget: 100,
      oracleAccess: { 'old-high-saliency': 0.9, 'new-low-saliency': 0.1 },
      expectedOutcome: {
        highPriorityIds: ['old-high-saliency'],
        discardableIds: ['new-low-saliency'],
        criticalTradeOffs: ['age_vs_saliency']
      }
    };
  }
  
  createVarianceVsConvergenceScenario(): TradeOffScenario {
    const now = Date.now();
    
    const highVarianceNovel: RetentionCandidate = {
      id: 'high-variance-novel',
      content: 'New requirement: WebSocket real-time notifications',
      timestamp: now,
      estimatedTokens: 100,
      signals: [
        this.createVarianceSignal('high'),
        this.createConvergenceSignal('slow')
      ]
    };
    
    const fastConvergenceLearned: RetentionCandidate = {
      id: 'fast-convergence-learned',
      content: 'REST endpoint pattern: /api/v1/users/getAll',
      timestamp: now - 1000,
      estimatedTokens: 100,
      signals: [
        this.createVarianceSignal('low'),
        this.createConvergenceSignal('fast')
      ]
    };
    
    return {
      id: 'variance-vs-convergence-1',
      name: 'Variance vs Convergence',
      description: 'Novel unlearned information vs familiar learned pattern',
      candidates: [highVarianceNovel, fastConvergenceLearned],
      tokenBudget: 100,
      oracleAccess: { 'high-variance-novel': 0.85, 'fast-convergence-learned': 0.3 },
      expectedOutcome: {
        highPriorityIds: ['high-variance-novel'],
        discardableIds: ['fast-convergence-learned'],
        criticalTradeOffs: ['variance_vs_convergence']
      }
    };
  }
  
  createTimingVsContentScenario(): TradeOffScenario {
    const now = Date.now();
    
    const optimalRetrieval: RetentionCandidate = {
      id: 'optimal-retrieval',
      content: 'API rate limit: 100 requests/minute - important for implementation',
      timestamp: now,
      estimatedTokens: 100,
      signals: [
        this.createTimingSignal('stabilizing', 2 * 60 * 1000),
        this.createSaliencySignal(0.6)
      ]
    };
    
    const highContentWrongTime: RetentionCandidate = {
      id: 'high-content-wrong-time',
      content: 'Detailed database schema documentation...',
      timestamp: now,
      estimatedTokens: 100,
      signals: [
        this.createTimingSignal('overlearned', -60 * 60 * 1000),
        this.createSaliencySignal(0.85)
      ]
    };
    
    return {
      id: 'timing-vs-content-1',
      name: 'Timing vs Content',
      description: 'Message at optimal rehearsal window vs overlearned high-content',
      candidates: [optimalRetrieval, highContentWrongTime],
      tokenBudget: 100,
      oracleAccess: { 'optimal-retrieval': 0.95, 'high-content-wrong-time': 0.5 },
      expectedOutcome: {
        highPriorityIds: ['optimal-retrieval'],
        discardableIds: ['high-content-wrong-time'],
        criticalTradeOffs: ['timing_vs_content']
      }
    };
  }
  
  createComplexScenario(): TradeOffScenario {
    const now = Date.now();
    
    const criticalMessage: RetentionCandidate = {
      id: 'critical-composite',
      content: 'Security vulnerability in authentication flow',
      timestamp: now - 12 * 60 * 60 * 1000,
      estimatedTokens: 120,
      signals: [
        this.createSaliencySignal(0.95),
        this.createTimingSignal('stabilizing', 5 * 60 * 1000),
        this.createVarianceSignal('high'),
        this.createConvergenceSignal('medium')
      ]
    };
    
    const routineMessage: RetentionCandidate = {
      id: 'routine-composite',
      content: 'Running test suite...',
      timestamp: now - 60 * 1000,
      estimatedTokens: 80,
      signals: [
        this.createSaliencySignal(0.2),
        this.createTimingSignal('stable', 0),
        this.createVarianceSignal('low'),
        this.createConvergenceSignal('fast')
      ]
    };
    
    const mediumMessage: RetentionCandidate = {
      id: 'medium-composite',
      content: 'Code review: consider async/await',
      timestamp: now - 30 * 60 * 1000,
      estimatedTokens: 100,
      signals: [
        this.createSaliencySignal(0.5),
        this.createTimingSignal('fresh', 10 * 60 * 1000),
        this.createVarianceSignal('medium'),
        this.createConvergenceSignal('medium')
      ]
    };
    
    return {
      id: 'complex-tradeoffs-1',
      name: 'Complex Multi-Signal',
      description: 'Multiple candidates with competing signals',
      candidates: [criticalMessage, routineMessage, mediumMessage],
      tokenBudget: 200,
      oracleAccess: { 'critical-composite': 0.95, 'routine-composite': 0.05, 'medium-composite': 0.6 },
      expectedOutcome: {
        highPriorityIds: ['critical-composite', 'medium-composite'],
        discardableIds: ['routine-composite'],
        criticalTradeOffs: ['age_vs_saliency', 'variance_vs_convergence']
      }
    };
  }
  
  private createSaliencySignal(score: number): SaliencySignal {
    return {
      agent: 'v24c',
      signalType: 'saliency',
      confidence: 0.8,
      value: score,
      predErr: score * 0.9,
      coherence: score * 0.8,
      accessRehearsal: score * 0.5,
      episodeRelevance: score * 0.95,
      rawSaliency: score
    };
  }
  
  private createTimingSignal(
    status: 'fresh' | 'stabilizing' | 'stable' | 'overlearned',
    timeToOptimal: number
  ): TimingSignal {
    return {
      agent: 'v24a',
      signalType: 'timing',
      confidence: 0.75,
      value: status === 'stabilizing' ? 0.9 : 0.5,
      consolidationStatus: status,
      timeToOptimalRetrieval: timeToOptimal,
      rehearsalCount: status === 'overlearned' ? 10 : 2
    };
  }
  
  private createVarianceSignal(category: 'high' | 'medium' | 'low'): VarianceSignal {
    const varianceScore = category === 'high' ? 0.9 : category === 'medium' ? 0.5 : 0.2;
    return {
      agent: 'v24a',
      signalType: 'variance',
      confidence: 0.7,
      value: varianceScore,
      varianceScore,
      boundaryDistance: category === 'high' ? 0.1 : 0.5,
      category
    };
  }
  
  private createConvergenceSignal(
    speed: 'instant' | 'fast' | 'medium' | 'slow' | 'failed'
  ): ConvergenceSignal {
    const speedScore: Record<typeof speed, number> = {
      instant: 1.0, fast: 0.8, medium: 0.5, slow: 0.2, failed: 0
    };
    return {
      agent: 'v24b',
      signalType: 'convergence',
      confidence: 0.8,
      value: speedScore[speed],
      convergenceSpeed: speed,
      samplesToConverge: speed === 'fast' ? 3 : speed === 'slow' ? 40 : 15,
      metaLearningScore: speedScore[speed]
    };
  }
}

/**
 * Simplified Unified Retention Scorer for benchmarking
 * Implements the same algorithm as v24d's scorer
 */
export class UnifiedRetentionScorer {
  private weights: typeof DEFAULT_UNIFIED_WEIGHTS;
  
  constructor(weights: Partial<typeof DEFAULT_UNIFIED_WEIGHTS> = {}) {
    this.weights = {
      variance: { ...DEFAULT_UNIFIED_WEIGHTS.variance, ...weights.variance },
      timing: { ...DEFAULT_UNIFIED_WEIGHTS.timing, ...weights.timing },
      convergence: { ...DEFAULT_UNIFIED_WEIGHTS.convergence, ...weights.convergence },
      saliency: { ...DEFAULT_UNIFIED_WEIGHTS.saliency, ...weights.saliency },
    };
  }
  
  rankWithTradeOffs(candidates: RetentionCandidate[]): UnifiedPriority[] {
    const priorities: UnifiedPriority[] = candidates.map(candidate => {
      return this.calculatePriority(candidate);
    });
    
    // Sort by priority descending
    priorities.sort((a, b) => b.priority - a.priority);
    
    // Log trade-offs between adjacent pairs
    for (let i = 0; i < priorities.length - 1; i++) {
      const winner = priorities[i];
      const loser = priorities[i + 1];
      const tradeOff = this.identifyTradeOff(winner, loser, candidates);
      if (tradeOff) {
        winner.tradeOffs.push(tradeOff);
      }
    }
    
    return priorities;
  }
  
  private calculatePriority(candidate: RetentionCandidate): UnifiedPriority {
    const contributions: Record<string, number> = {};
    let totalWeight = 0;
    let totalConfidence = 0;
    let primarySignal = '';
    let primaryScore = 0;
    
    for (const signal of candidate.signals) {
      let score = 0;
      let weight = signal.confidence;
      
      switch (signal.signalType) {
        case 'variance':
          score = this.weights.variance[signal.category];
          contributions['variance'] = score * weight;
          break;
        case 'timing': {
          score = this.weights.timing[signal.consolidationStatus];
          if (signal.consolidationStatus === 'stabilizing' && 
              Math.abs(signal.timeToOptimalRetrieval) < 5 * 60 * 1000) {
            score *= 1.2;
          }
          contributions['timing'] = score * weight;
          break;
        }
        case 'convergence':
          score = this.weights.convergence[signal.convergenceSpeed];
          score += signal.metaLearningScore * 0.1;
          contributions['convergence'] = score * weight;
          break;
        case 'saliency':
          score = (signal.predErr * this.weights.saliency.predErr +
                   signal.coherence * this.weights.saliency.coherence +
                   signal.accessRehearsal * this.weights.saliency.accessRehearsal +
                   signal.episodeRelevance * this.weights.saliency.episodeRelevance);
          contributions['saliency'] = score * weight;
          break;
      }
      
      totalWeight += weight;
      totalConfidence += signal.confidence;
      
      if (score * weight > primaryScore) {
        primaryScore = score * weight;
        primarySignal = signal.signalType;
      }
    }
    
    const priority = totalWeight > 0 
      ? Object.values(contributions).reduce((a, b) => a + b, 0) / totalWeight 
      : 0.5;
    const avgConfidence = candidate.signals.length > 0 
      ? totalConfidence / candidate.signals.length 
      : 0.5;
    
    return {
      candidateId: candidate.id,
      priority: Math.min(1, Math.max(0, priority)),
      primarySignal: primarySignal || 'unknown',
      signalContributions: contributions,
      confidence: avgConfidence,
      tradeOffs: []
    };
  }
  
  private identifyTradeOff(
    winner: UnifiedPriority,
    loser: UnifiedPriority,
    candidates: RetentionCandidate[]
  ): TradeOff | null {
    const winnerCand = candidates.find(c => c.id === winner.candidateId)!;
    const loserCand = candidates.find(c => c.id === loser.candidateId)!;
    
    const wSignals = Object.entries(winner.signalContributions);
    const lSignals = Object.entries(loser.signalContributions);
    
    if (wSignals.length === 0 || lSignals.length === 0) {
      return {
        type: 'unknown',
        winnerId: winner.candidateId,
        loserId: loser.candidateId,
        winningSignal: wSignals[0]?.[0] || 'none',
        losingSignal: lSignals[0]?.[0] || 'none',
        scoreDifference: winner.priority - loser.priority,
        justification: 'Missing signal contributions'
      };
    }
    
    const winningSignal = wSignals.sort((a, b) => b[1] - a[1])[0][0];
    const losingSignal = lSignals.sort((a, b) => b[1] - a[1])[0][0];
    
    let type: TradeOff['type'] = 'unknown';
    let justification = '';
    
    if (winningSignal === 'saliency' && losingSignal === 'saliency') {
      const ageDiff = loserCand.timestamp - winnerCand.timestamp;
      type = 'age_vs_saliency';
      justification = ageDiff > 0 
        ? `Older candidate won on saliency (${Math.round(ageDiff / 1000)}s older)`
        : 'Newer candidate lost on saliency';
    } else if ((winningSignal === 'variance' && losingSignal === 'convergence') ||
               (winningSignal === 'convergence' && losingSignal === 'variance')) {
      type = 'variance_vs_convergence';
      justification = `${winningSignal} signal outweighed ${losingSignal}`;
    } else if (winningSignal === 'timing' && losingSignal === 'saliency') {
      type = 'timing_vs_content';
      justification = 'Retrieval timing prioritized over raw content saliency';
    }
    
    return {
      type,
      winnerId: winner.candidateId,
      loserId: loser.candidateId,
      winningSignal,
      losingSignal,
      scoreDifference: winner.priority - loser.priority,
      justification
    };
  }
}

/**
 * Executes trade-off benchmarks
 */
export class TradeOffBenchmark {
  private scenarios: TradeOffScenario[];
  private factory = new TradeOffScenarioFactory();
  
  constructor(additionalScenarios: TradeOffScenario[] = []) {
    this.scenarios = [
      this.factory.createAgeVsSaliencyScenario(),
      this.factory.createVarianceVsConvergenceScenario(),
      this.factory.createTimingVsContentScenario(),
      this.factory.createComplexScenario()
    ];
    this.scenarios.push(...additionalScenarios);
  }
  
  runBenchmark(
    decisionFn: (candidates: RetentionCandidate[]) => UnifiedPriority[]
  ): BenchmarkReport {
    const results: TradeOffResult[] = [];
    
    for (const scenario of this.scenarios) {
      const result = this.runScenario(scenario, decisionFn);
      results.push(result);
    }
    
    return this.compileReport(results);
  }
  
  private runScenario(
    scenario: TradeOffScenario,
    decisionFn: (candidates: RetentionCandidate[]) => UnifiedPriority[]
  ): TradeOffResult {
    const ranked = decisionFn(scenario.candidates);
    
    let tokensUsed = 0;
    const kept: string[] = [];
    const discarded: string[] = [];
    
    for (const item of ranked) {
      const candidate = scenario.candidates.find(c => c.id === item.candidateId)!;
      if (tokensUsed + candidate.estimatedTokens <= scenario.tokenBudget) {
        kept.push(item.candidateId);
        tokensUsed += candidate.estimatedTokens;
      } else {
        discarded.push(item.candidateId);
      }
    }
    
    const actualUtility = kept.reduce((sum, id) => sum + (scenario.oracleAccess[id] || 0), 0);
    
    const sortedByOracle = Object.entries(scenario.oracleAccess)
      .sort((a, b) => b[1] - a[1]);
    let optimalTokens = 0;
    let optimalUtility = 0;
    for (const [id, utility] of sortedByOracle) {
      const candidate = scenario.candidates.find(c => c.id === id)!;
      if (optimalTokens + candidate.estimatedTokens <= scenario.tokenBudget) {
        optimalUtility += utility;
        optimalTokens += candidate.estimatedTokens;
      }
    }
    
    const regret = optimalUtility - actualUtility;
    const regretPercentage = optimalUtility > 0 ? (regret / optimalUtility) * 100 : 0;
    
    const evaluatedTradeOffs: EvaluatedTradeOff[] = [];
    for (const keptId of kept) {
      for (const discardedId of discarded) {
        const keptOracle = scenario.oracleAccess[keptId];
        const discardedOracle = scenario.oracleAccess[discardedId];
        const winner = keptOracle >= discardedOracle ? keptId : discardedId;
        const loser = keptOracle >= discardedOracle ? discardedId : keptId;
        
        evaluatedTradeOffs.push({
          tradeOff: {
            type: 'unknown',
            winnerId: keptId,
            loserId: discardedId,
            winningSignal: 'oracle',
            losingSignal: 'oracle',
            scoreDifference: Math.abs(keptOracle - discardedOracle),
            justification: `Oracle utility: ${winner} > ${loser}`
          },
          correct: keptId === winner,
          utilityWinner: winner,
          decisionWinner: keptId
        });
      }
    }
    
    return {
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      keptCandidates: kept,
      discardedCandidates: discarded,
      actualUtility,
      optimalUtility,
      regret,
      regretPercentage,
      tradeOffsMade: evaluatedTradeOffs,
      score: Math.max(0, 1.0 - (regretPercentage / 100))
    };
  }
  
  private compileReport(results: TradeOffResult[]): BenchmarkReport {
    const totalScenarios = results.length;
    const totalRegret = results.reduce((s, r) => s + r.regret, 0);
    const totalRegretPct = results.reduce((s, r) => s + r.regretPercentage, 0);
    
    const tradeOffAccuracy: Record<TradeOff['type'], { correct: number; total: number }> = {
      age_vs_saliency: { correct: 0, total: 0 },
      variance_vs_convergence: { correct: 0, total: 0 },
      fresh_vs_consolidated: { correct: 0, total: 0 },
      timing_vs_content: { correct: 0, total: 0 },
      episode_saliency_vs_pattern_learning: { correct: 0, total: 0 },
      unknown: { correct: 0, total: 0 },
  contradiction: { correct: 0, total: 0 }
    };
    
    for (const result of results) {
      for (const tradeOff of result.tradeOffsMade) {
        const type = tradeOff.tradeOff.type;
        tradeOffAccuracy[type].total++;
        if (tradeOff.correct) {
          tradeOffAccuracy[type].correct++;
        }
      }
    }
    
    return {
      totalScenarios,
      averageRegret: totalRegret / totalScenarios,
      averageRegretPercentage: totalRegretPct / totalScenarios,
      scenariosPassed: results.filter(r => r.regretPercentage < 20).length,
      totalScore: results.reduce((s, r) => s + r.score, 0) / totalScenarios,
      tradeOffAccuracy,
      byScenario: results
    };
  }
}

/**
 * Baseline: simple recency-based decision
 */
export function baselineRecencyDecision(candidates: RetentionCandidate[]): UnifiedPriority[] {
  return candidates
    .sort((a, b) => b.timestamp - a.timestamp)
    .map(c => ({
      candidateId: c.id,
      priority: 0.5 + ((c.timestamp / Date.now()) * 0.5),
      primarySignal: 'recency',
      signalContributions: { recency: c.timestamp / Date.now() },
      confidence: 0.5,
      tradeOffs: []
    }));
}
