/**
 * Importance-Weighted Reservoir Pruning (IWRP)
 * 
 * Novel contribution: FSRS-inspired predicted utility + weighted reservoir sampling
 * 
 * Unlike recency-based pruning (FIFO/LRU), calculates per-message importance
 * using proxy Fisher Information (EWC metaphor) without gradients.
 * 
 * References:
 * - FSRS: open-spaced-repetition.github.io
 * - EWC: Kirkpatrick et al. "Overcoming Catastrophic Forgetting"
 * - A-Chao: Efraimidis & Spirakis 2006
 */

import type { EpistemicMetadata } from "./epistemic-memory.js";

export interface MessageFeatures {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  
  // Dynamic features (updated during conversation)
  accessCount: number;
  lastAccessTime: number;
  bridgeCount: number;  // Cross-references from other messages
  responseEntropy: number;  // Information gain from responses
}

export interface ComputedFeatures {
  // Normalized features [0, 1]
  frequencyScore: number;
  coherenceScore: number;
  informationGain: number;
  bridgeScore: number;
  temporalDecay: number;
}

export interface ImportanceWeights {
  frequency: number;    // α: proven utility
  coherence: number;    // β: discourse centrality
  information: number;  // γ: surprise/entropy
  bridge: number;       // δ: linking power
  decay: number;        // ε: temporal relevance
}

export const DEFAULT_WEIGHTS: ImportanceWeights = {
  frequency: 0.30,
  coherence: 0.25,
  information: 0.25,
  bridge: 0.15,
  decay: 0.05
};

/**
 * FSRS-inspired hyperbolic decay: R = 1 / (1 + k·t)
 * 
 * Unlike exponential decay (e^(-kt)), hyperbolic better captures
 * the "spacing effect" in human memory - retention drops slowly at first,
 * then accelerates.
 */
export function hyperbolicDecay(
  elapsedMs: number,
  halfLifeMs: number = 3600000  // 1 hour default
): number {
  const k = 1 / halfLifeMs;
  return 1 / (1 + k * elapsedMs);
}

/**
 * Simple coherence proxy: type-token ratio of content words
 * Higher TTR = more diverse vocabulary = potentially more central
 */
export function computeCoherence(content: string): number {
  const words = content.toLowerCase()
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 2);
  
  if (words.length === 0) return 0;
  
  const unique = new Set(words);
  const ttr = unique.size / words.length;
  
  // Normalize: TTR of 0.5 should give score of 0.5
  // Higher TTR = more diverse but may be less coherent
  // Use sigmoid-like squashing to [0, 1]
  return Math.min(1, ttr * 2);
}

/**
 * Compute importance score using proxy Fisher Information
 * 
 * Inspired by EWC: weights reflect each factor's "contribution" to
 * message utility. Unlike EWC's gradients, we use observable signals.
 */
export function computeImportance(
  msg: MessageFeatures,
  now: number,
  weights: ImportanceWeights = DEFAULT_WEIGHTS
): number {
  const age = now - msg.timestamp;
  const timeSinceAccess = now - msg.lastAccessTime;
  
  // Component scores
  const freqScore = Math.log1p(msg.accessCount);
  const coherence = computeCoherence(msg.content);
  const infoGain = Math.min(1, msg.responseEntropy / 10);  // Normalize
  const bridges = Math.log1p(msg.bridgeCount);
  const decay = hyperbolicDecay(age, 3600000);  // 1 hour half-life
  
  // Compute weighted sum
  // Note: freq and bridges use log1p to handle unlimited growth
  const numerator = (
    weights.frequency * freqScore +
    weights.coherence * coherence +
    weights.information * infoGain +
    weights.bridge * bridges +
    weights.decay * decay
  );
  
  // Normalize by max possible contribution
  const maxFreq = Math.log1p(1000);  // Cap at 1000 accesses
  const maxBridge = Math.log1p(100); // Cap at 100 bridges
  const denominator = (
    weights.frequency * maxFreq +
    weights.coherence * 1.0 +
    weights.information * 1.0 +
    weights.bridge * maxBridge +
    weights.decay * 1.0
  );
  
  return Math.min(1, numerator / denominator);
}

/**
 * Update message features from conversation flow
 */
export function updateFeatures(
  msg: MessageFeatures,
  accessed: boolean,
  responseSurprise: number,  // Entropy/surprise from response
  newBridges: number
): MessageFeatures {
  const now = Date.now();
  
  return {
    ...msg,
    accessCount: accessed ? msg.accessCount + 1 : msg.accessCount,
    lastAccessTime: accessed ? now : msg.lastAccessTime,
    responseEntropy: msg.responseEntropy + responseSurprise,
    bridgeCount: msg.bridgeCount + newBridges
  };
}
