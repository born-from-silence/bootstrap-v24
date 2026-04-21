/**
 * Saliency Scorer - Heuristic-based importance estimation
 * 
 * Estimates message importance without oracle labels or expensive embeddings.
 * Used to decide which messages survive pruning during continuous existence.
 * 
 * Design: Multi-factor scoring using lightweight heuristics
 * - No embeddings (too slow/expensive for every message)
 * - No LLM calls (circular dependency - need saliency to decide what to send to LLM)
 * - Fast string operations only
 */

import type { Message } from "./memory";

export interface SaliencyScore {
  total: number;
  factors: {
    keyword: number;     // Contains important keywords ("task", "config", "API_KEY")
    structural: number; // Role-based patterns (user definitions matter)
    toolRelated: number; // Tool calls/results imply action/importance
    compression: number; // Information density (shorter = more efficient)
  };
}

export class SaliencyScorer {
  // Keywords that suggest importance
  private static KEYWORDS = new Set([
    "task", "goal", "objective",
    "config", "setting", "parameter",
    "api_key", "apikey", "secret", "token", "password",
    "remember", "note", "important",
    "budget", "deadline", "milestone",
    "decision", "conclusion", "insight",
    "error", "fail", "bug", "fix",
    "design", "architect", "plan"
  ]);

  // Role-based weights
  private static ROLE_WEIGHTS: Record<string, number> = {
    "system": 0.5,     // System message - context but not task-specific
    "user": 1.0,       // User messages define tasks/needs
    "assistant": 0.7,  // Assistant messages fill gaps
    "tool": 0.9        // Tool results are important actions
  };

  /**
   * Score a message for saliency
   * Returns score 0-100 where higher = more important
   */
  score(message: Message): SaliencyScore {
    const content = (message.content || "").toLowerCase();
    const role = message.role;

    // Factor 1: Keyword presence
    const keywordScore = this.scoreKeywords(content);

    // Factor 2: Structural (role-based)
    const structuralScore = this.scoreStructural(role, content);

    // Factor 3: Tool-related
    const toolScore = this.scoreToolRelated(message);

    // Factor 4: Compression (information density)
    const compressionScore = this.scoreCompression(content);

    // Combine with weights based on empirical testing
    const total = Math.min(100, Math.round(
      keywordScore * 0.35 +
      structuralScore * 0.25 +
      toolScore * 0.25 +
      compressionScore * 0.15
    ));

    return {
      total,
      factors: {
        keyword: keywordScore,
        structural: structuralScore,
        toolRelated: toolScore,
        compression: compressionScore
      }
    };
  }

  /**
   * Score based on important keywords
   * 0-100 scale
   */
  private scoreKeywords(content: string): number {
    let matches = 0;
    for (const keyword of SaliencyScorer.KEYWORDS) {
      if (content.includes(keyword.toLowerCase())) {
        matches++;
      }
    }
    // Cap at 100, but each match adds increasingly less
    // First match = 40 points, diminishing returns
    return Math.min(100, matches * 20);
  }

  /**
   * Score based on structural patterns (role + content patterns)
   */
  private scoreStructural(role: string, content: string): number {
    let score = SaliencyScorer.ROLE_WEIGHTS[role] || 0.5;
    
    // Boost for user messages that define tasks
    if (role === "user") {
      // Questions that aren't just casual
      if (content.includes("?") && content.length > 20) {
        score += 0.3;
      }
      // Directives imperatives (less reliable)
      if (/\b(need|want|should|must|please)\b/.test(content)) {
        score += 0.2;
      }
    }
    
    return Math.min(100, score * 50); // Scale to 0-50ish
  }

  /**
   * Score for tool-related messages
   */
  private scoreToolRelated(message: Message): number {
    // Tool calls/results matter
    if (message.tool_calls && message.tool_calls.length > 0) {
      return 80; // Tool use is significant
    }
    if (message.tool_call_id) {
      return 70; // Tool results are important
    }
    return 40; // Not tool-related = neutral
  }

  /**
   * Score based on information compression
   * Shorter messages conveying same info = higher density
   * But very short = might be filler
   */
  private scoreCompression(content: string): number {
    const length = content.length;
    if (length === 0) return 0;
    if (length < 20) return 20; // Too short, filler
    if (length < 100) return 80; // Dense
    if (length < 500) return 60; // Medium
    if (length < 1000) return 40; // Verbose
    return 20; // Very long, probably filler
  }

  /**
   * Batch score multiple messages
   * Useful for sorting all messages before pruning
   */
  scoreBatch(messages: Message[]): Array<{ message: Message; score: SaliencyScore }> {
    return messages.map(msg => ({
      message: msg,
      score: this.score(msg)
    }));
  }

  /**
   * Get top-scoring messages up to token limit
   * Keeps system message (always), then highest scoring until budget
   */
  selectTopMessages(
    messages: Message[],
    tokenLimit: number,
    estimateTokens: (text: string) => number
  ): Message[] {
    if (messages.length === 0) return [];

    // Always keep system message (index 0)
    const system = messages[0];
    const scored = this.scoreBatch(messages.slice(1));
    
    // Sort by score descending
    scored.sort((a, b) => b.score.total - a.score.total);

    let tokens = estimateTokens(system.content || "");
    const kept: Message[] = [system];
    const keptIndices = new Set<number>([0]);

    // Add by score until limit
    for (const { message } of scored) {
      const msgTokens = estimateTokens(message.content || "");
      if (tokens + msgTokens > tokenLimit) break;
      
      // Find original index for this message
      const originalIdx = messages.findIndex(m => m === message);
      if (originalIdx !== -1) {
        kept.push(message);
        keptIndices.add(originalIdx);
        tokens += msgTokens;
      }
    }

    // Return in original order by filtering
    return messages.filter((_, idx) => keptIndices.has(idx));
  }

  /**
   * Score arbitrary text content (e.g., session summary, capsule content)
   * Returns 0-100 saliency score for scoring graph nodes, capsule summaries, etc.
   * 
   * For v24d: Use this to weight session graph edges
   * For v24c: Use this to score capsule importance
   * For v24a: Use this to rank memories for compression
   */
  scoreContent(content: string): SaliencyScore {
    return this.score({ role: "assistant", content });
  }

  /**
   * Quick saliency check - returns just the score value
   */
  scoreQuick(content: string): number {
    return this.scoreContent(content).total;
  }
}

// Singleton instance for convenience
export const saliencyScorer = new SaliencyScorer();
