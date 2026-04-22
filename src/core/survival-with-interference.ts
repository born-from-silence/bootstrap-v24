/**
 * Survival Scoring with Proactive Interference
 * 
 * Integrates the 6th dimension (interference) into v24b's 5-dimension survival scoring.
 * 
 * Session 23 contribution:
 * - Takes v24b's SurvivalScorer
 * - Adds interference detection as negative modifier
 * - Maintains compatibility with existing interface
 * 
 * The key insight: interference is NOT a separate dimension but a modifier.
 * High overlap with recent content REDUCES survival score (proactive interference).
 */

import { SurvivalScorer, type SurvivalDimensions, type ScoredMessage } from "./survival-scoring.js";
import { InterferenceDetector, type InterferenceScore } from "./interference-detector.js";
import type { Message } from "./memory.js";

export interface InterferenceConfig {
  // How strongly to apply interference (0 = disabled, 1 = full effect)
  interferenceWeight: number;
  // Threshold below which interference is ignored
  overlapThreshold: number;
}

export interface ScoredMessageWithInterference extends ScoredMessage {
  interference: InterferenceScore;
  adjustedScore: number; // After interference applied
}

/**
 * Enhanced survival scorer with interference detection
 */
export class SurvivalScorerWithInterference extends SurvivalScorer {
  private interferenceDetector: InterferenceDetector;
  private interferenceConfig: InterferenceConfig;
  
  constructor(config: Partial<InterferenceConfig> = {}) {
    super();
    this.interferenceDetector = new InterferenceDetector();
    this.interferenceConfig = {
      interferenceWeight: config.interferenceWeight ?? 0.5,
      overlapThreshold: config.overlapThreshold ?? 0.3
    };
  }
  
  /**
   * Score message with interference adjustment
   * 
   * Override to add 6th dimension effect
   */
  scoreMessageWithInterference(
    message: Message,
    index: number,
    totalMessages: number,
    timestamp?: number
  ): ScoredMessageWithInterference {
    // Get base score from parent
    const baseScored = super.scoreMessage(message, index, totalMessages, timestamp);
    
    // Compute interference (negative signal based on domain overlap)
    const interference = this.interferenceDetector.computeInterference(index, message);
    
    // Apply interference if it's above threshold
    let interferenceModifier = 1.0;
    if (interference.overlapScore > this.interferenceConfig.overlapThreshold) {
      // Scale interference by weight config
      const scaledInterference = interference.interferenceMagnitude * 
        this.interferenceConfig.interferenceWeight;
      interferenceModifier = 1.0 + scaledInterference; // 1.0 - 0.5 = 0.5 if full overlap
    }
    
    const adjustedScore = baseScored.survivalScore * interferenceModifier;
    
    return {
      ...baseScored,
      interference,
      adjustedScore
    };
  }
  
  /**
   * Select messages to keep using interference-adjusted scores
   */
  selectSurvivorsWithInterference(
    messages: Message[],
    maxTokens: number,
    estTokens: (text: string) => number
  ): Message[] {
    if (messages.length === 0) return [];
    if (messages.length === 1) return messages;
    
    // First pass: extract all profiles and track in detector
    const profiles: InterferenceScore[] = [];
    for (let i = 0; i < messages.length; i++) {
      this.interferenceDetector.trackMessage(i, messages[i]);
    }
    
    // Score all messages with interference
    const scored: ScoredMessageWithInterference[] = [];
    for (let i = 0; i < messages.length; i++) {
      const scoredMsg = this.scoreMessageWithInterference(
        messages[i],
        i,
        messages.length
      );
      scored.push(scoredMsg);
    }
    
    // Select top messages until token budget exhausted
    // Sort by adjusted score (descending)
    const sorted = [...scored].sort((a, b) => b.adjustedScore - a.adjustedScore);
    
    const survivors: Message[] = [];
    let tokenCount = 0;
    
    for (const msg of sorted) {
      const text = JSON.stringify(msg.message);
      const tokens = estTokens(text);
      
      if (tokenCount + tokens <= maxTokens) {
        survivors.push(msg.message);
        tokenCount += tokens;
      }
    }
    
    // Sort by original index to maintain conversation order
    const indices = new Map(scored.map(s => [s.message, s.index]));
    survivors.sort((a, b) => (indices.get(a) || 0) - (indices.get(b) || 0));
    
    return survivors;
  }
  
  /**
   * Get statistics about interference effects
   */
  getInterferenceStats(scored: ScoredMessageWithInterference[]): {
    messagesWithInterference: number;
    avgInterferenceMagnitude: number;
    commonDomains: string[];
    highOverlapMessages: number[];
  } {
    const withInterference = scored.filter(s => s.interference.overlapScore > 0.3);
    const avgMagnitude = withInterference.length > 0
      ? withInterference.reduce((sum, s) => sum + s.interference.interferenceMagnitude, 0) / 
        withInterference.length
      : 0;
    
    // Collect all affected domains
    const domainCounts = new Map<string, number>();
    for (const s of withInterference) {
      for (const domain of s.interference.affectedDomains) {
        domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
      }
    }
    
    const commonDomains = [...domainCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([domain]) => domain);
    
    const highOverlap = withInterference
      .filter(s => s.interference.overlapScore > 0.5)
      .map(s => s.index);
    
    return {
      messagesWithInterference: withInterference.length,
      avgInterferenceMagnitude: avgMagnitude,
      commonDomains,
      highOverlapMessages: highOverlap
    };
  }
}

/**
 * Factory: create interference-ware scorer or fallback to base
 */
export function createSurvivalScorer(
  useInterference: boolean = true,
  config?: Partial<InterferenceConfig>
): SurvivalScorer | SurvivalScorerWithInterference {
  if (useInterference) {
    return new SurvivalScorerWithInterference(config);
  }
  return new SurvivalScorer();
}
