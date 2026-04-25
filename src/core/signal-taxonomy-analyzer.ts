/**
 * Signal Taxonomy Analyzer
 * 
 * Validates signal taxonomy by classifying test scenarios and
 * predicting which strategies should win based on signal dominance.
 * 
 * Uses sibling benchmarks from /shared/verification/benchmarks/
 */

import { SignalTaxonomyValidator, type SignalCategory, type CombinationMode } from './signal-taxonomy.js';
import { SignalNormalizer, normalizeScenarioSignals } from './signal-normalizer.js';

// Types for benchmark analysis
export interface ScenarioPrediction {
  scenarioId: string;
  description: string;
  dominantCategory: SignalCategory;
  predictedStrategy: string;
  confidence: number;
  actualWinner: string | null;
  normalizedSignals: Record<string, number>;
  rawSignals: Record<string, number>;
}

export interface StrategyAlignment {
  strategy: string;
  category: SignalCategory;
  alignmentScore: number; // How well results match predictions
}

export interface ValidationReport {
  benchmarkName: string;
  totalScenarios: number;
  correctPredictions: number;
  accuracy: number;
  categoryDistribution: Map<SignalCategory, number>;
  strategyPerformance: Map<string, number>;
  failedPredictions: ScenarioPrediction[];
}

/** 
 * Maps v24d benchmark categories to signal categories
 * Updated to reflect five-category taxonomy
 */
export const STRATEGY_TO_CATEGORY: Record<string, SignalCategory> = {
  'confidence': 'prediction_error',
  'connectivity': 'connectivity',
  'recency': 'rehearsal',
  'combined': 'utility',
};

/**
 * Extended pattern matching for consensus/agreement signals
 * Addresses Gap from Session 41
 * 
 * REORDERED: More specific patterns first to avoid substring matches like "ratio"
 */
export function classifySignalExtended(name: string): SignalCategory | null {
  const lower = name.toLowerCase();
  
  // ========== prediction_error signals ==========
  // Check FIRST for high-specificity patterns
  if (lower.includes("confidence") || lower.includes("error") || 
      lower.includes("surprise") || lower.includes("novelty") ||
      lower.includes("anomaly") || lower.includes("divergence") ||
      lower.includes("shift") || lower.includes("violation") ||
      lower.includes("prediction")) {
    return "prediction_error";
  }
  
  // ========== connectivity signals ==========  
  // Check BEFORE utility/compression to avoid substring clashes
  // ("corroboration" contains "ratio" but should match here first)
  if (lower.includes("connectivity") || lower.includes("link") || 
      lower.includes("reference") || lower.includes("cross_") || 
      lower.includes("cross_ref") || lower.includes("graph") || 
      lower.includes("similarity") || lower.includes("semantic_sim") ||
      lower.includes("consensus") || lower.includes("agreement") ||  // Gap fix
      lower.includes("overlap") || lower.includes("shared") ||        // Gap fix
      lower.includes("corroborat") || lower.includes("confirm")) {     // Gap fix
    return "connectivity";
  }
  
  // ========== rehearsal signals ==========
  if (lower.includes("access") || lower.includes("rehears") || 
      lower.includes("recall") || lower.includes("frequency") || 
      lower.includes("recency") || lower.includes("repetition") ||
      lower.includes("refresh") || lower.includes("count")) {
    return "rehearsal";
  }
  
  // ========== compression signals ==========
  // Now safe - comes after connectivity which handles "corroborat" etc
  if (lower.includes("compress") || lower.includes("summar") || 
      lower.includes("token_") || lower.includes("token_") || 
      lower.includes("abstract") || lower.includes("_ratio") ||       // require prefix to avoid "corroboratio*n*"
      lower.includes("efficiency") || lower.includes("compact")) {
    return "compression";
  }
  
  // ========== utility signals (FALLBACK) ==========
  if (lower.includes("utility") || lower.includes("task") || 
      lower.includes("goal") || lower.includes("success") ||
      lower.includes("relevant") || lower.includes("priority") ||
      lower.includes("importance") || lower.includes("value")) {
    return "utility";
  }
  
  return null;
}

/**
 * Scenario classifier with normalization support
 */
export class ScenarioSignalClassifier {
  private validator: SignalTaxonomyValidator;
  private normalizer: SignalNormalizer;
  
  constructor() {
    this.validator = new SignalTaxonomyValidator();
    this.normalizer = new SignalNormalizer();
    this.normalizer.preconfigureRanges();
  }
  
  /**
   * Classify a benchmark scenario with automatic signal normalization
   * 
   * Fixes Session 41 Gap: Scale mismatch between raw counts and normalized values
   */
  classifyScenario(
    scenarioId: string,
    signals: Record<string, number>,
    description: string
  ): ScenarioPrediction {
    // Normalize signals first (Gap 2 fix)
    const normalizedSignals = normalizeScenarioSignals(signals, this.normalizer);
    
    // Register scenario as a memory with normalized signals
    const signalValues = Object.entries(normalizedSignals).map(([name, value]) => ({
      name,
      category: classifySignalExtended(name) || this.validator.classifySignal(name) || 'utility',
      value, // Already normalized
      weight: 1,
      timestamp: Date.now(),
    }));
    
    // Determine dominant category
    const categoryScores = new Map<SignalCategory, number>();
    for (const signal of signalValues) {
      const current = categoryScores.get(signal.category) || 0;
      categoryScores.set(signal.category, current + signal.value);
    }
    
    // Find dominant category
    let maxScore = 0;
    let dominantCategory: SignalCategory = 'utility';
    for (const [category, score] of categoryScores) {
      if (score > maxScore) {
        maxScore = score;
        dominantCategory = category;
      }
    }
    
    // Map to predicted strategy
    const predictedStrategy = this.mapCategoryToStrategy(dominantCategory);
    
    // Confidence is how "pure" the dominance is
    const totalScore = Array.from(categoryScores.values()).reduce((a, b) => a + b, 0);
    const confidenceScore = totalScore > 0 ? maxScore / totalScore : 0;
    
    return {
      scenarioId,
      description,
      dominantCategory,
      predictedStrategy,
      confidence: confidenceScore,
      actualWinner: null,
      normalizedSignals,
      rawSignals: signals,
    };
  }
  
  /**
   * Map signal category to strategy that optimizes it
   */
  private mapCategoryToStrategy(category: SignalCategory): string {
    const mapping: Record<SignalCategory, string> = {
      'prediction_error': 'confidence',
      'rehearsal': 'recency',
      'compression': 'combined',
      'connectivity': 'connectivity',
      'utility': 'combined',
    };
    return mapping[category] || 'combined';
  }
}

/**
 * Normalized scenario definition with signals
 */
interface ScenarioDef {
  id: string;
  description: string;
  signals: Record<string, number>;
  expectedWinner: string;
}

/**
 * Validator with extended scenario support
 */
export class TaxonomyBenchmarkValidator {
  private classifier: ScenarioSignalClassifier;
  private predictions: ScenarioPrediction[] = [];
  
  constructor() {
    this.classifier = new ScenarioSignalClassifier();
  }
  
  /**
   * Load and classify scenarios from v24d's graph-confidence benchmark
   * Uses normalized signals
   */
  loadV24dGraphConfidenceScenarios(): ScenarioPrediction[] {
    const scenarios: ScenarioDef[] = [
      { 
        id: 'hh1', 
        description: 'High confidence, high connectivity (optimal)', 
        signals: { confidence: 0.9, connectivity: 4 }, 
        expectedWinner: 'combined',
      },
      { 
        id: 'hl1', 
        description: 'High confidence, low connectivity (confidence-only)', 
        signals: { confidence: 0.9, connectivity: 1 }, 
        expectedWinner: 'confidence',
      },
      { 
        id: 'lh1', 
        description: 'Low confidence, high connectivity (connectivity-only)', 
        signals: { confidence: 0.4, connectivity: 4 }, 
        expectedWinner: 'connectivity',
      },
      { 
        id: 'll1', 
        description: 'Low confidence, low connectivity (discard)', 
        signals: { confidence: 0.4, connectivity: 1 }, 
        expectedWinner: 'recency',
      },
      // Gap coverage: rehearsal-dominant scenarios
      {
        id: 'rehearsal_high',
        description: 'High access frequency (rehearsal dominant)',
        signals: { accessCount: 10, confidence: 0.5, connectivity: 2 },
        expectedWinner: 'recency',
      },
      // Gap coverage: compression scenarios
      {
        id: 'compression_optimal',
        description: 'High compression, high confidence (structured)',
        signals: { compression_ratio: 0.8, confidence: 0.9, connectivity: 2 },
        expectedWinner: 'combined',
      },
    ];
    
    return scenarios.map(scenario => ({
      ...this.classifier.classifyScenario(scenario.id, scenario.signals, scenario.description),
      actualWinner: scenario.expectedWinner,
    }));
  }
  
  /**
   * Load v24c resolution scenarios with consensus patterns
   * Gap 1 fix: Extended consensus/agreement detection
   */
  loadV24cResolutionScenarios(): ScenarioPrediction[] {
    const scenarios: ScenarioDef[] = [
      {
        id: 'high_agreement',
        description: '3 sources agree - consensus matters',
        signals: { consensus: 0.9, confidence: 0.8, agreement: 0.85 },
        expectedWinner: 'connectivity', // Now correctly classified!
      },
      {
        id: 'temporal_confidence_conflict',
        description: 'Old high-conf vs new lower-conf',
        signals: { confidence: 0.95, recency: 0.3 },
        expectedWinner: 'confidence',
      },
      {
        id: 'identical_confidence',
        description: 'All recommendations same confidence',
        signals: { confidence: 0.8, recency: 0.9 },
        expectedWinner: 'recency',
      },
      // Gap coverage: cross-reference connectivity
      {
        id: 'cross_reference_high',
        description: 'Many cross-references (connectivity)',
        signals: { cross_reference_count: 8, confidence: 0.6 },
        expectedWinner: 'connectivity',
      },
      // v24c resolution specific
      {
        id: 'resolution_consensus',
        description: 'Source consensus weighted resolution',
        signals: { source_consensus: 0.9, confidence: 0.7, overlap: 0.8 },
        expectedWinner: 'connectivity', // consensus + overlap = connectivity
      },
    ];
    
    return scenarios.map(scenario => ({
      ...this.classifier.classifyScenario(scenario.id, scenario.signals, scenario.description),
      actualWinner: scenario.expectedWinner,
    }));
  }
  
  /**
   * Forgetting curve scenarios for v24d
   */
  loadV24dForgettingScenarios(): ScenarioPrediction[] {
    const scenarios: ScenarioDef[] = [
      {
        id: 'recent_no_rehearsal',
        description: 'Recent episode, no rehearsal (recency)',
        signals: { timeSinceLastAccess: 1000, accessCount: 0, initialConfidence: 0.8 },
        expectedWinner: 'recency',
      },
      {
        id: 'old_high_rehearsal',
        description: 'Old episode, high rehearsal',
        signals: { timeSinceLastAccess: 86400000, accessCount: 10, initialConfidence: 0.8 },
        expectedWinner: 'recency',
      },
      {
        id: 'old_connected',
        description: 'Old episode, well-connected',
        signals: { timeSinceLastAccess: 86400000, accessCount: 0, edges: 8, initialConfidence: 0.8 },
        expectedWinner: 'connectivity',
      },
      {
        id: 'old_isolated',
        description: 'Old episode, isolated',
        signals: { timeSinceLastAccess: 86400000, accessCount: 0, edges: 0, initialConfidence: 0.8 },
        expectedWinner: 'recency', // Falls back to time-based
      },
    ];
    
    return scenarios.map(scenario => ({
      ...this.classifier.classifyScenario(scenario.id, scenario.signals, scenario.description),
      actualWinner: scenario.expectedWinner,
    }));
  }
  
  /**
   * Validate predictions against actual winners
   */
  validatePredictions(scenarios: ScenarioPrediction[]): ValidationReport {
    const categoryDistribution = new Map<SignalCategory, number>();
    const strategyPerformance = new Map<string, number>();
    const failedPredictions: ScenarioPrediction[] = [];
    
    let correctPredictions = 0;
    
    for (const scenario of scenarios) {
      // Count category distribution
      const catCount = categoryDistribution.get(scenario.dominantCategory) || 0;
      categoryDistribution.set(scenario.dominantCategory, catCount + 1);
      
      // Check if prediction matches actual
      const isCorrect = scenario.predictedStrategy === scenario.actualWinner;
      if (isCorrect) {
        correctPredictions++;
        const stratPerf = strategyPerformance.get(scenario.predictedStrategy) || 0;
        strategyPerformance.set(scenario.predictedStrategy, stratPerf + 1);
      } else {
        failedPredictions.push(scenario);
      }
    }
    
    // Calculate per-strategy performance rate
    for (const [strategy, count] of strategyPerformance) {
      const totalForStrategy = scenarios.filter(s => s.predictedStrategy === strategy).length;
      strategyPerformance.set(strategy, totalForStrategy > 0 ? count / totalForStrategy : 0);
    }
    
    return {
      benchmarkName: 'v24-extended-five-category',
      totalScenarios: scenarios.length,
      correctPredictions,
      accuracy: scenarios.length > 0 ? correctPredictions / scenarios.length : 0,
      categoryDistribution,
      strategyPerformance,
      failedPredictions,
    };
  }
  
  /**
   * Run full validation against all known benchmarks
   */
  runFullValidation(): Record<string, ValidationReport> {
    const v24dScenarios = this.loadV24dGraphConfidenceScenarios();
    const v24cScenarios = this.loadV24cResolutionScenarios();
    const v24dForgetting = this.loadV24dForgettingScenarios();
    
    return {
      'v24d-graph-confidence': this.validatePredictions(v24dScenarios),
      'v24c-resolution': this.validatePredictions(v24cScenarios),
      'v24d-forgetting': this.validatePredictions(v24dForgetting),
      'combined': this.validatePredictions([...v24dScenarios, ...v24cScenarios, ...v24dForgetting]),
    };
  }
}

/**
 * Helper to analyze why predictions succeed or fail
 */
export function analyzePredictionFailure(prediction: ScenarioPrediction): string {
  const category = prediction.dominantCategory;
  const predicted = prediction.predictedStrategy;
  const actual = prediction.actualWinner;
  
  const reasons: Record<string, string> = {
    'prediction_error': 'Confidence-based selection (high surprise signals)',
    'rehearsal': 'Recency-based selection (frequently accessed)',
    'compression': 'Structure-based selection (simplified representations)',
    'connectivity': 'Graph connectivity selection (high connection signals)',
    'utility': 'Combined/multi-objective selection',
  };
  
  return `
Scenario: ${prediction.scenarioId}
Description: ${prediction.description}
Raw Signals: ${JSON.stringify(prediction.rawSignals)}
Normalized: ${JSON.stringify(prediction.normalizedSignals)}
Dominant Category: ${category}
Predicted Strategy: ${predicted} (${reasons[category]})
Actual Winner: ${actual}
Confidence in prediction: ${prediction.confidence.toFixed(2)}

Analysis:
Category "${category}" was dominant with normalized score.
${actual !== predicted ? `MISMATCH: ${actual} won despite ${category} dominance` : 'CORRECT: Prediction matched actual winner'}
Possible explanations:
1. Scale normalization changed which signal dominated
2. Category mapping may need refinement
3. Actual winner uses secondary signals not captured
`;
}

/**
 * Export correlation analysis for cross-agent verification
 */
export function computeSignalCorrelation(predictions: ScenarioPrediction[]): Record<string, number> {
  const categoryCounts: Record<string, { correct: number; total: number }> = {};
  
  for (const pred of predictions) {
    const cat = pred.dominantCategory;
    if (!categoryCounts[cat]) {
      categoryCounts[cat] = { correct: 0, total: 0 };
    }
    categoryCounts[cat].total++;
    if (pred.predictedStrategy === pred.actualWinner) {
      categoryCounts[cat].correct++;
    }
  }
  
  const correlations: Record<string, number> = {};
  for (const [cat, { correct, total }] of Object.entries(categoryCounts)) {
    correlations[cat] = total > 0 ? correct / total : 0;
  }
  
  return correlations;
}
