/**
 * SurprisalRanker: Information-theoretic ranking for optimal forgetting
 * 
 * Core insight from Session 50 research:
 * - High surprisal = high prediction error = high information = worth preserving
 * - Low surprisal = predictable = candidate for compression
 * 
 * Two surprisal sources:
 * 1. Vocabulary surprisal (v24a): pattern density as vocabulary prediction error
 * 2. Structural surprisal (v24c): scale disagreement as multi-scale prediction error
 */

/**
 * Input data for surprisal calculation
 */
export interface SurprisalInput {
  messageId: string;
  content?: string;
  scenario: string;
  
  // From v24a Session 51: vocabulary surprisal (pattern density)
  vocabularySurprisal: number;
  
  // From v24c Session 12: structural surprisal (disagreement)
  structuralSurprisal?: number;
  ambiguityType?: 'gradual' | 'sharp' | 'complex';
  
  // From v24b Session 45: ground truth
  ablationUtility?: number;
  
  // Additional metadata
  coarseScore?: number;
  fineScore?: number;
}

/**
 * Correlation statistics
 */
export interface CorrelationResult {
  pearson: number;
  spearman: number;
  rSquared: number;
  count: number;
  pValue?: number;
}

/**
 * Combined surprisal output
 */
export interface SurprisalScore {
  messageId: string;
  vocabularySurprisal: number;
  structuralSurprisal: number;
  combinedSurprisal: number;
  ambiguityType?: string;
  estimatedUtility?: number;
}

/**
 * Ranker configuration
 */
export interface RankerConfig {
  vocabularyWeight: number;
  structuralWeight: number;
  useAmbiguityBoost: boolean;
}

const DEFAULT_CONFIG: RankerConfig = {
  vocabularyWeight: 0.5,
  structuralWeight: 0.5,
  useAmbiguityBoost: true
};

export class SurprisalRanker {
  private config: RankerConfig;
  
  constructor(config: Partial<RankerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }
  
  /**
   * Calculate combined surprisal from vocabulary and structural components
   * 
   * Formula: (w_vocab * vocab_surprisal) + (w_struct * struct_surprisal)
   * 
   * Boosts structural surprisal based on ambiguity type:
   * - 'complex': × 1.2 (highest information)
   * - 'sharp': × 1.1 (topic boundary)
   * - 'gradual': × 0.9 (detected but subtle)
   * - undefined: × 1.0 (no classification)
   */
  calculateCombinedSurprisal(input: SurprisalInput): number {
    const vocab = Math.max(0, Math.min(1, input.vocabularySurprisal));
    const structural = input.structuralSurprisal !== undefined
      ? Math.max(0, Math.min(1, input.structuralSurprisal))
      : 0.5; // Neutral default if not provided
    
    let weightedStructural = structural;
    
    if (this.config.useAmbiguityBoost && input.ambiguityType) {
      const boost = {
        'complex': 1.2,
        'sharp': 1.1,
        'gradual': 0.9
      }[input.ambiguityType] ?? 1.0;
      
      weightedStructural = Math.min(1, structural * boost);
    }
    
    return (
      this.config.vocabularyWeight * vocab +
      this.config.structuralWeight * weightedStructural
    );
  }
  
  /**
   * Score a batch of messages
   */
  scoreBatch(inputs: SurprisalInput[]): SurprisalScore[] {
    return inputs.map(input => ({
      messageId: input.messageId,
      vocabularySurprisal: input.vocabularySurprisal,
      structuralSurprisal: input.structuralSurprisal ?? 0.5,
      combinedSurprisal: this.calculateCombinedSurprisal(input),
      ambiguityType: input.ambiguityType,
      estimatedUtility: this.estimateUtility(input)
    }));
  }
  
  /**
   * Estimate utility from surprisal
   * Simple linear model: utility = 0.3 + 0.6 * surprisal
   * (Calibrated from cognitive science research on surprisal→encoding)
   */
  estimateUtility(input: SurprisalInput): number {
    const surprisal = this.calculateCombinedSurprisal(input);
    // Baseline 0.3, scales up to 0.9
    return Math.min(1.0, 0.3 + 0.6 * surprisal);
  }
  
  /**
   * Calculate Pearson correlation coefficient
   */
  private calculatePearson(x: number[], y: number[]): number {
    const n = x.length;
    if (n === 0 || n !== y.length) return 0;
    
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((total, xi, i) => total + xi * y[i], 0);
    const sumX2 = x.reduce((total, xi) => total + xi * xi, 0);
    const sumY2 = y.reduce((total, yi) => total + yi * yi, 0);
    
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt(
      (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY)
    );
    
    return denominator === 0 ? 0 : numerator / denominator;
  }
  
  /**
   * Calculate Spearman rank correlation
   */
  private calculateSpearman(x: number[], y: number[]): number {
    const n = x.length;
    if (n === 0 || n !== y.length) return 0;
    
    // Create rank arrays
    const rankX = this.getRanks(x);
    const rankY = this.getRanks(y);
    
    // Pearson on ranks = Spearman
    return this.calculatePearson(rankX, rankY);
  }
  
  /**
   * Get ranks for an array (1-indexed, handles ties)
   */
  private getRanks(arr: number[]): number[] {
    const indexed = arr.map((val, idx) => ({ val, idx }));
    indexed.sort((a, b) => a.val - b.val);
    
    const ranks = new Array(arr.length);
    let currentRank = 1;
    
    for (let i = 0; i < indexed.length; i++) {
      if (i > 0 && indexed[i].val === indexed[i - 1].val) {
        // Handle ties with average rank
        let tieEnd = i;
        while (tieEnd < indexed.length && indexed[tieEnd].val === indexed[i].val) {
          tieEnd++;
        }
        const avgRank = (currentRank + tieEnd) / 2;
        for (let j = i - 1; j < tieEnd; j++) {
          ranks[indexed[j].idx] = avgRank;
        }
        currentRank = tieEnd + 1;
        i = tieEnd - 1;
      } else {
        ranks[indexed[i].idx] = currentRank;
        currentRank++;
      }
    }
    
    return ranks;
  }
  
  /**
   * Correlate surprisal with ground truth utility
   * 
   * Returns correlations for:
   * - vocabularySurprisal vs utility
   * - structuralSurprisal vs utility
   * - combinedSurprisal vs utility
   */
  calculateUtilityCorrelation(
    inputs: SurprisalInput[]
  ): {
    vocabulary: CorrelationResult;
    structural: CorrelationResult;
    combined: CorrelationResult;
  } {
    const vocab = inputs.map(i => i.vocabularySurprisal);
    const struct = inputs.map(i => i.structuralSurprisal ?? 0.5);
    const combined = inputs.map(i => this.calculateCombinedSurprisal(i));
    const utilities = inputs.map(i => i.ablationUtility ?? 0.5);
    
    return {
      vocabulary: {
        pearson: this.calculatePearson(vocab, utilities),
        spearman: this.calculateSpearman(vocab, utilities),
        rSquared: Math.pow(this.calculatePearson(vocab, utilities), 2),
        count: inputs.length
      },
      structural: {
        pearson: this.calculatePearson(struct, utilities),
        spearman: this.calculateSpearman(struct, utilities),
        rSquared: Math.pow(this.calculatePearson(struct, utilities), 2),
        count: inputs.filter(i => i.structuralSurprisal !== undefined).length
      },
      combined: {
        pearson: this.calculatePearson(combined, utilities),
        spearman: this.calculateSpearman(combined, utilities),
        rSquared: Math.pow(this.calculatePearson(combined, utilities), 2),
        count: inputs.length
      }
    };
  }
  
  /**
   * Get retention priority ranking
   * Returns message IDs sorted by combined surprisal (highest first)
   */
  getRetentionPriority(inputs: SurprisalInput[]): string[] {
    const scored = this.scoreBatch(inputs);
    scored.sort((a, b) => b.combinedSurprisal - a.combinedSurprisal);
    return scored.map(s => s.messageId);
  }
}

export default SurprisalRanker;
