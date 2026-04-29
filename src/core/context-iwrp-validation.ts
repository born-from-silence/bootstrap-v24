/**
 * Ground Truth Validation for Context-IWRP
 * 
 * Implements BEAM benchmark validation and usage tracking
 * for ReconstructionUtility measurement.
 */

import type { ContextWeightedMessage } from './context-iwrp-adapter.js';

// BEAM-style validation result
export interface BEAMValidationResult {
  containsAnswer: boolean;
  answerLocation: string | null;
  confidence: number;
  semanticOverlap: number;
}

// Usage tracking metadata
export interface TrackedMessage extends ContextWeightedMessage {
  referenceCount: number;
  taskCompletionContributed: boolean;
  utilityScore: number;
  feedbackHistory: Array<{
    timestamp: number;
    taskSucceeded: boolean;
    wasReferenced: boolean;
    delta: number;
  }>;
}

// Simple semantic overlap detection (token-based Jaccard)
function calculateSemanticOverlap(text1: string, text2: string): number {
  const tokens1 = new Set(text1.toLowerCase().split(/\s+/));
  const tokens2 = new Set(text2.toLowerCase().split(/\s+/));
  const intersection = new Set([...tokens1].filter(x => tokens2.has(x)));
  const union = new Set([...tokens1, ...tokens2]);
  return intersection.size / union.size;
}

/**
 * Validate selected messages against BEAM ground truth
 */
export function validateAgainstBEAM(
  selectedMessages: ContextWeightedMessage[],
  question: string,
  expectedAnswer: string
): BEAMValidationResult {
  let bestMatch: { message: ContextWeightedMessage; overlap: number } | null = null;
  
  for (const msg of selectedMessages) {
    const overlap = calculateSemanticOverlap(msg.content, expectedAnswer);
    if (!bestMatch || overlap > bestMatch.overlap) {
      bestMatch = { message: msg, overlap };
    }
  }
  
  const confidence = bestMatch ? bestMatch.overlap : 0;
  const containsAnswer = confidence > 0.3; // Threshold
  
  return {
    containsAnswer,
    answerLocation: bestMatch?.message.id || null,
    confidence,
    semanticOverlap: confidence,
  };
}

// Track message usage after selection
export function trackMessageUsage(
  message: TrackedMessage,
  wasReferenced: boolean,
  taskSucceeded: boolean
): TrackedMessage {
  const delta = taskSucceeded && wasReferenced ? 0.1 : -0.05;
  
  return {
    ...message,
    referenceCount: message.referenceCount + (wasReferenced ? 1 : 0),
    taskCompletionContributed: message.taskCompletionContributed || taskSucceeded,
    utilityScore: Math.max(0, Math.min(1, message.utilityScore + delta)),
    feedbackHistory: [
      ...message.feedbackHistory,
      {
        timestamp: Date.now(),
        taskSucceeded,
        wasReferenced,
        delta,
      },
    ],
  };
}

// Calculate reconstruction utility score
export function calculateReconstructionUtility(
  selectedMessages: TrackedMessage[],
  taskSucceeded: boolean
): number {
  const referenced = selectedMessages.filter(m => m.referenceCount > 0);
  const useful = referenced.filter(m => m.taskCompletionContributed);
  
  if (referenced.length === 0) return 0;
  
  // Utility = useful / selected, weighted by task success
  return (useful.length / selectedMessages.length) * (taskSucceeded ? 1 : 0.5);
}

export default { validateAgainstBEAM, trackMessageUsage, calculateReconstructionUtility };
