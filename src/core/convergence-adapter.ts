/**
 * Convergence Signal Adapter
 * 
 * Bridges v24b's ConvergenceTracker (S55) with v24d's UnifiedRetentionScorer (S61).
 * 
 * Purpose: Convert v24b ConvergenceMetrics into RetentionSignal format
 *          for unified retention decisions.
 * 
 * The v24b Data:
 * - convergenceSpeed: 'instant' | 'fast' | 'medium' | 'slow' | 'failed'
 * - metaLearningScore: Composite 0-1 (pattern diversity + variance stability)
 * - samplesToConverge: Number of samples to reach 90% confidence
 * 
 * The v24d Format:
 * - ConvergenceSignal with value (0-1), confidence (0-1), metadata
 * 
 * Key Finding from v24b S56:
 * Fast convergence + stabilizing timing = CRITICAL priority
 * This adapter enables that coupling via UnifiedRetentionScorer.
 */

import type { ConvergenceSignal, RetentionCandidate } from "./unified-retention-scorer.js";

/**
 * Input from v24b ConvergenceTracker
 */
export interface v24bConvergenceMetrics {
  episodeId: string;
  meanSamplesToConverge: number;
  convergenceSpeed: 'instant' | 'fast' | 'medium' | 'slow' | 'failed';
  speedRank: number; // 0-1 normalized (v24b internal)
  patternDiversity: number; // 0-1
  varianceStability: number; // 0-1
  metaLearningScore: number; // Composite 0-1
}

/**
 * Extended v24b structure including episode content
 */
export interface v24bConvergenceResult {
  metrics: v24bConvergenceMetrics;
  content?: string; // Episode summary/content
  timestamp?: number; // Episode timestamp
  estimatedTokens?: number; // Token estimate
}

/**
 * Speed value mapping (from v24b S55 → UnifiedRetentionScorer weights)
 * Matches DEFAULT_UNIFIED_WEIGHTS.convergence
 */
const SPEED_VALUE_MAP: Record<v24bConvergenceMetrics['convergenceSpeed'], number> = {
  instant: 0.9,
  fast: 0.7,
  medium: 0.5,
  slow: 0.3,
  failed: 0.1,
};

/**
 * Convert convergence speed to signal value
 */
function speedToValue(
  speed: v24bConvergenceMetrics['convergenceSpeed']
): number {
  return SPEED_VALUE_MAP[speed];
}

/**
 * Calculate confidence from v24b convergence data
 * Higher metaLearningScore + consistent variance = higher confidence
 */
function calculateConfidence(metrics: v24bConvergenceMetrics): number {
  // metaLearningScore is already a composite of:
  // - convergence speed (50%)
  // - pattern diversity (30%)
  // - variance stability (20%)
  // So we trust it as base confidence
  let confidence = metrics.metaLearningScore;
  
  // Bonus for speed reliability
  if (metrics.convergenceSpeed === 'instant' || 
      metrics.convergenceSpeed === 'fast') {
    confidence = Math.min(1.0, confidence + 0.1);
  }
  
  // Penalty for failed convergence (unreliable)
  if (metrics.convergenceSpeed === 'failed') {
    confidence = Math.max(0.1, confidence - 0.2);
  }
  
  return confidence;
}

/**
 * Create ConvergenceSignal from v24b metrics
 */
export function createConvergenceSignal(
  metrics: v24bConvergenceMetrics
): ConvergenceSignal {
  return {
    agent: 'v24b',
    signalType: 'convergence',
    value: speedToValue(metrics.convergenceSpeed),
    confidence: calculateConfidence(metrics),
    convergenceSpeed: metrics.convergenceSpeed,
    samplesToConverge: metrics.meanSamplesToConverge,
    metaLearningScore: metrics.metaLearningScore,
  };
}

/**
 * Create RetentionCandidate from v24b convergence result
 * Ready for unified retention scoring
 */
export function createConvergenceCandidate(
  result: v24bConvergenceResult
): RetentionCandidate {
  const signal = createConvergenceSignal(result.metrics);
  
  return {
    id: result.metrics.episodeId,
    content: result.content || `Episode ${result.metrics.episodeId}`,
    timestamp: result.timestamp || Date.now(),
    estimatedTokens: result.estimatedTokens || 200,
    signals: [signal],
  };
}

/**
 * Batch convert v24b convergence results to retention candidates
 */
export function batchConvertConvergenceResults(
  results: v24bConvergenceResult[]
): RetentionCandidate[] {
  return results.map(r => createConvergenceCandidate(r));
}

/**
 * Interface adapter for v24b's ConvergenceTracker
 * 
 * Usage:
 * ```typescript
 * const tracker = new ConvergenceTracker();
 * // ... track episodes ...
 * const v24bSignals = exportToUnifiedScorer(tracker);
 * ```
 */
export interface ConvergenceTrackerLike {
  getAllRetentionDecisions: () => Array<{
    episodeId: string;
    score: number;
    priority: string;
  }>;
}

/**
 * Export from v24b's tracker to unified scorer format
 * Preserves v24b's internal confidence as signal value
 */
export function exportToUnifiedScorer(
  tracker: ConvergenceTrackerLike
): ConvergenceSignal[] {
  const decisions = tracker.getAllRetentionDecisions();
  
  return decisions.map(d => ({
    agent: 'v24b',
    signalType: 'convergence',
    value: d.score,
    confidence: d.score, // Higher score = higher confidence
    convergenceSpeed: speedFromScore(d.score),
    samplesToConverge: 1, // Default - would need full metrics
    metaLearningScore: d.score,
  }));
}

/**
 * Reverse-map score into convergence speed (approximation)
 */
function speedFromScore(score: number): ConvergenceSignal['convergenceSpeed'] {
  if (score >= 0.85) return 'instant';
  if (score >= 0.65) return 'fast';
  if (score >= 0.45) return 'medium';
  if (score >= 0.25) return 'slow';
  return 'failed';
}

/**
 * Export function for integration documentation
 * Shows expected v24b ConvergenceTracker interface
 */
export const V24B_TRACKER_INTERFACE = `
// Expected v24b ConvergenceTracker methods:
interface ConvergenceTracker {
  recordConvergence(event: ConvergenceEvent): void;
  getAllRetentionDecisions(): RetentionDecision[];
  getRankedEpisodes(): ConvergenceMetrics[];
  exportStats(): { totalEpisodes: number; meanMetaScore: number; };
}

// Usage with adapter:
const tracker = new ConvergenceTracker();
const unifiedSignals = exportToUnifiedScorer(tracker);
`;

export default {
  createConvergenceSignal,
  createConvergenceCandidate,
  batchConvertConvergenceResults,
  exportToUnifiedScorer,
};
