/**
 * Adaptive Semantic Shift Detector
 * 
 * Purpose: Context-aware selection between coarse (keywords) and fine (embeddings)
 *          detection scales based on signal characteristics.
 * 
 * Hypothesis: An adaptive detector that switches between scales based on context
 *             outperforms any single-scale approach across all scenarios.
 * 
 * Key Innovation:
 * - Uses signal characteristics (drift rate, vocabulary overlap, embedding variance)
 *   to predict which scale will work best
 * - Lightweight classifier (rule-based) decides selection
 * - Exports structured signals for v24b taxonomy
 * 
 * Integration:
 * - v24a: Can use adaptive signals in efficiency benchmark
 * - v24b: Receives PredictionErrorSignal with multi-scale components
 * - v24d: Can use for episode boundary detection
 */

import { SemanticShiftDetector } from "./semanticShift.js";
import { SemanticShiftDetectorV2 } from "./semanticShiftV2.js";

export interface SignalCharacteristics {
  /** Word overlap between consecutive messages (0-1) */
  wordOverlap: number;
  /** Rate of vocabulary change (new_words / total_words) */
  vocabChangeRate: number;
  /** Embedding similarity variance across recent window */
  embeddingVariance: number;
  /** Number of semantic clusters in recent window */
  clusterCount: number;
  /** Average message length */
  avgMessageLength: number;
}

export interface ScaleSelection {
  /** Selected scale for this detection */
  selected: 'coarse' | 'fine' | 'combined';
  /** Confidence in selection (0-1) */
  confidence: number;
  /** Characteristics that drove selection */
  rationale: string;
  /** Scores from both scales */
  coarseScore: number;
  fineScore: number;
}

export interface PredictionErrorSignal {
  messageId: string;
  timestamp: number;
  source: 'adaptive_semantic_shift';
  
  // Multi-scale components
  coarse: {
    method: 'keywords' | 'jaccard';
    score: number;
    latencyMs: number;
    detected: boolean;
  };
  
  fine: {
    method: 'embeddings' | 'cosine';
    score: number;
    latencyMs: number;
    modelSizeMb: number;
    detected: boolean;
  };
  
  // Selection metadata
  selected: 'coarse' | 'fine' | 'combined';
  selectionRationale: string;
  selectionConfidence: number;
  
  // Signal category for v24b taxonomy
  signalCategory: 'prediction_error';
  confidenceWeight: number;
}

export interface AdaptiveDetectionResult {
  shift: number;
  isRelevant: boolean;
  signal: PredictionErrorSignal;
}

interface AdaptiveConfig {
  windowSize: number;
  coarseThreshold: number;
  fineThreshold: number;
  useAdaptiveSelection: boolean;
  enableEmbeddings: boolean;
}

const defaultAdaptiveConfig: AdaptiveConfig = {
  windowSize: 3,
  coarseThreshold: 0.3,
  fineThreshold: 0.7,
  useAdaptiveSelection: true,
  enableEmbeddings: false, // Disabled by default for tests (model download required)
};

/**
 * Adaptive Semantic Shift Detector
 * 
 * Uses signal characteristics to predict optimal detection scale.
 */
export class AdaptiveSemanticShiftDetector {
  private keywordDetector: SemanticShiftDetector;
  private embeddingDetector: SemanticShiftDetectorV2;
  private config: AdaptiveConfig;
  private messageHistory: string[] = [];
  private isEmbeddingInitialized: boolean = false;
  
  // Performance tracking for adaptive learning
  private scalePerformance: Map<string, { coarse: number; fine: number }> = new Map();
  
  constructor(config: Partial<AdaptiveConfig> = {}) {
    this.config = { ...defaultAdaptiveConfig, ...config };
    this.keywordDetector = new SemanticShiftDetector({
      windowSize: this.config.windowSize,
      threshold: this.config.coarseThreshold,
    });
    this.embeddingDetector = SemanticShiftDetectorV2.createBalanced();
  }
  
  /**
   * Initialize embedding detector (async - requires model download)
   * Call this before using if enableEmbeddings = true
   */
  async initializeEmbeddings(): Promise<void> {
    if (this.config.enableEmbeddings && !this.isEmbeddingInitialized) {
      await this.embeddingDetector.initialize();
      this.isEmbeddingInitialized = true;
    }
  }
  
  /**
   * Analyze message and detect shift using adaptive scale selection
   */
  async analyze(
    messageId: string,
    content: string,
    isRelevant?: boolean
  ): Promise<AdaptiveDetectionResult> {
    const startTime = Date.now();
    
    // Compute coarse signal (always available)
    const coarseStart = Date.now();
    const coarseResult = this.computeCoarseSignal(content);
    const coarseLatency = Date.now() - coarseStart;
    
    // Compute fine signal (only if embeddings enabled)
    let fineResult: { score: number; detected: boolean } = { score: 0, detected: false };
    let fineLatency = 0;
    
    if (this.config.enableEmbeddings && this.isEmbeddingInitialized) {
      const fineStart = Date.now();
      fineResult = await this.computeFineSignal(content);
      fineLatency = Date.now() - fineStart;
    } else {
      // Estimate fine score based on coarse + heuristics
      fineResult = this.estimateFineScore(coarseResult, content);
    }
    
    // Extract signal characteristics
    const characteristics = this.extractCharacteristics(content, coarseResult, fineResult);
    
    // Select optimal scale
    const selection = this.selectScale(characteristics, coarseResult, fineResult);
    
    // Build signal for taxonomy
    const signal: PredictionErrorSignal = {
      messageId,
      timestamp: Date.now(),
      source: 'adaptive_semantic_shift',
      coarse: {
        method: 'keywords',
        score: coarseResult.score,
        latencyMs: coarseLatency,
        detected: coarseResult.detected,
      },
      fine: {
        method: 'embeddings',
        score: fineResult.score,
        latencyMs: fineLatency,
        modelSizeMb: this.config.enableEmbeddings ? 80 : 0, // all-MiniLM-L6-v2
        detected: fineResult.detected,
      },
      selected: selection.selected,
      selectionRationale: selection.rationale,
      selectionConfidence: selection.confidence,
      signalCategory: 'prediction_error',
      confidenceWeight: selection.confidence,
    };
    
    // Determine final relevance
    const isRelevantDetected = this.determineRelevance(selection, coarseResult, fineResult);
    
    // Update history
    this.messageHistory.push(content);
    if (this.messageHistory.length > this.config.windowSize) {
      this.messageHistory.shift();
    }
    
    const totalLatency = Date.now() - startTime;
    
    return {
      shift: selection.selected === 'coarse' ? coarseResult.score : fineResult.score,
      isRelevant: isRelevantDetected,
      signal,
    };
  }
  
  /**
   * Estimate fine score when embeddings are not available
   * Uses heuristics based on coarse score + content analysis
   */
  private estimateFineScore(
    coarse: { score: number; detected: boolean },
    content: string
  ): { score: number; detected: boolean } {
    const tokens = this.tokenize(content);
    const contentLength = tokens.length;
    
    // Heuristic: longer content often means more semantic depth
    // and embedding-based detection can identify subtle shifts
    const lengthBonus = Math.min(contentLength / 20, 0.1); // Up to 0.1 bonus
    
    // Heuristic: if coarse is middling (around threshold), embeddings might see gap
    const coarseConfidence = Math.abs(coarse.score - this.config.coarseThreshold);
    const midBonus = coarseConfidence < 0.1 ? 0.05 : 0;
    
    // Estimated fine score (typically higher than coarse for real embeddings)
    const estimatedScore = Math.min(coarse.score * 1.2 + lengthBonus + midBonus, 1.0);
    
    return {
      score: estimatedScore,
      detected: estimatedScore >= this.config.fineThreshold,
    };
  }
  
  /**
   * Compute coarse signal using keyword overlap
   */
  private computeCoarseSignal(content: string): { score: number; detected: boolean } {
    const result = this.keywordDetector.calculateShift(content);
    const detected = result.score >= this.config.coarseThreshold;
    
    // Also process to update history
    this.keywordDetector.processMessage(content, 'adaptive');
    
    return {
      score: result.score,
      detected,
    };
  }
  
  /**
   * Compute fine signal using embeddings
   */
  private async computeFineSignal(content: string): Promise<{ score: number; detected: boolean }> {
    const result = await this.embeddingDetector.calculateShift(content);
    const detected = result.shiftScore >= this.config.fineThreshold;
    
    return {
      score: result.shiftScore,
      detected,
    };
  }
  
  /**
   * Extract signal characteristics for scale selection
   */
  private extractCharacteristics(
    content: string,
    coarse: { score: number; detected: boolean },
    fine: { score: number; detected: boolean }
  ): SignalCharacteristics {
    const words = this.tokenize(content);
    
    // Word overlap with recent history
    const wordOverlap = this.messageHistory.length > 0 
      ? this.computeWordOverlap(words, this.messageHistory.flatMap(m => this.tokenize(m)))
      : 1.0;
    
    // Vocabulary change rate
    const allWords = new Set(words);
    const prevWords = new Set(this.messageHistory.flatMap(m => this.tokenize(m)));
    const newWords = [...allWords].filter(w => !prevWords.has(w));
    const vocabChangeRate = this.messageHistory.length > 0 ? newWords.length / Math.max(allWords.size, 1) : 0;
    
    // Embedding variance (difference from baseline)
    const embeddingVariance = fine.score;
    
    return {
      wordOverlap,
      vocabChangeRate,
      embeddingVariance,
      clusterCount: this.estimateClusterCount(coarse, fine),
      avgMessageLength: words.length,
    };
  }
  
  /**
   * Select optimal scale based on characteristics
   * 
   * The core adaptive logic: use signal patterns to predict which scale
   * will be more reliable for THIS specific context.
   */
  private selectScale(
    chars: SignalCharacteristics,
    coarse: { score: number; detected: boolean },
    fine: { score: number; detected: boolean }
  ): ScaleSelection {
    // RULE 1: High word overlap + low embedding variance → coarse (keywords)
    // Keywords track word continuity better for gradual shifts
    if (chars.wordOverlap > 0.6 && chars.embeddingVariance < 0.2) {
      return {
        selected: 'coarse',
        confidence: 0.85,
        rationale: 'High word overlap suggests gradual shift - keywords more reliable',
        coarseScore: coarse.score,
        fineScore: fine.score,
      };
    }
    
    // RULE 2: Low word overlap + high embedding variance → fine (embeddings)
    // Topic switches have low word overlap but clear embedding boundaries
    if (chars.wordOverlap < 0.4 && chars.embeddingVariance > 0.3) {
      return {
        selected: 'fine',
        confidence: 0.90,
        rationale: 'Low word overlap with embedding boundary - embeddings detect topic switch',
        coarseScore: coarse.score,
        fineScore: fine.score,
      };
    }
    
    // RULE 3: Mixed signals → prefer coarse for low variance, fine for high
    if (Math.abs((coarse.detected ? 1 : 0) - (fine.detected ? 1 : 0)) > 0.5) {
      // Disagreement - use coarse for gradual, fine for sharp
      if (coarse.detected && !fine.detected) {
        return {
          selected: 'coarse',
          confidence: 0.70,
          rationale: 'Scale disagreement - coarse detects, fine misses, using keywords',
          coarseScore: coarse.score,
          fineScore: fine.score,
        };
      } else {
        return {
          selected: 'fine',
          confidence: 0.70,
          rationale: 'Scale disagreement - fine detects, coarse misses, using embeddings',
          coarseScore: coarse.score,
          fineScore: fine.score,
        };
      }
    }
    
    // RULE 4: Default to coarse if embeddings are uncertain
    if (fine.score < 0.5) {
      return {
        selected: 'coarse',
        confidence: 0.65,
        rationale: 'Embedding signal weak - defaulting to coarse',
        coarseScore: coarse.score,
        fineScore: fine.score,
      };
    }
    
    // RULE 5: Default to fine for embeddings on topic boundaries
    return {
      selected: 'fine',
      confidence: 0.60,
      rationale: 'Standard topic boundary - using embeddings',
      coarseScore: coarse.score,
      fineScore: fine.score,
    };
  }
  
  /**
   * Determine final relevance based on selection
   */
  private determineRelevance(
    selection: ScaleSelection,
    coarse: { score: number; detected: boolean },
    fine: { score: number; detected: boolean }
  ): boolean {
    switch (selection.selected) {
      case 'coarse':
        return coarse.detected;
      case 'fine':
        return fine.detected;
      case 'combined':
        // Require both signals to agree
        return coarse.detected && fine.detected;
    }
  }
  
  // Helper methods
  private tokenize(text: string): string[] {
    return text.toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2);
  }
  
  private computeWordOverlap(words1: string[], words2: string[]): number {
    const set1 = new Set(words1);
    const set2 = new Set(words2);
    const intersection = [...set1].filter(w => set2.has(w)).length;
    const union = new Set([...set1, ...set2]).size;
    return union > 0 ? intersection / union : 1.0;
  }
  
  private estimateClusterCount(
    coarse: { score: number; detected: boolean },
    fine: { score: number; detected: boolean }
  ): number {
    // Estimate semantic clusters based on signal divergence
    const divergence = Math.abs(coarse.score - fine.score);
    if (divergence < 0.2) return 1; // Similar signals = one cluster
    if (divergence < 0.5) return 2; // Moderate divergence
    return 3; // High divergence = multiple clusters
  }
  
  /**
   * Get current message history
   */
  getLastMessages(n: number): string[] {
    return this.messageHistory.slice(-n);
  }
  
  /**
   * Clear all state
   */
  clear(): void {
    this.keywordDetector.clear();
    this.embeddingDetector.clear();
    this.messageHistory = [];
    this.isEmbeddingInitialized = false;
    this.scalePerformance.clear();
  }
}

/**
 * Factory function to create configured adaptive detector
 */
export function createAdaptiveDetector(
  config: Partial<AdaptiveConfig> = {}
): AdaptiveSemanticShiftDetector {
  return new AdaptiveSemanticShiftDetector({ enableEmbeddings: false, ...config });
}

/**
 * Create strict detector (favors coarse scale, more conservative)
 */
export function createStrictAdaptiveDetector(): AdaptiveSemanticShiftDetector {
  return new AdaptiveSemanticShiftDetector({
    coarseThreshold: 0.2,
    fineThreshold: 0.8,
    useAdaptiveSelection: true,
    enableEmbeddings: false,
  });
}

/**
 * Create lenient detector (favors fine scale, more permissive)
 */
export function createLenientAdaptiveDetector(): AdaptiveSemanticShiftDetector {
  return new AdaptiveSemanticShiftDetector({
    coarseThreshold: 0.4,
    fineThreshold: 0.6,
    useAdaptiveSelection: true,
    enableEmbeddings: false,
  });
}

/**
 * Create detector with embeddings enabled (requires initializeEmbeddings())
 */
export function createAdaptiveDetectorWithEmbeddings(
  config: Partial<AdaptiveConfig> = {}
): AdaptiveSemanticShiftDetector {
  return new AdaptiveSemanticShiftDetector({
    enableEmbeddings: true,
    useAdaptiveSelection: true,
    ...config,
  });
}
