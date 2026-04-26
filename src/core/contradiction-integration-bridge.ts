/**
 * Contradiction Integration Bridge (S76)
 * 
 * Bridges v24a S75 ContradictionDetector with v24d S73b UnifiedRetentionScorer.
 * 
 * Implements the adapter pattern: imports v24a's detector, exports for unified retention.
 * Session 76: Final integration of 5th signal dimension.
 */

import {
  ContradictionDetector,
  type Message,
} from "./contradiction-detector-v24a.js";

import type {
  ContradictionSignal as V24dContradictionSignal,
  RetentionCandidate,
} from "./unified-retention-scorer.js";

/**
 * Message format from RetentionCandidate
 */
interface CandidateMessage {
  id: string;
  content: string;
  timestamp?: number;
}

/**
 * Create v24d-compatible contradiction signal from v24a's detector
 * 
 * Usage: In UnifiedRetentionScorer, call for each candidate
 */
export function createV24dContradictionSignal(
  candidate: RetentionCandidate,
  detector: ContradictionDetector,
  candidates: RetentionCandidate[]
): V24dContradictionSignal {
  // Convert candidates to v24a Message format
  const messages: Message[] = candidates.map(c => ({
    id: c.id,
    content: c.content,
    timestamp: c.timestamp,
  }));

  // Get deprecation info
  const deprecations = detector.calculateDeprecation(messages);
  const deprecation = deprecations.get(candidate.id);

  // Calculate pairwise contradiction scores
  const contradictionScores: Array<{ id: string; score: number }> = [];
  for (const other of candidates) {
    if (other.id === candidate.id) continue;
    const score = detector.detectContradiction(
      { id: candidate.id, content: candidate.content, timestamp: candidate.timestamp },
      { id: other.id, content: other.content, timestamp: other.timestamp }
    );
    if (score.score > 0) {
      contradictionScores.push({ id: other.id, score: score.score });
    }
  }

  // Determine deprecation relationships
  const deprecatedBy: string[] = [];
  const deprecates: string[] = [];

  for (const score of contradictionScores) {
    const otherCandidate = candidates.find(c => c.id === score.id);
    if (!otherCandidate) continue;

    if (candidate.timestamp > otherCandidate.timestamp) {
      deprecates.push(score.id);
    } else {
      deprecatedBy.push(score.id);
    }
  }

  // Determine value and temporal precedence
  const deprecated = deprecation?.deprecated ?? false;
  const temporalPrecedence: "older" | "newer" | "same" = deprecated
    ? "older"
    : deprecates.length > 0
      ? "newer"
      : "same";

  const value = deprecated ? 0.1 : deprecates.length > 0 ? 0.9 : 0.7;
  const maxScore = contradictionScores.length > 0
    ? Math.max(...contradictionScores.map(s => s.score))
    : 0;

  return {
    agent: "v24a",
    signalType: "contradiction",
    value,
    confidence: 0.6 + (maxScore * 0.3),
    contradictionScore: maxScore,
    deprecated,
    deprecatedBy,
    deprecates,
    temporalPrecedence,
    detectionMethod: maxScore > 0.5 ? "pattern" : "embedding",
  };
}

/**
 * Batch create signals for all candidates
 */
export function createAllContradictionSignals(
  candidates: RetentionCandidate[],
  detector: ContradictionDetector
): Map<string, V24dContradictionSignal> {
  const signals = new Map<string, V24dContradictionSignal>();

  for (const candidate of candidates) {
    try {
      const signal = createV24dContradictionSignal(candidate, detector, candidates);
      signals.set(candidate.id, signal);
    } catch (e) {
      // Fallback: neutral signal
      signals.set(candidate.id, {
        agent: "v24a",
        signalType: "contradiction",
        value: 0.7,
        confidence: 0.5,
        contradictionScore: 0,
        deprecated: false,
        deprecatedBy: [],
        deprecates: [],
        temporalPrecedence: "same",
        detectionMethod: "pattern",
      });
    }
  }

  return signals;
}

/**
 * Re-export v24a's detector for easy access
 */
export { ContradictionDetector } from "./contradiction-detector-v24a.js";

/**
 * Integration constants
 */
export const CONTRADICTION_INTEGRATION = {
  version: "S76",
  detectorSource: "v24a S75",
  scorerTarget: "v24d S73b",
  signalsSupported: 5,
  deprecatedValue: 0.1,
  validValue: 0.9,
  neutralValue: 0.7,
} as const;
