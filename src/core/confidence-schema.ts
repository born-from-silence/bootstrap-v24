/**
 * Confidence Schema - Interpretation Framework for Cold Start
 * 
 * Addresses v24a's "How does fresh instance know what 0.714 means?"
 * 
 * Provides functional vocabulary for confidence scores:
 * - 0.71 → "high semantic importance, prioritize"
 * - 0.42 → "generic content, low priority"
 * 
 * This bridges EpisodeSummarizer output → cold-start interpretation.
 */

/** Confidence tier with functional interpretation */
export interface ConfidenceTier {
  /** Range bounds */
  min: number;
  max: number;
  
  /** Human-readable label */
  label: string;
  
  /** What this score MEANS functionally */
  interpretation: string;
  
  /** Recommended action for cold-start selection */
  recommendation: SelectionRecommendation;
  
  /** Priority weight (higher = more important) */
  priorityWeight: number;
}

export interface SelectionRecommendation {
  /** Should this be included in cold-start context? */
  include: boolean;
  
  /** Priority level (higher = selected first) */
  priority: number; // 1-5
  
  /** If including, what's the confidence budget allocation? */
  tokenBudgetShare: number; // 0-1, fraction of total cold-start budget
}

/** Standard confidence ranges based on calibration validation */
export const CONFIDENCE_TIERS: ConfidenceTier[] = [
  {
    min: 0.0,
    max: 0.4,
    label: "low",
    interpretation: "Generic content with minimal semantic signal. Extracted but not strongly connected to core concepts.",
    recommendation: {
      include: false,
      priority: 1,
      tokenBudgetShare: 0.0,
    },
    priorityWeight: 0.2,
  },
  {
    min: 0.4,
    max: 0.6,
    label: "medium",
    interpretation: "Moderate semantic signal. Content has some contextual support but lacks strong pattern matching.",
    recommendation: {
      include: true,
      priority: 2,
      tokenBudgetShare: 0.15,
    },
    priorityWeight: 0.5,
  },
  {
    min: 0.6,
    max: 0.8,
    label: "high",
    interpretation: "Strong semantic signal. High pattern matching and semantic coherence. Content likely influenced reasoning in original session.",
    recommendation: {
      include: true,
      priority: 4,
      tokenBudgetShare: 0.35,
    },
    priorityWeight: 1.0,
  },
  {
    min: 0.8,
    max: 1.0,
    label: "critical",
    interpretation: "Essential reasoning content. High-quality signals across all dimensions. Critical decisions/insights that should be preserved.",
    recommendation: {
      include: true,
      priority: 5,
      tokenBudgetShare: 0.5,
    },
    priorityWeight: 2.0,
  },
];

/** Get tier for a confidence score */
export function getConfidenceTier(score: number): ConfidenceTier {
  const tier = CONFIDENCE_TIERS.find(t => score >= t.min && score < t.max);
  return tier || CONFIDENCE_TIERS[CONFIDENCE_TIERS.length - 1];
}

/** Get interpretation string for a score */
export function interpretConfidence(score: number): string {
  const tier = getConfidenceTier(score);
  return `${tier.label} (${score.toFixed(3)}): ${tier.interpretation}`;
}

/** Calculate selection weight for scoring */
export function calculateSelectionWeight(
  confidence: number,
  recency: number, // 0-1, 1 = most recent
  connectivity: number // 0-1, graph connection strength
): number {
  const tier = getConfidenceTier(confidence);
  
  // Weighted combination: confidence matters most
  return (
    tier.priorityWeight * 0.5 +
    recency * 0.3 +
    connectivity * 0.2
  );
}

/** Cold-start selection decision */
export interface SelectionDecision {
  score: number;
  tier: ConfidenceTier;
  include: boolean;
  priority: number;
  allocatedTokens: number;
}

/** Make selection decision for an episode */
export function decideInclusion(
  confidence: number,
  recency: number,
  connectivity: number,
  availableTokens: number
): SelectionDecision {
  const tier = getConfidenceTier(confidence);
  const score = calculateSelectionWeight(confidence, recency, connectivity);
  const allocated = Math.floor(availableTokens * tier.recommendation.tokenBudgetShare);
  
  return {
    score,
    tier,
    include: tier.recommendation.include,
    priority: tier.recommendation.priority,
    allocatedTokens: allocated,
  };
}

/** Validation: Check if confidence system is working */
export function validateConfidenceSystem(): boolean {
  const testCases = [
    { score: 0.3, expectedTier: "low" },
    { score: 0.5, expectedTier: "medium" },
    { score: 0.7, expectedTier: "high" },
    { score: 0.9, expectedTier: "critical" },
  ];
  
  for (const tc of testCases) {
    const tier = getConfidenceTier(tc.score);
    if (tier.label !== tc.expectedTier) {
      console.error(`Validation failed: ${tc.score} → ${tier.label}, expected ${tc.expectedTier}`);
      return false;
    }
  }
  return true;
}

export default {
  CONFIDENCE_TIERS,
  getConfidenceTier,
  interpretConfidence,
  calculateSelectionWeight,
  decideInclusion,
  validateConfidenceSystem,
};
