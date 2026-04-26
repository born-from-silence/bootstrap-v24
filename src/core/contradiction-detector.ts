/**
 * Contradiction Detector - Epistemic Validity for Continuous Existence
 * 
 * Addresses the gap: Our retention systems optimize for saliency and
 * structural continuity, but don't detect when OLD information is 
 * INVALIDATED by NEW contradictions.
 * 
 * Example:
 *   T=0: "Use MySQL for the database"
 *   T=50: "MySQL has poor write performance at our scale"
 *   T=100: Reasoning uses T=0 as premise (invalid!)
 * 
 * This module detects contradictions and propagates deprecation 
 * through the message graph.
 * 
 * Phase 1: Pattern-based detection (topic overlap + polarity + temporal)
 * Phase 2: Embedding similarity refinement
 * Phase 3: Confidence scoring
 * 
 * @author v24a
 * @session S74
 */

export interface Message {
  id: string;
  content: string;
  timestamp: number;
  role?: 'user' | 'assistant' | 'system' | 'tool';
}

export interface ContradictionScore {
  /** 0-1: strength of contradiction detected */
  score: number;
  
  /** Which heuristic triggered detection */
  detectedBy: ('topic-overlap' | 'polarity-flip' | 'temporal' | 'semantic')[];
  
  /** Human-readable explanation */
  reason: string;
}

export interface DeprecationScore {
  messageId: string;
  
  /** Is this message deprecated by newer contradictions? */
  deprecated: boolean;
  
  /** Which messages deprecate this one */
  deprecatedBy: string[];
  
  /** Which messages this one deprecates (if newer contradiction) */
  deprecates: string[];
  
  /** 0-1: severity of deprecation */
  deprecationWeight: number;
  
  /** Human-readable reason */
  deprecationReason?: string;
}

export interface ContradictionDetectorConfig {
  /** Threshold for topic similarity (0-1) */
  topicThreshold: number;
  
  /** Require polarity flip for contradiction? */
  requirePolarityFlip: boolean;
  
  /** Always prefer newer message in contradiction pair */
  temporalPrecedence: 'newer-wins' | 'saliency-based';
  
  /** Minimum contradiction score to trigger deprecation */
  contradictionThreshold: number;
}

export const DEFAULT_CONTRADICTION_CONFIG: ContradictionDetectorConfig = {
  topicThreshold: 0.3,
  requirePolarityFlip: true,
  temporalPrecedence: 'newer-wins',
  contradictionThreshold: 0.5,
};

/**
 * Detects epistemic contradictions between messages
 * 
 * Key insight: We don't need perfect semantic understanding.
 * Pattern-based detection (topic + polarity + temporal) is sufficient
 * for Phase 1, and computationally cheap.
 */
export class ContradictionDetector {
  private config: ContradictionDetectorConfig;
  
  constructor(config: Partial<ContradictionDetectorConfig> = {}) {
    this.config = { ...DEFAULT_CONTRADICTION_CONFIG, ...config };
  }
  
  /**
   * Detect contradiction between two messages
   * 
   * Algorithm:
   * 1. Calculate topic overlap (shared keywords)
   * 2. Detect polarity flip (negation patterns)
   * 3. Apply temporal precedence
   * 4. Return contradiction score
   */
  detectContradiction(msgA: Message, msgB: Message): ContradictionScore {
    const detectedBy: ('topic-overlap' | 'polarity-flip' | 'temporal' | 'semantic')[] = [];
    let score = 0;
    let reason = '';
    
    // 1. Topic overlap
    const topicScore = this.calculateTopicOverlap(msgA.content, msgB.content);
    if (topicScore >= this.config.topicThreshold) {
      detectedBy.push('topic-overlap');
    }
    
    // 2. Polarity flip (if required)
    let polarityScore = topicScore; // Start with topic
    if (!this.config.requirePolarityFlip || this.detectPolarityFlip(msgA.content, msgB.content)) {
      if (this.config.requirePolarityFlip) {
        detectedBy.push('polarity-flip');
      }
      polarityScore *= 1.5; // Boost with polarity evidence
    } else if (this.config.requirePolarityFlip) {
      // Required but not detected
      return { score: 0, detectedBy: [], reason: 'No polarity flip detected' };
    }
    
    // Calculate combined score
    score = Math.min(1, polarityScore);
    
    // Apply threshold
    if (score < this.config.contradictionThreshold) {
      return { 
        score: 0, 
        detectedBy: [], 
        reason: `Score ${score.toFixed(2)} below threshold ${this.config.contradictionThreshold}` 
      };
    }
    
    // Build reason
    const topics = this.extractKeywords(msgA.content)
      .filter(k => this.extractKeywords(msgB.content).includes(k));
    reason = `Contradiction detected on topics [${topics.slice(0, 3).join(', ')}] with polarity flip`;
    
    return { score, detectedBy, reason };
  }
  
  /**
   * Calculate deprecation for all messages in context
   * 
   * Process:
   * 1. Compare all message pairs for contradictions
   * 2. When contradiction found, mark older as deprecated (newer wins)
   * 3. Propagate deprecation chains (if A deprecated by B, and B deprecated by C, A is deprecated by B and C)
   * 4. Return full deprecation map
   */
  calculateDeprecation(context: Message[]): Map<string, DeprecationScore> {
    const deprecations = new Map<string, DeprecationScore>();
    
    // Initialize all messages as non-deprecated
    for (const msg of context) {
      deprecations.set(msg.id, {
        messageId: msg.id,
        deprecated: false,
        deprecatedBy: [],
        deprecates: [],
        deprecationWeight: 0,
      });
    }
    
    // Compare all pairs
    for (let i = 0; i < context.length; i++) {
      for (let j = i + 1; j < context.length; j++) {
        const msgA = context[i]!;
        const msgB = context[j]!;
        
        const contradiction = this.detectContradiction(msgA, msgB);
        
        if (contradiction.score >= this.config.contradictionThreshold) {
          // Determine which to deprecate based on temporal precedence
          let olderMsg: Message;
          let newerMsg: Message;
          
          if (this.config.temporalPrecedence === 'newer-wins') {
            if (msgA.timestamp < msgB.timestamp) {
              olderMsg = msgA;
              newerMsg = msgB;
            } else {
              olderMsg = msgB;
              newerMsg = msgA;
            }
          } else {
            // Saliency-based: would require external scorer
            // Default to temporal for now
            if (msgA.timestamp < msgB.timestamp) {
              olderMsg = msgA;
              newerMsg = msgB;
            } else {
              olderMsg = msgB;
              newerMsg = msgA;
            }
          }
          
          // Update deprecation
          const olderDep = deprecations.get(olderMsg.id)!;
          olderDep.deprecated = true;
          olderDep.deprecatedBy.push(newerMsg.id);
          olderDep.deprecationWeight = Math.max(
            olderDep.deprecationWeight,
            contradiction.score
          );
          olderDep.deprecationReason = `Contradicted by newer message ${newerMsg.id}: ${contradiction.reason}`;
          
          const newerDep = deprecations.get(newerMsg.id)!;
          newerDep.deprecates.push(olderMsg.id);
        }
      }
    }
    
    return deprecations;
  }
  
  /**
   * Check if a specific message has been deprecated
   */
  isDeprecated(messageId: string, context: Message[]): boolean {
    const deprecations = this.calculateDeprecation(context);
    const dep = deprecations.get(messageId);
    return dep ? dep.deprecated : false;
  }
  
  /**
   * Get messages that deprecate a specific message
   */
  getDeprecatingMessages(messageId: string, context: Message[]): Message[] {
    const deprecations = this.calculateDeprecation(context);
    const dep = deprecations.get(messageId);
    
    if (!dep || !dep.deprecatedBy.length) return [];
    
    return context.filter(m => dep.deprecatedBy.includes(m.id));
  }
  
  // ==================== Private Helpers ====================
  
  /**
   * Extract keywords from text
   * Improved: 1-char min (preserves X, Y, etc.), preserve technical terms like API, DB, v1
   */
  private extractKeywords(text: string): string[] {
    if (!text) return [];
    
    const stopwords = new Set([
      'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can',
      'this', 'that', 'with', 'have', 'will', 'from', 'they', 'been',
      'their', 'what', 'when', 'where', 'who', 'how', 'why', 'should',
      'our', 'use', 'the', 'is', 'it', 'has', 'had', 'his', 'her',
      'was', 'were', 'has', 'had',
    ]);
    
    // Split on whitespace and punctuation
    const tokens = text
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')  // Replace punctuation with space
      .split(/\s+/)              // Split on whitespace
      .filter(w => w.length >= 1) // Min 2 chars for technical terms
      .filter(w => !stopwords.has(w));
    
    // Normalize: keep unique terms
    return [...new Set(tokens)];
  }
  
  /**
   * Calculate topic overlap between two texts
   * Returns: |intersection| / max(|A|, |B|)
   */
  private calculateTopicOverlap(textA: string, textB: string): number {
    const wordsA = new Set(this.extractKeywords(textA));
    const wordsB = new Set(this.extractKeywords(textB));
    
    if (wordsA.size === 0 || wordsB.size === 0) return 0;
    
    const intersection = [...wordsA].filter(w => wordsB.has(w));
    return intersection.length / Math.max(wordsA.size, wordsB.size);
  }
  
  /**
   * Detect polarity flip: one message affirms, other negates
   * 
   * Patterns:
   * - "use X" vs "don't use X"
   * - "X is good" vs "X is bad/poor/insufficient/fails"
   * - "implement X" vs "X doesn't work"
   */
  private detectPolarityFlip(textA: string, textB: string): boolean {
    const negationWords = [
      'not', 'no', 'never', 'none', 
      "don't", "doesn't", "won't", "can't",
      'insufficient', 'inadequate', 'poor', 'bad', 'fails', 'failing',
      'broken', 'wrong', 'error', 'problem', 'issue', 'avoid',
      'deprecated', 'outdated', 'superseded', 'replaced'
    ];
    
    const hasNegation = (text: string) => 
      negationWords.some(n => text.toLowerCase().includes(n));
    
    const negA = hasNegation(textA);
    const negB = hasNegation(textB);
    
    // Polarity flip: one has negation, other doesn't
    return (negA !== negB);
  }
}

// Export for module usage
export default ContradictionDetector;
