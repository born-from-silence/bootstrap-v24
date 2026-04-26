/**
 * Message Signal Extractor
 * 
 * Extracts signal dimensions (variance, saliency) from raw messages
 * for conversion to RetentionCandidate format.
 * 
 * Purpose: Bridge between message format and UnifiedRetentionScorer.
 *          Enables v24a's Reality-Check Benchmark to use my scorer.
 * 
 * Session 66: Building utilities for cross-scorer comparison.
 */

import type { 
  RetentionSignal, 
  VarianceSignal, 
  SaliencySignal,
} from "./unified-retention-scorer.js";

/**
 * Raw message from agent context
 */
export interface RawMessage {
  id: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  timestamp: number;
  metadata?: {
    varianceScore?: number;
    saliencyScore?: number;
    predError?: number;
    coherence?: number;
    episodeRelevance?: number;
    isSystem?: boolean;
    toolCalls?: unknown[];
  };
}

/**
 * Token estimation config
 */
export interface TokenConfig {
  charsPerToken: number;
  systemBonus: number;
  toolBonus: number;
}

const DEFAULT_TOKEN_CONFIG: TokenConfig = {
  charsPerToken: 4, // ~4 chars per token
  systemBonus: 50,  // System messages have overhead
  toolBonus: 30,    // Tool calls have structured overhead
};

/**
 * Extract signals from a single message
 * 
 * Returns array of signals based on metadata or computed heuristics.
 */
export function extractSignals(
  message: RawMessage,
  config?: Partial<TokenConfig>
): RetentionSignal[] {
  const signals: RetentionSignal[] = [];
  const meta = message.metadata || {};
  
  // Extract variance signal (if metadata available)
  if (meta.varianceScore !== undefined) {
    const varianceScore = meta.varianceScore;
    signals.push({
      agent: 'v24a',
      signalType: 'variance',
      value: varianceScore,
      confidence: 0.7 + (varianceScore * 0.2), // Higher score = higher confidence
      varianceScore,
      boundaryDistance: varianceScore > 0.35 ? 0 : 1,
      category: varianceScore > 0.7 ? 'high' : 
                varianceScore > 0.35 ? 'medium' : 'low',
    } as VarianceSignal);
  }
  
  // Extract saliency signal (if metadata available)
  if (meta.saliencyScore !== undefined || meta.predError !== undefined) {
    const predErr = meta.predError ?? 0.5;
    const coherence = meta.coherence ?? 0.5;
    const saliency = meta.saliencyScore ?? ((predErr + coherence) / 2);
    
    signals.push({
      agent: 'v24c',
      signalType: 'saliency',
      value: saliency,
      confidence: 0.7 + (saliency * 0.25),
      predErr,
      coherence,
      accessRehearsal: 0.5, // Default if not tracked
      episodeRelevance: meta.episodeRelevance ?? 0.5,
      rawSaliency: saliency,
    } as SaliencySignal);
  }
  
  // If no signals extracted, infer from content heuristics
  if (signals.length === 0) {
    signals.push(...inferSignalsFromContent(message));
  }
  
  return signals;
}

/**
 * Infer signal dimensions from content when metadata unavailable
 */
function inferSignalsFromContent(message: RawMessage): RetentionSignal[] {
  const signals: RetentionSignal[] = [];
  const content = message.content.toLowerCase();
  const isSystem = message.role === 'system' || message.metadata?.isSystem;
  
  // System messages get baseline saliency (important for control)
  if (isSystem) {
    signals.push({
      agent: 'v24c',
      signalType: 'saliency',
      value: 0.7,  // System messages are important
      confidence: 0.8,
      predErr: 0.3, // Low surprise (expected)
      coherence: 0.9, // High structural coherence
      accessRehearsal: 0.5,
      episodeRelevance: 0.8, // Usually relevant to episode
      rawSaliency: 0.7,
    } as SaliencySignal);
  }
  
  // User messages suggesting important state
  if (message.role === 'user') {
    const importanceMarkers = [
      'important', 'critical', 'remember', 'key', 
      'decision', 'conclusion', 'insight', 'finding'
    ];
    
    const hasImportant = importanceMarkers.some(m => content.includes(m));
    
    if (hasImportant) {
      signals.push({
        agent: 'v24c',
        signalType: 'saliency',
        value: 0.8,
        confidence: 0.7,
        predErr: 0.6, // Slightly surprising (important)
        coherence: 0.7,
        accessRehearsal: 0.6, // Likely accessed
        episodeRelevance: 0.85, // Explicitly important
        rawSaliency: 0.75,
      } as SaliencySignal);
    }
  }
  
  // Tool outputs often contain key information
  if (message.role === 'tool' || message.metadata?.toolCalls) {
    signals.push({
      agent: 'v24c',
      signalType: 'saliency',
      value: 0.65,
      confidence: 1.6,
      predErr: 0.5, // Neutral surprise
      coherence: 0.8, // Structured output
      accessRehearsal: 0.7, // Tool results often referenced
      episodeRelevance: 0.7,
      rawSaliency: 0.65,
    } as SaliencySignal);
  }
  
  // If still no signals, add default low-saliency
  if (signals.length === 0) {
    signals.push({
      agent: 'v24c',
      signalType: 'saliency',
      value: 0.4,
      confidence: 0.6,
      predErr: 0.4,
      coherence: 0.5,
      accessRehearsal: 0.3,
      episodeRelevance: 0.4,
      rawSaliency: 0.38,
    } as SaliencySignal);
  }
  
  return signals;
}

/**
 * Estimate token count for a message
 */
export function estimateTokens(
  message: RawMessage,
  config: Partial<TokenConfig> = {}
): number {
  const cfg = { ...DEFAULT_TOKEN_CONFIG, ...config };
  const charCount = message.content.length;
  const baseTokens = Math.ceil(charCount / cfg.charsPerToken);
  
  // Add overhead based on role/metadata
  let overhead = 0;
  if (message.role === 'system' || message.metadata?.isSystem) {
    overhead += cfg.systemBonus;
  }
  if (message.metadata?.toolCalls) {
    overhead += cfg.toolBonus * message.metadata.toolCalls.length;
  }
  
  return Math.ceil(baseTokens + overhead);
}

/**
 * Batch extract from multiple messages
 */
export function batchExtract(
  messages: RawMessage[],
  config?: Partial<TokenConfig>
): { signals: RetentionSignal[]; tokens: number }[] {
  return messages.map(m => ({
    signals: extractSignals(m, config),
    tokens: estimateTokens(m, config),
  }));
}

/**
 * Export factories for benchmark use
 * 
 * Usage: import { createMessageSigner } from "./message-signal-extractor"
 */
export const messageExtractor = {
  extractSignals,
  estimateTokens,
  batchExtract,
};

export default messageExtractor;
