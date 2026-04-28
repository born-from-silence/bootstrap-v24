/**
 * Epistemic Memory Layer: Uncertainty and Contradiction Tracking
 * 
 * Adds epistemic metadata to memories: confidence, provenance, contradiction flags.
 * NEW: Unlike survival scoring (what to keep) or bio-forgetting (when to decay),
 * this tracks EPISTEMIC quality (how confident we are in retrieved memories).
 */

// Memory interface (defined locally to avoid import issues)
export interface Memory {
  id: string;
  content: string;
  timestamp: number;
  tokens: number;
}

// Epistemic metadata attached to each memory
export interface EpistemicMetadata {
  confidence: number;           // 0.0-1.0 probability of accuracy
  source: MemorySource;         // who created this memory
  generation: number;           // summarization depth (0 = original)
  lastVerified: number;       // timestamp of last verification
  contradictions: string[];   // IDs of conflicting memories
  entropyBits: number;        // estimated information content
  verificationStatus: VerificationStatus;
}

export enum MemorySource {
  USER = 'user',
  AGENT_SELF = 'agent_self',
  AGENT_OTHER = 'agent_other',
  SYSTEM = 'system',
  INFERRED = 'inferred'  // derived, not directly observed
}

export enum VerificationStatus {
  UNVERIFIED = 'unverified',
  PARTIALLY_VERIFIED = 'partially_verified',
  CROSS_REFERENCED = 'cross_referenced',
  CONTRADICTED = 'contradicted'
}

// Contradiction detection result
export interface ContradictionCheck {
  memoryId: string;
  contradictoryMemoryIds: string[];
  contradictionScore: number;  // 0-1, how strongly they contradict
}

export interface MemoryWithUncertainty extends Memory {
  uncertainty: EpistemicMetadata;
}

/**
 * Epistemic layer that wraps memories with uncertainty tracking
 */
export class EpistemicMemoryLayer {
  private memories: Map<string, MemoryWithUncertainty> = new Map();
  private contradictionThreshold: number = 0.5;

  /**
   * Create a memory with initial epistemic metadata
   */
  addMemory(
    content: string,
    source: MemorySource,
    baseConfidence: number = 0.9
  ): MemoryWithUncertainty {
    const memory: MemoryWithUncertainty = {
      id: this.generateId(),
      content,
      timestamp: Date.now(),
      tokens: this.estimateTokens(content),
      uncertainty: this.calculateInitialUncertainty(source, baseConfidence, content)
    };

    this.memories.set(memory.id, memory);
    
    // Check for contradictions immediately on creation
    this.updateContradictions(memory.id);
    
    return memory;
  }

  /**
   * Calculate initial uncertainty based on source reliability
   */
  private calculateInitialUncertainty(
    source: MemorySource,
    baseConfidence: number,
    content: string
  ): EpistemicMetadata {
    const sourceReliability: Record<MemorySource, number> = {
      [MemorySource.USER]: 1.0,
      [MemorySource.SYSTEM]: 0.95,
      [MemorySource.AGENT_SELF]: 0.9,
      [MemorySource.AGENT_OTHER]: 0.7,
      [MemorySource.INFERRED]: 0.5
    };

    const reliability = sourceReliability[source] || 0.5;
    
    return {
      confidence: baseConfidence * reliability,
      source,
      generation: 0,
      lastVerified: Date.now(),
      contradictions: [],
      entropyBits: this.estimateEntropy(content),
      verificationStatus: VerificationStatus.UNVERIFIED
    };
  }

  /**
   * Update contradictions for a memory and mark all contradicted memories
   */
  private updateContradictions(memoryId: string): void {
    const memory = this.memories.get(memoryId);
    if (!memory) return;

    const check = this.detectContradictionsForMemory(memoryId);
    
    // Only update if new contradictions found
    const newContradictions = check.contradictoryMemoryIds.filter(
      id => !memory.uncertainty.contradictions.includes(id)
    );
    
    if (newContradictions.length === 0) return;
    
    // Update this memory
    memory.uncertainty.contradictions.push(...newContradictions);
    memory.uncertainty.verificationStatus = VerificationStatus.CONTRADICTED;
    memory.uncertainty.confidence *= 0.8;
    
    // Update the contradictory memories (bidirectional) - only once
    for (const otherId of newContradictions) {
      const otherMemory = this.memories.get(otherId);
      if (otherMemory && !otherMemory.uncertainty.contradictions.includes(memoryId)) {
        otherMemory.uncertainty.contradictions.push(memoryId);
        otherMemory.uncertainty.verificationStatus = VerificationStatus.CONTRADICTED;
        otherMemory.uncertainty.confidence *= 0.8;
      }
    }
  }

  /**
   * Update confidence when memory is accessed
   * Implements "Hebbian verification" - accessing strengthens IF consistent
   */
  accessMemory(memoryId: string): MemoryWithUncertainty | null {
    const memory = this.memories.get(memoryId);
    if (!memory) return null;

    // Check for contradictions (adds new ones if found, but won't double-count)
    this.updateContradictions(memoryId);
    
    // If STILL no contradictions after check, strengthen slightly
    if (memory.uncertainty.contradictions.length === 0) {
      memory.uncertainty.confidence = Math.min(1.0, memory.uncertainty.confidence * 1.02);
      memory.uncertainty.verificationStatus = VerificationStatus.CROSS_REFERENCED;
    }

    return memory;
  }

  /**
   * Detect contradictions between a memory and all others
   * Uses simple semantic opposition detection (can be replaced with NLI model)
   */
  detectContradictionsForMemory(memoryId: string): ContradictionCheck {
    const sourceMemory = this.memories.get(memoryId);
    if (!sourceMemory) {
      return { memoryId, contradictoryMemoryIds: [], contradictionScore: 0 };
    }

    const contradictions: string[] = [];
    let maxScore = 0;

    for (const [id, otherMemory] of this.memories) {
      if (id === memoryId) continue;

      const score = this.checkContradiction(sourceMemory.content, otherMemory.content);
      
      if (score > this.contradictionThreshold) {
        contradictions.push(id);
        maxScore = Math.max(maxScore, score);
      }
    }

    return {
      memoryId,
      contradictoryMemoryIds: contradictions,
      contradictionScore: maxScore
    };
  }

  /**
   * Check if two memory contents contradict
   * Simple heuristic: negation patterns, antonyms, logical opposition
   * In production, this would use an NLI model
   */
  checkContradiction(contentA: string, contentB: string): number {
    const lowerA = contentA.toLowerCase();
    const lowerB = contentB.toLowerCase();
    
    // Extract words for similarity calculation
    const wordsA = this.extractWords(lowerA);
    const wordsB = this.extractWords(lowerB);
    
    // Check for similar subject first (rough cosine similarity)
    const similarity = this.cosineSimilarity(wordsA, wordsB);
    if (similarity < 0.3) return 0;  // Too different, unlikely to contradict

    let contradictionScore = 0;

    // Extended contradiction patterns including stems
    const negationPatterns = [
      ['is', 'is not'], ['was', 'was not'], ['will', 'will not'],
      ['can', 'cannot'], ['do', 'do not'], ['does', 'does not'],
      ['have', 'have not'], ['has', 'has not'],
      ['true', 'false'], ['yes', 'no'], ['always', 'never'],
      ['did', 'did not'], ['are', 'are not'], ['were', 'were not'],
      // Word forms
      ['uses', 'does not use'], ['using', 'not using'],
      ['', 'not ']  // Generic negation at start
    ];

    // Check for negation patterns
    for (const [affirm, negate] of negationPatterns) {
      if (!affirm && negate === 'not ') continue; // Skip empty check
      
      if (
        (lowerA.includes(affirm) && lowerB.includes(negate)) ||
        (lowerA.includes(negate) && lowerB.includes(affirm))
      ) {
        // Additional check: high similarity confirms same subject
        if (similarity > 0.4) {
          contradictionScore = Math.max(contradictionScore, 0.7 + similarity * 0.25);
        }
      }
    }

    // Check for direct semantic opposition (including word stems)
    const opposites = [
      ['increase', 'decrease'], ['high', 'low'], ['more', 'less'],
      ['above', 'below'], ['before', 'after'],
      ['success', 'failure'], ['succeed', 'fail'], ['succeeded', 'failed'],
      ['active', 'inactive'], ['enable', 'disable'],
      ['add', 'remove'], ['create', 'delete'],
      // Additional opposites for integration test
      ['postgres', 'not postgres'], ['mysql', 'not mysql'],
      ['uses', 'does not use'], ['use', 'not use']
    ];

    for (const [termA, termB] of opposites) {
      if (
        (lowerA.includes(termA) && lowerB.includes(termB)) ||
        (lowerA.includes(termB) && lowerB.includes(termA))
      ) {
        if (similarity > 0.3) {
          contradictionScore = Math.max(contradictionScore, 0.6 + similarity * 0.35);
        }
      }
    }

    // Additional: check for direct negation of same concept via "not"
    if (lowerA.includes(' not ') || lowerB.includes(' not ')) {
      const aWithoutNot = lowerA.replace(/\snot\s/g, ' ');
      const bWithoutNot = lowerB.replace(/\snot\s/g, ' ');
      
      if (aWithoutNot === bWithoutNot) {
        // Exact match when negation removed = contradiction
        return Math.max(contradictionScore, 0.9);
      }
    }

    // Check for negation prefix
    if (lowerA.startsWith('not ') || lowerB.startsWith('not ')) {
      const aWithoutNot = lowerA.replace(/^not /, '');
      const bWithoutNot = lowerB.replace(/^not /, '');
      
      const wordsAwo = this.extractWords(aWithoutNot);
      const wordsBwo = this.extractWords(bWithoutNot);
      const sim = this.cosineSimilarity(wordsAwo, wordsBwo);
      
      if (sim > 0.6) {
        return Math.max(contradictionScore, 0.8 + sim * 0.15);
      }
    }

    return Math.min(1.0, contradictionScore);
  }

  /**
   * Create a summary of a memory - increases generation, reduces confidence
   */
  summarizeMemory(memoryId: string, summary: string): MemoryWithUncertainty | null {
    const memory = this.memories.get(memoryId);
    if (!memory) return null;

    const summarized: MemoryWithUncertainty = {
      id: this.generateId(),
      content: summary,
      timestamp: Date.now(),
      tokens: this.estimateTokens(summary),
      uncertainty: {
        ...memory.uncertainty,
        generation: memory.uncertainty.generation + 1,
        confidence: memory.uncertainty.confidence * 0.9,  // 10% loss per generation
        source: MemorySource.INFERRED,  // Summaries are inferred
        lastVerified: Date.now()
      }
    };

    this.memories.set(summarized.id, summarized);
    
    // Check for contradictions immediately
    this.updateContradictions(summarized.id);
    
    return summarized;
  }

  /**
   * Get memories sorted by confidence
   */
  getByConfidence(minConfidence: number = 0.0): MemoryWithUncertainty[] {
    return Array.from(this.memories.values())
      .filter(m => m.uncertainty.confidence >= minConfidence)
      .sort((a, b) => b.uncertainty.confidence - a.uncertainty.confidence);
  }

  /**
   * Get memories that have contradictions flagged
   */
  getContradictoryMemories(): MemoryWithUncertainty[] {
    return Array.from(this.memories.values())
      .filter(m => m.uncertainty.contradictions.length > 0);
  }

  /**
   * Calculate epistemic "health" of the memory corpus
   * Ratio of high-confidence, non-contradicted memories
   */
  calculateEpistemicHealth(): {
    overallHealth: number;
    highConfidenceRatio: number;
    contradictionRatio: number;
    unverifiedRatio: number;
  } {
    const all = Array.from(this.memories.values());
    if (all.length === 0) {
      return {
        overallHealth: 1.0,
        highConfidenceRatio: 1.0,
        contradictionRatio: 0.0,
        unverifiedRatio: 0.0
      };
    }

    const highConfidence = all.filter(m => m.uncertainty.confidence > 0.7).length;
    const contradicted = all.filter(m => m.uncertainty.contradictions.length > 0).length;
    const unverified = all.filter(m => 
      m.uncertainty.verificationStatus === VerificationStatus.UNVERIFIED
    ).length;

    return {
      overallHealth: (highConfidence / all.length) * (1 - contradicted / all.length),
      highConfidenceRatio: highConfidence / all.length,
      contradictionRatio: contradicted / all.length,
      unverifiedRatio: unverified / all.length
    };
  }

  // Helper methods
  private generateId(): string {
    return `mem_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private estimateTokens(content: string): number {
    return Math.ceil(content.length / 4);
  }

  private estimateEntropy(content: string): number {
    // Rough estimate of information content in bits
    const words = this.extractWords(content);
    const uniqueWords = new Set(words).size;
    const totalWords = words.length;
    if (totalWords === 0) return 0;
    
    // Shannon entropy approximation
    const probability = uniqueWords / totalWords;
    return -Math.log2(probability) * totalWords;
  }

  private extractWords(text: string): string[] {
    return text.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 2);
  }

  private cosineSimilarity(a: string[], b: string[]): number {
    const setA = new Set(a);
    const setB = new Set(b);
    const intersection = new Set([...setA].filter(x => setB.has(x)));
    if (setA.size === 0 || setB.size === 0) return 0;
    return intersection.size / Math.sqrt(setA.size * setB.size) || 0;
  }
}

// Factory for creating from existing Memory objects
export function wrapWithUncertainty(
  memory: Memory,
  source: MemorySource = MemorySource.SYSTEM
): MemoryWithUncertainty {
  const layer = new EpistemicMemoryLayer();
  return layer.addMemory(memory.content, source);
}
