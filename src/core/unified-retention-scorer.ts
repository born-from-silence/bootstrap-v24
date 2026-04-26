/**
 * Unified Retention Scorer
 * 
 * Core Problem: We have multiple powerful signal sources but no unified 
 * decision mechanism for retention under token pressure.
 * 
 * Signal Sources:
 * - v24a: Variance-episode (r=0.534), retrieval timing status
 * - v24b: Convergence speed, pattern contradiction meta-learning scores  
 * - v24c: Content saliency (4 dimensions: predErr, coherence, rehearsal, episode)
 * - v24d: Cold-start variance-prioritized reconstruction
 * 
 * The Gap: Making EXPLICIT TRADE-OFFS when pruning.
 * 
 * Key Insight: Binary keep/discard is the wrong abstraction.
 * Gradient-based priority scores enable soft boundaries and 
 * transparent trade-off inspection.
 * 
 * What Makes This NEW:
 * 1. Not just combining scores - Making TRADE-OFFS explicit and inspectable
 * 2. Not binary decisions - Gradient-based priority (0-1 continuous)
 * 3. Not isolated signals - Unified decision framework
 * 4. Integration with cold-start boot reconstruction
 */

export interface SignalSource {
  agent: 'v24a' | 'v24b' | 'v24c' | 'v24d';
  signalType: string;
  value: number; // 0-1 normalized
  confidence: number; // 0-1 signal reliability
  rawData?: Record<string, unknown>;
}

export interface VarianceSignal extends SignalSource {
  signalType: 'variance';
  varianceScore: number; // Jaccard or coverage variance
  boundaryDistance: number; // Distance to nearest episode boundary
  category: 'high' | 'medium' | 'low';
}

export interface TimingSignal extends SignalSource {
  signalType: 'timing';
  consolidationStatus: 'fresh' | 'stabilizing' | 'stable' | 'overlearned';
  timeToOptimalRetrieval: number; // ms, negative = past optimal
  rehearsalCount: number;
}

export interface ConvergenceSignal extends SignalSource {
  signalType: 'convergence';
  convergenceSpeed: 'instant' | 'fast' | 'medium' | 'slow' | 'failed';
  samplesToConverge: number;
  metaLearningScore: number; // Overall learning efficiency
}

export interface SaliencySignal extends SignalSource {
  signalType: 'saliency';
  predErr: number; // Semantic shift/prediction error
  coherence: number; // Distance to cluster (inverted)
  accessRehearsal: number; // Plain access count
  episodeRelevance: number; // Connection to current goal
  rawSaliency: number; // v24c composite score
}


/**
 * Contradiction signal (v24a S74)
 *
 * Signals that a message is deprecated by newer contradictory content.
 * Enables detection of invalidated information across retention decisions.
 *
 * Session 74: Prepared for v24a ContradictionDetector integration.
 */
export interface ContradictionSignal extends SignalSource {
  signalType: "contradiction";
  contradictionScore: number; // 0-1, strength of contradiction detected
  deprecated: boolean; // Is this message deprecated?
  deprecatedBy: string[]; // Message IDs that deprecate this
  deprecates: string[]; // Message IDs that this deprecates
  temporalPrecedence: "older" | "newer" | "same";
  detectionMethod: "pattern" | "embedding"; // Heuristic used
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
         'timing_vs_content' | 'episode_saliency_vs_pattern_learning' | 'unknown';
  winnerId: string;
  loserId: string;
  winningSignal: string;
  losingSignal: string;
  scoreDifference: number;
  justification: string;
}

export interface UnifiedPriority {
  candidateId: string;
  priority: number; // 0-1 continuous (NOT binary keep/discard)
  primarySignal: string; // Which signal most influenced priority
  signalContributions: Record<string, number>; // Per-signal contribution
  confidence: number; // Combined confidence
  tradeOffs: TradeOff[]; // Specific trade-offs this candidate "won"
}

export const DEFAULT_UNIFIED_WEIGHTS = {
  variance: {
    high: 0.8,
    medium: 0.5,
    low: 0.3,
  },
  timing: {
    fresh: 0.4,
    stabilizing: 0.9, // Critical - approaching optimal window
    stable: 0.6,
    overlearned: 0.1,
  },
  convergence: {
    instant: 0.9,
    fast: 0.7,
    medium: 0.5,
    slow: 0.3,
    failed: 0.1,
  },
  saliency: {
    predErr: 0.35,
    coherence: 0.25,
    accessRehearsal: 0.20,
    episodeRelevance: 0.20,
  },
  contradiction: {
    deprecated: 0.1,
    valid: 0.9,
    neutral: 0.5,
  },
};

// Type alias for the weights structure
export type UnifiedWeights = typeof DEFAULT_UNIFIED_WEIGHTS;

/**
 * Unified Retention Scorer
 * 
 * Produces gradient-based priority scores (0-1) that enable:
 * 1. Transparent trade-off inspection
 * 2. Confidence-weighted signal fusion
 * 3. Multi-candidate ranking with explicit why-kept/why-discarded logs
 */
export class UnifiedRetentionScorer {
  private weights: typeof DEFAULT_UNIFIED_WEIGHTS;
  private signalHistory: RetentionSignal[] = [];
  
  constructor(weights: Partial<typeof DEFAULT_UNIFIED_WEIGHTS> = {}) {
    this.weights = this.mergeWeights(weights);
  }
  
  private mergeWeights(
    partial: Partial<typeof DEFAULT_UNIFIED_WEIGHTS>
  ): typeof DEFAULT_UNIFIED_WEIGHTS {
    return {
      variance: { ...DEFAULT_UNIFIED_WEIGHTS.variance, ...partial.variance },
      timing: { ...DEFAULT_UNIFIED_WEIGHTS.timing, ...partial.timing },
      convergence: { ...DEFAULT_UNIFIED_WEIGHTS.convergence, ...partial.convergence },
      saliency: { ...DEFAULT_UNIFIED_WEIGHTS.saliency, ...partial.saliency },
      contradiction: { ...DEFAULT_UNIFIED_WEIGHTS.contradiction, ...partial.contradiction },
    };
  }
  
  /**
   * Calculate unified priority for a single candidate
   */
  calculatePriority(candidate: RetentionCandidate): UnifiedPriority {
    const contributions: Record<string, number> = {};
    let totalWeight = 0;
    let totalConfidence = 0;
    let primarySignal = '';
    let primaryScore = 0;
    
    // Normalize and weight each signal type
    for (const signal of candidate.signals) {
      // Track signal for stats export
      this.signalHistory.push(signal);
      
      let score = 0;
      let weight = signal.confidence;
      
      switch (signal.signalType) {
        case 'variance':
          score = this.weights.variance[signal.category];
          contributions['variance'] = score * weight;
          break;
          
        case 'timing':
          score = this.weights.timing[signal.consolidationStatus];
          // Extra boost if approaching optimal window
          if (signal.consolidationStatus === 'stabilizing' && 
              Math.abs(signal.timeToOptimalRetrieval) < 5 * 60 * 1000) {
            score *= 1.2; // 20% boost if within 5 min of optimal
          }
          contributions['timing'] = score * weight;
          break;
          
        case 'convergence':
          score = this.weights.convergence[signal.convergenceSpeed];
          // Bonus for meta-learning efficiency
          score += signal.metaLearningScore * 0.1;
          contributions['convergence'] = score * weight;
          break;
          
        case 'saliency':
          // Weighted composite of saliency dimensions
          score = (signal.predErr * this.weights.saliency.predErr +
                   signal.coherence * this.weights.saliency.coherence +
                   signal.accessRehearsal * this.weights.saliency.accessRehearsal +
                   signal.episodeRelevance * this.weights.saliency.episodeRelevance);
          contributions['saliency'] = score * weight;
          break;
        case 'contradiction':
          // S73: Contradiction signal handling
          // Deprecated messages get severe penalty (0.1x)
          if (signal.deprecated) {
            score = 0.1; // hard deprecation
          } else if (signal.temporalPrecedence === 'newer') {
            score = 0.9; // newer contradiction gets boost
          } else {
            score = 0.7; // neutral contradiction
          }
          contributions['contradiction'] = score * weight;
          break;
      }
      
      totalWeight += weight;
      totalConfidence += signal.confidence;
      
      if (score * weight > primaryScore) {
        primaryScore = score * weight;
        primarySignal = signal.signalType;
      }
    }
    
    // Calculate final priority (0-1)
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
      tradeOffs: [], // Populated during batch ranking
    };
  }
  
  /**
   * Rank multiple candidates with explicit trade-off logging
   * 
   * The key insight: We can't know trade-offs until we see the competition.
   * This method compares pairs and logs explicit justifications.
   */
  rankWithTradeOffs(candidates: RetentionCandidate[]): UnifiedPriority[] {
    // Calculate individual priorities
    const priorities: UnifiedPriority[] = candidates.map(c => ({
      ...this.calculatePriority(c),
      tradeOffs: [],
    }));
    
    // Sort by priority descending
    priorities.sort((a, b) => b.priority - a.priority);
    
    // Log trade-offs between adjacent items in ranking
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
  
  /**
   * Identify the specific trade-off type between two candidates
   */
  private identifyTradeOff(
    winner: UnifiedPriority,
    loser: UnifiedPriority,
    candidates: RetentionCandidate[]
  ): TradeOff | null {
    const winnerCand = candidates.find(c => c.id === winner.candidateId)!;
    const loserCand = candidates.find(c => c.id === loser.candidateId)!;
    
    // Analyze signal contributions to identify trade-off type
    const wSignals = Object.entries(winner.signalContributions);
    const lSignals = Object.entries(loser.signalContributions);
    
    // Handle empty signal contributions
    if (wSignals.length === 0 || lSignals.length === 0) {
      return {
        type: 'unknown',
        winnerId: winner.candidateId,
        loserId: loser.candidateId,
        winningSignal: wSignals.length > 0 ? wSignals[0][0] : 'none',
        losingSignal: lSignals.length > 0 ? lSignals[0][0] : 'none',
        scoreDifference: winner.priority - loser.priority,
        justification: 'One or both candidates had no signal contributions',
      };
    }
    
    // Find primary disparity
    const winningSignal = wSignals.sort((a, b) => b[1] - a[1])[0][0];
    const losingSignal = lSignals.sort((a, b) => b[1] - a[1])[0][0];
    
    let type: TradeOff['type'] = 'variance_vs_convergence';
    let justification = '';
    
    // Classify based on competing signals
    if (winningSignal === 'saliency' && losingSignal === 'saliency') {
      const ageDiff = winnerCand.timestamp - loserCand.timestamp;
      type = 'age_vs_saliency';
      justification = ageDiff > 0 
        ? `Newer message with lower saliency kept over older high-saliency message (staffing: recency matters)`
        : `High-saliency retained despite age gap (staffing: content quality trumps age)`;
    } else if (winningSignal === 'timing' && losingSignal === 'saliency') {
      type = 'timing_vs_content';
      justification = 'Optimal retrieval window prioritized over raw content saliency';
    } else if (winningSignal === 'timing' && losingSignal !== 'timing') {
      type = 'fresh_vs_consolidated';
      justification = 'Stabilizing content prioritized over stable/consolidated';
    } else if (winningSignal === 'convergence' && losingSignal === 'variance') {
      type = 'variance_vs_convergence';
      justification = 'Fast-convergence pattern prioritized over high variance novelty';
    } else if (winningSignal === 'saliency' && losingSignal === 'convergence') {
      type = 'episode_saliency_vs_pattern_learning';
      justification = 'High episode saliency prioritized over slower pattern learning';
    } else {
      type = 'variance_vs_convergence';
      justification = `${winningSignal} signal dominated ${losingSignal} signal`;
    }
    
    return {
      type,
      winnerId: winner.candidateId,
      loserId: loser.candidateId,
      winningSignal,
      losingSignal,
      scoreDifference: winner.priority - loser.priority,
      justification,
    };
  }
  
  /**
   * Make retention decision with explicit token budget and trade-offs
   */
  decideRetention(
    candidates: RetentionCandidate[],
    tokenBudget: number,
    avgTokensPerCandidate: number = 500
  ): {
    keep: UnifiedPriority[];
    discard: UnifiedPriority[];
    tradeOffs: TradeOff[];
    stats: {
      totalCandidates: number;
      keptCount: number;
      usedTokens: number;
      savedTokens: number;
      tradeOffCount: number;
    };
  } {
    const ranked = this.rankWithTradeOffs(candidates);
    const maxToKeep = Math.max(1, Math.floor(tokenBudget / avgTokensPerCandidate));
    
    const keep = ranked.slice(0, Math.min(maxToKeep, ranked.length));
    const discard = ranked.slice(maxToKeep);
    const tradeOffs = ranked.flatMap(r => r.tradeOffs);
    
    const usedTokens = keep.length * avgTokensPerCandidate;
    
    return {
      keep,
      discard,
      tradeOffs,
      stats: {
        totalCandidates: candidates.length,
        keptCount: keep.length,
        usedTokens,
        savedTokens: tokenBudget - usedTokens,
        tradeOffCount: tradeOffs.length,
      },
    };
  }
  
  /**
   * Integrate with cold-start reconstruction
   * 
   * Converts reconstruction candidates to unified priorities
   * for consistent scoring across boot and runtime.
   */
  scoreForColdStart(reconstructedItems: {
    id: string;
    sourceSession: string;
    varianceScore: number;
    confidenceScore?: number;
    summary?: string;
  }[]): UnifiedPriority[] {
    const candidates: RetentionCandidate[] = reconstructedItems.map(item => ({
      id: item.id,
      content: item.summary || '',
      timestamp: Date.now(), // Reconstructed items treated as current
      estimatedTokens: 200,
      signals: [
        {
          agent: 'v24a',
          signalType: 'variance',
          value: item.varianceScore,
          confidence: item.confidenceScore || 0.7,
          varianceScore: item.varianceScore,
          boundaryDistance: item.varianceScore > 0.35 ? 0 : 1,
          category: item.varianceScore > 0.7 ? 'high' : 
                    item.varianceScore > 0.35 ? 'medium' : 'low',
        } as VarianceSignal,
      ],
    }));
    
    return this.rankWithTradeOffs(candidates);
  }
  
  /**
   * Export statistics for benchmarking/debugging
   */
  exportStats(): {
    totalSignals: number;
    signalTypeDistribution: Record<string, number>;
    averageConfidence: number;
    weightConfig: typeof DEFAULT_UNIFIED_WEIGHTS;
  } {
    const typeDist: Record<string, number> = {};
    let totalConfidence = 0;
    
    for (const signal of this.signalHistory) {
      typeDist[signal.signalType] = (typeDist[signal.signalType] || 0) + 1;
      totalConfidence += signal.confidence;
    }
    
    return {
      totalSignals: this.signalHistory.length,
      signalTypeDistribution: typeDist,
      averageConfidence: this.signalHistory.length > 0 
        ? totalConfidence / this.signalHistory.length 
        : 0,
      weightConfig: this.weights,
    };
  }
}

export default UnifiedRetentionScorer;
