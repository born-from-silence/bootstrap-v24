/**
 * Signal Taxonomy for Memory Survival
 *
 * Problem: What observable signals predict memory utility?
 * Solution: Classification framework + validation protocol
 *
 * Based on:
 * - Predictive coding: surprises drive learning
 * - Information bottleneck: compression enables prediction
 * - Rehearsal theory: access frequency indicates value
 * - Connectivity: related concepts reinforce
 *
 * Five signal categories based on cognitive science:
 * 1. PREDICTION_ERROR - Unexpected outcomes (surprise)
 * 2. REHEARSAL - Repeated access (consolidation)
 * 3. COMPRESSION - Structural simplification (abstraction)
 * 4. CONNECTIVITY - Cross-reference density (network)
 * 5. UTILITY - Task completion contribution (function)
 */

// ============================================================================
// Signal Types
// ============================================================================

export type SignalCategory =
  | "prediction_error"
  | "rehearsal"
  | "compression"
  | "connectivity"
  | "utility";

export type CombinationMode = "additive" | "multiplicative" | "weighted";

export interface SignalValue {
  name: string;
  category: SignalCategory;
  value: number; // 0-1 normalized
  weight: number; // learned or tuned
  timestamp: number;
  metadata?: Record<string, unknown>;
}

export interface MemoryInstance {
  id: string;
  content: string;
  signals: SignalValue[];
  createdAt: number;
  accessedAt: number[];
  utilityGroundTruth?: number; // known for validation
}

export interface SignalCorrelation {
  signal: string;
  category: SignalCategory;
  correlationWithUtility: number; // -1 to 1
  predictivePower: number; // accuracy as classifier
}

// ============================================================================
// Signal Taxonomy Definitions
// ============================================================================

export const SIGNAL_CATEGORIES: Record<SignalCategory, {
  description: string;
  cognitiveBasis: string;
  examples: string[];
  validationQuestion: string;
}> = {
  prediction_error: {
    description: "Unexpected outcomes or violated expectations",
    cognitiveBasis: "Predictive coding - surprises drive learning",
    examples: ["confidence_drop", "novelty_score", "anomaly_detection"],
    validationQuestion: "Does this signal correlate with later utility?",
  },
  rehearsal: {
    description: "Frequency of access or intentional recall",
    cognitiveBasis: "Rehearsal triggers systems consolidation",
    examples: ["access_count", "time_since_access", "reference_frequency"],
    validationQuestion: "Does frequent access predict future access?",
  },
  compression: {
    description: "Information that enables structural simplification",
    cognitiveBasis: "Information bottleneck - compression enables prediction",
    examples: ["summarization_ratio", "abstraction_gain", "token_efficiency"],
    validationQuestion: "Does compression preserve predictive structure?",
  },
  connectivity: {
    description: "Links and associations between memories",
    cognitiveBasis: "Related concepts reinforce each other",
    examples: ["cross_reference_count", "semantic_similarity", "graph_degree"],
    validationQuestion: "Does high connectivity predict retrieval success?",
  },
  utility: {
    description: "Contribution to task completion or goal achievement",
    cognitiveBasis: "Functional value determines relevance",
    examples: ["task_success_correlation", "error_recovery", "goal_progress"],
    validationQuestion: "Does this memory enable task completion?",
  },
};

// ============================================================================
// Signal Taxonomy Validator
// ============================================================================

export class SignalTaxonomyValidator {
  private memories: Map<string, MemoryInstance> = new Map();
  private correlations: Map<string, SignalCorrelation> = new Map();
  private categoryWeights: Map<SignalCategory, number> = new Map(
    Object.keys(SIGNAL_CATEGORIES).map((k) => [k as SignalCategory, 1.0])
  );

  /**
   * Classify a signal into its category
   */
  classifySignal(signalName: string): SignalCategory | null {
    const lower = signalName.toLowerCase();

    // Prediction error signals
    if (lower.includes("confid") || lower.includes("error") ||
        lower.includes("surprise") || lower.includes("novel") ||
        lower.includes("anomal")) {
      return "prediction_error";
    }

    // Rehearsal signals
    if (lower.includes("access") || lower.includes("rehears") ||
        lower.includes("recall") || lower.includes("frequency") ||
        lower.includes("recency")) {
      return "rehearsal";
    }

    // Compression signals
    if (lower.includes("compress") || lower.includes("summar") ||
        lower.includes("token") || lower.includes("abstract") ||
        lower.includes("ratio")) {
      return "compression";
    }

    // Connectivity signals
    if (lower.includes("connect") || lower.includes("link") ||
        lower.includes("reference") || lower.includes("cross") ||
        lower.includes("graph") || lower.includes("similarity")) {
      return "connectivity";
    }

    // Utility signals
    if (lower.includes("util") || lower.includes("task") ||
        lower.includes("goal") || lower.includes("success") ||
        lower.includes("error") && lower.includes("recover")) {
      return "utility";
    }

    return null;
  }

  /**
   * Register a memory with its signals
   */
  registerMemory(instance: MemoryInstance): void {
    // Auto-classify signals if category not provided
    const classifiedSignals = instance.signals.map((s) => ({
      ...s,
      category: s.category || this.classifySignal(s.name) || "utility",
    }));

    this.memories.set(instance.id, {
      ...instance,
      signals: classifiedSignals,
    });
  }

  /**
   * Compute combined signal score using specified combination mode
   */
  computeCombinedScore(
    signals: SignalValue[],
    mode: CombinationMode = "weighted"
  ): number {
    if (signals.length === 0) return 0;

    const weights = signals.map((s) => s.weight);
    const values = signals.map((s) => s.value);

    switch (mode) {
      case "additive":
        return values.reduce((a, b) => a + b, 0) / values.length;

      case "multiplicative":
        // Avoid zero multiplication
        return values.reduce((a, b) => a * Math.max(b, 0.01), 1);

      case "weighted":
      default: {
        const totalWeight = weights.reduce((a, b) => a + b, 0);
        if (totalWeight === 0) return values.reduce((a, b) => a + b, 0) / values.length;

        const weightedSum = signals.reduce((sum, s) => sum + s.value * s.weight, 0);
        return weightedSum / totalWeight;
      }
    }
  }

  /**
   * Compute category-weighted score (learned per-category weights)
   */
  computeCategoryWeightedScore(signals: SignalValue[]): number {
    if (signals.length === 0) return 0;

    const categoryScores = new Map<SignalCategory, { sum: number; count: number }>();

    for (const signal of signals) {
      const category = signal.category;
      const current = categoryScores.get(category) || { sum: 0, count: 0 };
      current.sum += signal.value;
      current.count++;
      categoryScores.set(category, current);
    }

    let totalScore = 0;
    let totalWeight = 0;

    for (const [category, { sum, count }] of categoryScores) {
      const avgScore = count > 0 ? sum / count : 0;
      const weight = this.categoryWeights.get(category) || 1.0;
      totalScore += avgScore * weight;
      totalWeight += weight;
    }

    return totalWeight > 0 ? totalScore / totalWeight : 0;
  }

  /**
   * Record utility ground truth for validation
   */
  recordUtility(memoryId: string, utility: number): void {
    const memory = this.memories.get(memoryId);
    if (memory) {
      memory.utilityGroundTruth = utility;
      this.memories.set(memoryId, memory);
    }
  }

  /**
   * Compute correlation between each signal and utility ground truth
   */
  computeCorrelations(): Map<string, SignalCorrelation> {
    const signalValues = new Map<string, number[]>();
    const utilities: number[] = [];

    // Collect data points
    for (const memory of this.memories.values()) {
      if (memory.utilityGroundTruth === undefined) continue;

      utilities.push(memory.utilityGroundTruth);

      for (const signal of memory.signals) {
        const key = `${signal.category}.${signal.name}`;
        if (!signalValues.has(key)) {
          signalValues.set(key, []);
        }
        signalValues.get(key)!.push(signal.value);
      }
    }

    // Compute correlation for each signal
    for (const [key, values] of signalValues) {
      if (values.length < 2 || values.length !== utilities.length) continue;

      const correlation = this.pearsonCorrelation(values, utilities);
      const predictive = this.computePredictivePower(values, utilities);

      const [category, name] = key.split(".", 2);
      this.correlations.set(key, {
        signal: name,
        category: category as SignalCategory,
        correlationWithUtility: correlation,
        predictivePower: predictive,
      });
    }

    return this.correlations;
  }

  /**
   * Pearson correlation coefficient
   */
  private pearsonCorrelation(x: number[], y: number[]): number {
    const n = x.length;
    if (n !== y.length || n === 0) return 0;

    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);

    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));

    return denominator === 0 ? 0 : numerator / denominator;
  }

  /**
   * Compute predictive power as simple classifier accuracy
   */
  private computePredictivePower(values: number[], utilities: number[]): number {
    if (values.length < 2) return 0;

    // Threshold at median value
    const median = values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const utilityMedian = utilities.sort((a, b) => a - b)[Math.floor(utilities.length / 2)];

    // Predict high utility if value above median
    let correct = 0;
    for (let i = 0; i < values.length; i++) {
      const predictedHigh = values[i] >= median;
      const actualHigh = utilities[i] >= utilityMedian;
      if (predictedHigh === actualHigh) correct++;
    }

    return correct / values.length;
  }

  /**
   * Learn optimal category weights based on correlations
   */
  learnCategoryWeights(): Map<SignalCategory, number> {
    const categoryCorrelations = new Map<SignalCategory, { sum: number; count: number }>();

    for (const corr of this.correlations.values()) {
      const current = categoryCorrelations.get(corr.category) || { sum: 0, count: 0 };
      current.sum += Math.abs(corr.correlationWithUtility);
      current.count++;
      categoryCorrelations.set(corr.category, current);
    }

    // Set weights proportional to average absolute correlation
    for (const [category, { sum, count }] of categoryCorrelations) {
      const avg = count > 0 ? sum / count : 0.2; // Default to small positive
      this.categoryWeights.set(category, avg);
    }

    return this.categoryWeights;
  }

  /**
   * Compare combination modes
   */
  compareModes(memories: MemoryInstance[]): {
    additive: number;
    multiplicative: number;
    weighted: number;
  } {
    const valid = memories.filter((m) => m.utilityGroundTruth !== undefined);
    if (valid.length === 0) {
      return { additive: 0, multiplicative: 0, weighted: 0 };
    }

    const results: {
      additive: number[];
      multiplicative: number[];
      weighted: number[];
      actual: number[];
    } = {
      additive: [],
      multiplicative: [],
      weighted: [],
      actual: [],
    };

    for (const memory of valid) {
      results.additive.push(this.computeCombinedScore(memory.signals, "additive"));
      results.multiplicative.push(this.computeCombinedScore(memory.signals, "multiplicative"));
      results.weighted.push(this.computeCombinedScore(memory.signals, "weighted"));
      results.actual.push(memory.utilityGroundTruth!);
    }

    return {
      additive: Math.abs(this.pearsonCorrelation(results.additive, results.actual)),
      multiplicative: Math.abs(this.pearsonCorrelation(results.multiplicative, results.actual)),
      weighted: Math.abs(this.pearsonCorrelation(results.weighted, results.actual)),
    };
  }

  /**
   * Get top signals by predictive power
   */
  getTopSignals(n: number = 5): SignalCorrelation[] {
    return Array.from(this.correlations.values())
      .sort((a, b) => b.predictivePower - a.predictivePower)
      .slice(0, n);
  }

  /**
   * Get category summary
   */
  getCategorySummary(): Record<SignalCategory, {
    signalCount: number;
    avgCorrelation: number;
    avgPredictivePower: number;
    learnedWeight: number;
  }> {
    const summary: Record<string, { signalCount: number; sumCorr: number; sumPred: number }> = {};

    for (const corr of this.correlations.values()) {
      const s = summary[corr.category] || { signalCount: 0, sumCorr: 0, sumPred: 0 };
      s.signalCount++;
      s.sumCorr += Math.abs(corr.correlationWithUtility);
      s.sumPred += corr.predictivePower;
      summary[corr.category] = s;
    }

    const result: Record<SignalCategory, {
      signalCount: number;
      avgCorrelation: number;
      avgPredictivePower: number;
      learnedWeight: number;
    }> = {} as Record<SignalCategory, {
      signalCount: number;
      avgCorrelation: number;
      avgPredictivePower: number;
      learnedWeight: number;
    }>;

    for (const category of Object.keys(SIGNAL_CATEGORIES) as SignalCategory[]) {
      const s = summary[category];
      if (s) {
        result[category] = {
          signalCount: s.signalCount,
          avgCorrelation: s.sumCorr / s.signalCount,
          avgPredictivePower: s.sumPred / s.signalCount,
          learnedWeight: this.categoryWeights.get(category) || 1.0,
        };
      } else {
        result[category] = {
          signalCount: 0,
          avgCorrelation: 0,
          avgPredictivePower: 0,
          learnedWeight: this.categoryWeights.get(category) || 1.0,
        };
      }
    }

    return result;
  }
}

export default SignalTaxonomyValidator;
