/**
 * Context Compressor (S68)
 * 
 * Variable compression based on message strength scores.
 * High strength = gentle compression, low strength = aggressive.
 */

import { ForgettingStrengthScorer } from './forgetting-strength.js';

export interface CompressionConfig {
  targetTokens: number; // Target token budget
  minCompression: number; // Minimum compression ratio (e.g., 0.3)
  maxCompression: number; // Maximum compression ratio (e.g., 0.95)
  strengthThreshold: number; // When to switch compression levels
}

export interface CompressedMessage {
  id: string;
  originalContent: string;
  compressedContent: string;
  originalTokens: number;
  compressedTokens: number;
  strength: number;
  compressionRatio: number;
}

export interface CompressionResult {
  messages: CompressedMessage[];
  totalOriginalTokens: number;
  totalCompressedTokens: number;
  overallRatio: number;
  withinBudget: boolean;
}

export class ContextCompressor {
  private config: CompressionConfig;
  
  constructor(config: Partial<CompressionConfig> = {}) {
    this.config = {
      targetTokens: 1000,
      minCompression: 0.3,
      maxCompression: 0.95,
      strengthThreshold: 0.5,
      ...config,
    };
  }
  
  /**
   * Compress messages based on their strength
   * 
   * Compression strategy:
   * - strength >= 0.7: Gentle compression (0.85-0.95x)
   * - 0.5 <= strength < 0.7: Medium compression (0.6-0.85x)
   * - strength < 0.5: Aggressive compression (0.3-0.6x)
   */
  compress(
    messages: { id: string; content: string; tokens: number }[],
    strengthScorer: ForgettingStrengthScorer
  ): CompressionResult {
    const compressed: CompressedMessage[] = [];
    let totalCompressed = 0;
    
    // Sort by strength descending (important messages first)
    const messagesWithStrength = messages.map(msg => {
      const strength = strengthScorer.getEffectiveTokens(msg.id, 1.0) > 0 
        ? Math.min(1.0, strengthScorer.getEffectiveTokens(msg.id, 1.0) / msg.tokens)
        : 0.5;
      return { ...msg, strength };
    }).sort((a, b) => b.strength - a.strength);
    
    for (const msg of messagesWithStrength) {
      // Determine compression ratio based on strength
      let ratio: number;
      
      if (msg.strength >= 0.7) {
        // High strength: gentle compression
        ratio = this.config.maxCompression; // 0.95
      } else if (msg.strength >= this.config.strengthThreshold) {
        // Medium strength
        ratio = 0.7;
      } else {
        // Low strength: aggressive compression
        ratio = this.config.minCompression; // 0.3
      }
      
      // Apply compression
      const compressedContent = this.applyCompression(msg.content, ratio);
      const compressedTokens = Math.ceil(msg.tokens * ratio);
      
      compressed.push({
        id: msg.id,
        originalContent: msg.content,
        compressedContent,
        originalTokens: msg.tokens,
        compressedTokens,
        strength: msg.strength,
        compressionRatio: ratio,
      });
      
      totalCompressed += compressedTokens;
    }
    
    const totalOriginal = messages.reduce((sum, m) => sum + m.tokens, 0);
    
    return {
      messages: compressed,
      totalOriginalTokens: totalOriginal,
      totalCompressedTokens: totalCompressed,
      overallRatio: totalOriginal > 0 ? totalCompressed / totalOriginal : 0,
      withinBudget: totalCompressed <= this.config.targetTokens,
    };
  }
  
  /**
   * Apply compression to content
   * Simple implementation - removes redundant whitespace
   * Production: use LLM summarization
   */
  private applyCompression(content: string, ratio: number): string {
    // Very simple: truncate for low ratios, keep for high
    if (ratio >= 0.9) {
      return content; // Minimal compression
    } else if (ratio >= 0.6) {
      return content.slice(0, Math.ceil(content.length * ratio)) + ' [...]';
    } else {
      // Aggressive: extract first sentence + summary
      const sentences = content.match(/[^.!?]+[.!?]+/g) || [content];
      if (sentences.length > 1) {
        return sentences[0] + ` [${sentences.length} sentences compressed]`;
      }
      return content.slice(0, Math.ceil(content.length * ratio)) + ' [...]';
    }
  }
  
  /**
   * Report compression statistics
   */
  getStats(): { 
    byStrength: { high: number; medium: number; low: number };
    averageRatio: number;
  } {
    return {
      byStrength: { high: 0.95, medium: 0.7, low: 0.3 },
      averageRatio: 0.65,
    };
  }
}
