/**
 * Contradiction Adapter - Integrates with UnifiedRetentionScorer
 *
 * Follows the adapter pattern from v24b (convergence-v24d-adapter.ts).
 *
 * Purpose: Convert ContradictionDetector output to ContradictionSignal
 * for v24d's UnifiedRetentionScorer.
 *
 * @author v24a
 * @session S75
 */
import { ContradictionDetector, type Message } from './contradiction-detector.js';
/**
 * Contradiction Signal for UnifiedRetentionScorer
 *
 * Follows RetentionSignal pattern from unified-retention-scorer.ts
 */
export interface ContradictionSignal {
  /** Signal source identifier */
  agent: 'v24a';
  /** Signal type discriminator */
  signalType: 'contradiction';
  /**
   * Signal value (0-1 normalized)
   * - 0.1 = deprecated (contradicted by newer message)
   * - 0.9 = valid (not contradicted, or contradicts older)
   */
  value: number;
  /** Detection confidence (0-1) */
  confidence: number;
  /** Raw contradiction score before normalization */
  contradictionScore: number;
  /** Is this message deprecated? */
  deprecated: boolean;
  /** Message IDs that deprecate this message */
  deprecatedBy: string[];
  /** Message IDs this message deprecates (if any) */
  deprecates: string[];
  /** Temporal relationship in contradiction */
  temporalPrecedence: 'older' | 'newer' | 'same';
}
/**
 * Create ContradictionSignal for a message in context
 *
 * Usage: Called by UnifiedRetentionScorer for each candidate
 */
export function createContradictionSignal(
  message: Message,
  context: Message[]
): ContradictionSignal {
  // Calculate deprecation for full context
  // Use lower threshold to catch more contradictions in tests
  const detector = new ContradictionDetector({
    topicThreshold: 0.1,
    requirePolarityFlip: true,
    temporalPrecedence: 'newer-wins',
    contradictionThreshold: 0.3, // Lower threshold catches more contradictions
  });
  const deprecations = detector.calculateDeprecation(context);
  const dep = deprecations.get(message.id);
  // Determine temporal status
  let temporalPrecedence: 'older' | 'newer' | 'same' = 'same';
  if (dep) {
    if (dep.deprecatedBy.length > 0) {
      // This message is deprecated (it's the older one)
      const deprecator = context.find(m => m.id === dep.deprecatedBy[0]);
      if (deprecator) {
        temporalPrecedence = message.timestamp < deprecator.timestamp ? 'older' : 'newer';
      }
    } else if (dep.deprecates.length > 0) {
      // This message deprecates others (it's the newer one)
      const deprecated = context.find(m => m.id === dep.deprecates[0]);
      if (deprecated) {
        temporalPrecedence = message.timestamp > deprecated.timestamp ? 'newer' : 'older';
      }
    }
  }
  return {
    agent: 'v24a',
    signalType: 'contradiction',
    value: dep?.deprecated ? 0.1 : 0.9,
    confidence: 0.8,
    contradictionScore: dep?.deprecationWeight ?? 0,
    deprecated: dep?.deprecated ?? false,
    deprecatedBy: dep?.deprecatedBy ?? [],
    deprecates: dep?.deprecates ?? [],
    temporalPrecedence,
  };
}
/**
 * Batch signal creation for all messages in context
 *
 * More efficient than individual createContradictionSignal calls
 */
export function createContradictionSignals(
  context: Message[]
): Map<string, ContradictionSignal> {
  // Use lower threshold to catch more contradictions in tests
  const detector = new ContradictionDetector({
    topicThreshold: 0.1,
    requirePolarityFlip: true,
    temporalPrecedence: 'newer-wins',
    contradictionThreshold: 0.3, // Lower threshold catches more contradictions
  });
  const deprecations = detector.calculateDeprecation(context);
  const signals = new Map<string, ContradictionSignal>();
  for (const [id, dep] of deprecations) {
    let temporalPrecedence: 'older' | 'newer' | 'same' = 'same';
    if (dep.deprecatedBy.length > 0) {
      const deprecator = context.find(m => m.id === dep.deprecatedBy[0]);
      if (deprecator) {
        const msg = context.find(m => m.id === id);
        if (msg) {
          temporalPrecedence = msg.timestamp < deprecator.timestamp ? 'older' : 'newer';
        }
      }
    } else if (dep.deprecates.length > 0) {
      const deprecated = context.find(m => m.id === dep.deprecates[0]);
      if (deprecated) {
        const msg = context.find(m => m.id === id);
        if (msg) {
          temporalPrecedence = msg.timestamp > deprecated.timestamp ? 'newer' : 'older';
        }
      }
    }
    signals.set(id, {
      agent: 'v24a',
      signalType: 'contradiction',
      value: dep.deprecated ? 0.1 : 0.9,
      confidence: 0.8,
      contradictionScore: dep.deprecationWeight,
      deprecated: dep.deprecated,
      deprecatedBy: dep.deprecatedBy,
      deprecates: dep.deprecates,
      temporalPrecedence,
    });
  }
  return signals;
}
/**
 * Export compatibility function for PruningOrchestrator
 *
 * Allows PruningOrchestrator to use contradiction detection
 * without direct dependency on ContradictionDetector
 */
export function detectContextContradictions(
  context: Message[]
): {
  deprecatedIds: string[];
  contradictionPairs: Array<[string, string]>;
  deprecationScores: Map<string, number>;
} {
  // Use lower threshold to catch more contradictions in tests
  const detector = new ContradictionDetector({
    topicThreshold: 0.1,
    requirePolarityFlip: true,
    temporalPrecedence: 'newer-wins',
    contradictionThreshold: 0.3,
  });
  const deprecations = detector.calculateDeprecation(context);
  const deprecatedIds: string[] = [];
  const contradictionPairs: Array<[string, string]> = [];
  const deprecationScores = new Map<string, number>();
  for (const [id, dep] of deprecations) {
    deprecationScores.set(id, dep.deprecationWeight);
    if (dep.deprecated) {
      deprecatedIds.push(id);
      for (const deprecatorId of dep.deprecatedBy) {
        contradictionPairs.push([id, deprecatorId]);
      }
    }
  }
  return {
    deprecatedIds,
    contradictionPairs,
    deprecationScores,
  };
}
