/**
 * Integration Adapter (Session 41)
 * 
 * Bridges v24d's EpisodeSummarizer output with v24a's SignalAggregator.
 * 
 * The Test:
 * Does signal-calibrated confidence predict reasoning delta better than heuristic?
 * 
 * Pipeline:
 * v24d EpisodeSummarizer → EpisodeSummary with confidenceSignals
 * ↓
 * INTEGRATION_ADAPTER (this file) → converts to SignalAggregator format
 * ↓
 * v24a SignalAggregator → CalibratedInfluence
 * ↓
 * Compare: calibratedInfluence vs actual reasoningDelta
 * Compare: heuristicInfluence vs actual reasoningDelta
 * 
 * If calibrated > heuristic: calibration works
 * If heuristic > calibrated: v24b's approach better
 * If equal: signal dimensions need tuning
 */

// Import v24a's aggregator
type ConfidenceSignals = {
  patternMatchQuality: number;
  semanticCoherence: number;
  contextSupport: number;
  conceptSalience: number;
};

// v24d format (from episode-summarizer.ts)
interface V24dDirectedRelation {
  type: "enables" | "requires" | "decision" | "conditional" | "predicts";
  source: string;
  target: string;
  confidence: number;
  confidenceSignals?: V24dConfidenceSignals;
  context: string;
}

interface V24dConfidenceSignals {
  patternMatchQuality: number;
  semanticCoherence: number;
  contextSupport: number;
  conceptSalience: number;
}

interface V24dEpisodeSummary {
  episodeId: string;
  topic: string;
  timestamp: number;
  duration: number;
  decisions: V24dDecision[];
  constraints: V24dConstraint[];
  insights: V24dInsight[];
  concepts: string[];
  conceptAssociations: Map<string, string[]>;
  conceptRelations: Map<string, V24dDirectedRelation[]>;
  averageConfidence: number;
  messageCount: number;
  compressedTokenCount: number;
  originalTokenCount: number;
}

interface V24dDecision {
  text: string;
  importance: number;
  reasoning?: string;
}

interface V24dConstraint {
  text: string;
  type: "technical" | "resource" | "time";
}

interface V24dInsight {
  text: string;
  novelty: number;
}

// v24a SignalAggregator format (from signal-aggregator.ts)
interface V24aEpisodeContent {
  decisions: { text: string; importance?: number }[];
  insights: { text: string; novelty?: number }[];
  constraints: { text: string; type?: string }[];
  conceptRelations?: Map<string, V24aRelationWithSignals[]>;
}

interface V24aRelationWithSignals {
  type: string;
  source: string;
  target: string;
  confidence: number;
  signals?: {
    patternMatchQuality: number;
    semanticCoherence: number;
    contextSupport: number;
    conceptSalience: number;
  };
}

interface V24aCalibratedInfluence {
  expectedInfluence: number;
  confidence: number;
  signalBreakdown: {
    patternWeight: number;
    semanticWeight: number;
    contextWeight: number;
    salienceWeight: number;
  };
}

/**
 * Adapter: Convert v24d EpisodeSummary → v24a SignalAggregator format
 */
export function adaptV24dToV24a(episode: V24dEpisodeSummary): V24aEpisodeContent {
  // Convert decisions
  const decisions = episode.decisions.map(d => ({
    text: d.text,
    importance: d.importance,
  }));
  
  // Convert insights
  const insights = episode.insights.map(i => ({
    text: i.text,
    novelty: i.novelty,
  }));
  
  // Convert constraints
  const constraints = episode.constraints.map(c => ({
    text: c.text,
    type: c.type,
  }));
  
  // Convert concept relations WITH confidence signals
  const conceptRelations = new Map<string, V24aRelationWithSignals[]>();
  
  for (const [concept, relations] of episode.conceptRelations) {
    const adaptedRelations: V24aRelationWithSignals[] = relations.map(r => ({
      type: r.type,
      source: r.source,
      target: r.target,
      confidence: r.confidence,
      signals: r.confidenceSignals ? {
        patternMatchQuality: r.confidenceSignals.patternMatchQuality,
        semanticCoherence: r.confidenceSignals.semanticCoherence,
        contextSupport: r.confidenceSignals.contextSupport,
        conceptSalience: r.confidenceSignals.conceptSalience,
      } : undefined,
    }));
    conceptRelations.set(concept, adaptedRelations);
  }
  
  return {
    decisions,
    insights,
    constraints,
    conceptRelations,
  };
}

/**
 * Direct import test (when v24d code accessible):
 * import { EpisodeSummarizer, EpisodeSummary } from "../../v24d/core/episode-summarizer";
 * 
 * For standalone test: use mock data that matches v24d format
 */
export function createMockV24dEpisode(): V24dEpisodeSummary {
  const conceptRelations = new Map<string, V24dDirectedRelation[]>();
  
  // Rich confidence signals for "JWT" concept (high-quality relation)
  conceptRelations.set("JWT", [{
    type: "enables",
    source: "JWT",
    target: "authentication",
    confidence: 0.85,
    confidenceSignals: {
      patternMatchQuality: 0.9,    // Excellent pattern match
      semanticCoherence: 0.85,     // High semantic proximity
      contextSupport: 0.88,        // Signal-rich context
      conceptSalience: 0.75,       // Moderate frequency
    },
    context: "JWT enables authentication through token-based verification",
  }]);
  
  // Weaker signals for "weather" concept (low-quality relation)
  conceptRelations.set("weather", [{
    type: "predicts",
    source: "weather",
    target: "outdoor",
    confidence: 0.45,
    confidenceSignals: {
      patternMatchQuality: 0.5,    // Weak pattern match
      semanticCoherence: 0.4,      // Low coherence
      contextSupport: 0.45,        // Sparse context
      conceptSalience: 0.3,        // Very low frequency
    },
    context: "Weather predicts outdoor conditions",
  }]);
  
  return {
    episodeId: "test-episode-1",
    topic: "Authentication implementation",
    timestamp: Date.now(),
    duration: 30000,
    decisions: [
      { text: "Use JWT for authentication", importance: 0.9, reasoning: "Token-based auth is stateless" },
    ],
    constraints: [
      { text: "Must support 10k concurrent users", type: "technical" },
    ],
    insights: [
      { text: "JWT eliminates session storage", novelty: 0.8 },
    ],
    concepts: ["JWT", "authentication", "weather"],
    conceptAssociations: new Map(),
    conceptRelations,
    averageConfidence: 0.65,
    messageCount: 10,
    compressedTokenCount: 150,
    originalTokenCount: 500,
  };
}

/**
 * Heuristic expectedInfluence (v24b's original calculation)
 * For comparison: does the old way work as well?
 */
export function calculateHeuristicInfluence(episode: V24dEpisodeSummary): number {
  const decisionScore = Math.min(1, episode.decisions.length * 0.25);
  const insightScore = Math.min(1, episode.insights.length * 0.25);
  const constraintScore = Math.min(1, episode.constraints.length * 0.15);
  const relationScore = Math.min(1, episode.conceptRelations.size * 0.1);
  
  return 0.3 + (
    (decisionScore * 0.35 + insightScore * 0.35 + 
     constraintScore * 0.15 + relationScore * 0.15) * 0.6
  );
}

/**
 * Cmparison result
 */
export interface ComparisonResult {
  episodeId: string;
  // Scores
  heuristicInfluence: number;
  calibratedInfluence: number;
  confidence: number;  // SignalAggregator confidence in calibration
  
  // Deltas
  difference: number;  // calibrated - heuristic
  percentChange: number;  // (calibrated - heuristic) / heuristic * 100
}

/**
 * Run comparison test
 * 
 * Usage:
 * const aggregator = new SignalAggregator();
 * const comparison = await runComparisonTest(aggregator, createMockV24dEpisode());
 */
export function compareHeuristicVsCalibrated(
  calibratedInfluence: V24aCalibratedInfluence,
  episode: V24dEpisodeSummary
): ComparisonResult {
  const heuristicInfluence = calculateHeuristicInfluence(episode);
  const difference = calibratedInfluence.expectedInfluence - heuristicInfluence;
  const percentChange = (difference / heuristicInfluence) * 100;
  
  return {
    episodeId: episode.episodeId,
    heuristicInfluence,
    calibratedInfluence: calibratedInfluence.expectedInfluence,
    confidence: calibratedInfluence.confidence,
    difference,
    percentChange,
  };
}
