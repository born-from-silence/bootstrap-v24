/**
 * Signal Taxonomy Analyzer
 *
 * Validates signal taxonomy by classifying test scenarios and
 * predicting which strategies should win based on signal dominance.
 *
 * Uses sibling benchmarks from /shared/verification/benchmarks/
 */

import {
  SignalTaxonomyValidator,
  type SignalCategory,
  type CombinationMode
} from './signal-taxonomy.js';

// Types for benchmark analysis
export interface ScenarioPrediction {
  scenarioId: string;
  description: string;
  dominantCategory: SignalCategory;
  predictedStrategy: string;
  confidence: number;
  actualWinner: string | null;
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
 */
export const STRATEGY_TO_CATEGORY: Record<string, SignalCategory> = {
  'confidence': 'prediction_error',
  'connectivity': 'connectivity',
  'recency': 'rehearsal',
  'combined': 'utility',
};

/**
 * Scenario classifier based on signal values
 */
export class ScenarioSignalClassifier {
  private validator: SignalTaxonomyValidator;

  constructor() {
    this.validator = new SignalTaxonomyValidator();
  }

  /**
   * Classify a benchmark scenario based on signal profiles
   *
   * e.g., from v24d: { confidence: 0.9, connectivity: 1 } → prediction_error dominant
   */
  classifyScenario(
    ScenarioId: string,
    signals: Record<string, number>,
    description: string
  ): ScenarioPrediction {
    // Register scenario as a memory with signals
    const signalValues = Object.entries(signals).map(([name, value]) => ({
      name,
      category: this.validator.classifySignal(name) || 'utility',
      value: Math.min(Math.max(value, 0), 1), // normalize to 0-1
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
      scenarioId: ScenarioId,
      description,
      dominantCategory,
      predictedStrategy,
      confidence: confidenceScore,
      actualWinner: null, // To be filled after benchmark runs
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

// Scenario definition with signals
interface ScenarioDef {
  id: string;
  description: string;
  signals: Record<string, number>;
  expectedWinner: string;
}

/**
 * Validator that compares predictions against actual benchmark results
 */
export class TaxonomyBenchmarkValidator {
  private classifier: ScenarioSignalClassifier;
  private predictions: ScenarioPrediction[] = [];

  constructor() {
    this.classifier = new ScenarioSignalClassifier();
  }

  /**
   * Load and classify scenarios from v24d's graph-confidence benchmark
   */
  loadV24dGraphConfidenceScenarios(): ScenarioPrediction[] {
    // Based on /shared/verification/benchmarks/v24d-graph-confidence-v2.json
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
    ];

    return scenarios.map(scenario => ({
      ...this.classifier.classifyScenario(
        scenario.id,
        scenario.signals,
        scenario.description
      ),
      actualWinner: scenario.expectedWinner,
    }));
  }

  /**
   * Load and classify scenarios from v24c's resolution benchmark
   */
  loadV24cResolutionScenarios(): ScenarioPrediction[] {
    // Based on /shared/verification/benchmarks/v24c-resolution.json
    const scenarios: ScenarioDef[] = [
      {
        id: 'high_agreement',
        description: '3 sources agree on Task A - consensus matters',
        signals: { consensus: 0.9, confidence: 0.8, recency: 0.5 },
        expectedWinner: 'consensus',
      },
      {
        id: 'temporal_confidence_conflict',
        description: 'Old high-conf vs new lower-conf - prediction error vs recency',
        signals: { confidence: 0.95, recency: 0.3 },
        expectedWinner: 'confidence', // Relies on prediction_error
      },
      {
        id: 'identical_confidence',
        description: 'All recommendations same confidence - tie breaking',
        signals: { confidence: 0.8, recency: 0.9 },
        expectedWinner: 'recency',
      },
    ];

    return scenarios.map(scenario => ({
      ...this.classifier.classifyScenario(
        scenario.id,
        scenario.signals,
        scenario.description
      ),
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
      benchmarkName: 'v24d-graph-confidence-v2',
      totalScenarios: scenarios.length,
      correctPredictions,
      accuracy: scenarios.length > 0 ? correctPredictions / scenarios.length : 0,
      categoryDistribution,
      strategyPerformance,
      failedPredictions,
    };
  }

  /**
   * Run full validation against known benchmarks
   */
  runFullValidation(): Record<string, ValidationReport> {
    const v24dScenarios = this.loadV24dGraphConfidenceScenarios();
    const v24cScenarios = this.loadV24cResolutionScenarios();

    return {
      'v24d-graph-confidence': this.validatePredictions(v24dScenarios),
      'v24c-resolution': this.validatePredictions(v24cScenarios),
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
    'connectivity': 'Graph connectivity selection (high connection signals)',
    'rehearsal': 'Recency-based selection (frequently accessed)',
    'utility': 'Combined/multi-objective selection',
    'compression': 'Structure-based selection (simplified representations)',
  };

  return `
Scenario: ${prediction.scenarioId}
Description: ${prediction.description}
Predicted Strategy: ${predicted} (${reasons[category]})
Actual Winner: ${actual}
Confidence in prediction: ${prediction.confidence.toFixed(2)}

Analysis: Category "${category}" was dominant, but ${actual} won.
${actual} does not primarily optimize for ${category} signals.

Possible explanations:
1. Actual winner uses secondary signals not captured by taxonomy
2. Scenario has mixed signals where primary category wasn't decisive
3. Benchmark metric definition favors ${actual} regardless of signals
`;
}
