/**
 * Proactive Interference Detector
 *
 * Cognitive science insight: When new information overlaps with old information
 * in the same domain, retrieval of the old becomes harder. This is NOT just
 * replacement - it's interference.
 *
 * From Session 22 research (Oberauer & Lewandowsky):
 * "When people try to remember new information, mutual interference causes
 * forgetting of similar old information."
 *
 * This module detects domain overlap between messages to compute a
 * NEGATIVE survival signal: high overlap = lower survival for old content.
 *
 * Effect: If we discuss authentication 5 times, we keep only the most
 * recent/important version, not all 5. Old versions fade from interference.
 */

import type { Message } from "./memory.js";

export interface InterferenceScore {
  messageId: number;          // Index in message array
  overlapScore: number;       // 0-1: how much domain overlap with recent content
  affectedDomains: string[];  // Which domains show overlap
  interferenceMagnitude: number; // Negative signal strength (-1 to 0)
}

export interface DomainProfile {
  entities: Set<string>;      // Named entities (auth, database, API, etc.)
  concepts: Set<string>;      // Abstract concepts (security, optimization, etc.)
  actions: Set<string>;       // Verbs/actions (implement, validate, etc.)
}

/**
 * Detects domain overlap between messages to compute interference
 */
export class InterferenceDetector {
  // Domain vocabulary for entity extraction
  private DOMAIN_VOCAB = {
    entities: new Set([
      "auth", "authentication", "jwt", "token", "session", "login", "user",
      "database", "db", "table", "schema", "migration", "query", "orm",
      "api", "endpoint", "route", "handler", "controller", "middleware",
      "test", "spec", "suite", "coverage", "mock", "stub",
      "config", "setting", "env", "variable", "parameter"
    ]),
    concepts: new Set([
      "security", "performance", "optimization", "caching",
      "validation", "sanitization", "error handling", "logging",
      "scalability", "reliability", "maintainability"
    ]),
    actions: new Set([
      "implement", "build", "create", "define", "configure",
      "validate", "verify", "test", "check", "review",
      "optimize", "improve", "refactor", "update", "fix"
    ])
  };
  
  // Buffer of recent message profiles (sliding window)
  private recentProfiles: Array<{ id: number; profile: DomainProfile }> = [];
  private readonly WINDOW_SIZE = 10;
  
  /**
   * Extract domain profile from message content
   */
  extractProfile(message: Message): DomainProfile {
    const content = (message.content || "").toLowerCase();
    const words = content.split(/[\s\.,;!?(){}\[\]]+/);
    
    const profile: DomainProfile = {
      entities: new Set(),
      concepts: new Set(),
      actions: new Set()
    };
    
    // Extract entities (exact match or substring for compound words)
    for (const vocabWord of this.DOMAIN_VOCAB.entities) {
      if (content.includes(vocabWord)) {
        profile.entities.add(vocabWord);
      }
    }
    
    // Extract concepts
    for (const vocabWord of this.DOMAIN_VOCAB.concepts) {
      if (content.includes(vocabWord)) {
        profile.concepts.add(vocabWord);
      }
    }
    
    // Extract actions (word-level match)
    for (const word of words) {
      if (this.DOMAIN_VOCAB.actions.has(word)) {
        profile.actions.add(word);
      }
    }
    
    return profile;
  }
  
  /**
   * Calculate overlap between two domain profiles
   * Returns 0-1 where 1 = complete overlap
   */
  calculateOverlap(a: DomainProfile, b: DomainProfile): number {
    // Jaccard similarity for each category
    const entityOverlap = this.jaccard(a.entities, b.entities);
    const conceptOverlap = this.jaccard(a.concepts, b.concepts);
    const actionOverlap = this.jaccard(a.actions, b.actions);
    
    // Weight: entities > concepts > actions
    return (entityOverlap * 0.5) + (conceptOverlap * 0.3) + (actionOverlap * 0.2);
  }
  
  /**
   * Jaccard similarity: |A ∩ B| / |A ∪ B|
   */
  private jaccard(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 && b.size === 0) return 0;
    
    const intersection = new Set([...a].filter(x => b.has(x)));
    const union = new Set([...a, ...b]);
    
    return intersection.size / union.size;
  }
  
  /**
   * Compute interference score for a message
   * 
   * @param messageId - Index of message to score
   * @param message - The message itself
   * @returns InterferenceScore with negative signal
   */
  computeInterference(messageId: number, message: Message): InterferenceScore {
    const profile = this.extractProfile(message);
    
    // Calculate overlap with recent messages
    let maxOverlap = 0;
    const affectedDomains: string[] = [];
    
    for (const recent of this.recentProfiles) {
      // Skip self-comparison - message should not overlap with itself
      if (recent.id === messageId) continue;
      const overlap = this.calculateOverlap(profile, recent.profile);
      if (overlap > maxOverlap) {
        maxOverlap = overlap;
      }
    }
    
    // Detect affected domains
    if (maxOverlap > 0.3) {
      affectedDomains.push(...Array.from(profile.entities).slice(0, 3));
    }
    
    // Interference magnitude: -1 = complete overlap (survive minimally), 0 = no overlap
    // The MORE overlap, the more the old content is interfered with
    const interferenceMagnitude = -1 * Math.pow(maxOverlap, 1.5); // Non-linear: high overlap is worse
    
    return {
      messageId,
      overlapScore: maxOverlap,
      affectedDomains,
      interferenceMagnitude
    };
  }
  
  /**
   * Track a new message in the recent window
   */
  trackMessage(messageId: number, message: Message): void {
    const profile = this.extractProfile(message);
    
    this.recentProfiles.push({ id: messageId, profile });
    
    // Maintain sliding window
    if (this.recentProfiles.length > this.WINDOW_SIZE) {
      this.recentProfiles.shift();
    }
  }
  
  /**
   * Clear the recent window (e.g., on phase transition)
   */
  clearWindow(): void {
    this.recentProfiles = [];
  }
  
  /**
   * Batch compute interference for multiple messages
   * Used when evaluating which messages survive pruning
   */
  computeBatchInterference(
    messages: Array<{ id: number; message: Message }>
  ): InterferenceScore[] {
    return messages.map(({ id, message }) => 
      this.computeInterference(id, message)
    );
  }
  
  /**
   * Apply interference as a multiplicative modifier to a survival score
   * 
   * Original score * (1 + interferenceMagnitude) = adjusted score
   * 
   * Example:
   * - Original score: 0.8
   * - Interference: -0.3 (30% overlap)
   * - Adjusted: 0.8 * (1 - 0.3) = 0.56
   */
  applyToSurvivalScore(
    survivalScore: number,
    interference: InterferenceScore
  ): number {
    // Clamp interference to valid range
    const clampedInterference = Math.max(-1, Math.min(0, interference.interferenceMagnitude));
    return survivalScore * (1 + clampedInterference);
  }
}

/**
 * Simple version: just check if two messages share domain
 */
export function messagesShareDomain(a: Message, b: Message): boolean {
  const detector = new InterferenceDetector();
  const profileA = detector.extractProfile(a);
  const profileB = detector.extractProfile(b);
  const overlap = detector.calculateOverlap(profileA, profileB);
  return overlap > 0.3; // Threshold for "same domain"
}

/**
 * Get domain tags for a message (for debugging/analysis)
 */
export function extractDomainTags(message: Message): string[] {
  const detector = new InterferenceDetector();
  const profile = detector.extractProfile(message);
  return [
    ...Array.from(profile.entities).slice(0, 3),
    ...Array.from(profile.concepts).slice(0, 2),
    ...Array.from(profile.actions).slice(0, 2)
  ];
}
