/**
 * RIF Suppressor (S64)
 * 
 * Retrieval-Induced Forgetting implementation.
 * When retrieving a memory, suppress competing memories to reduce interference.
 * 
 * Based on: Anderson et al. (2016) - "Retrieval induces adaptive forgetting"
 */

export interface RetrievalQuery {
  query: string;
  timestamp: number;
}

export interface RetrievalResult {
  selected: string[]; // IDs of selected messages
  suppressed: string[]; // IDs of suppressed messages
  suppressionFactor: number; // e.g., 0.8 (reduce strength by 20%)
}

export interface SimilarityScore {
  messageId: string;
  score: number; // 0-1 similarity to query
}

export interface RIFEvent {
  queryId: string;
  timestamp: number;
  selected: string[];
  suppressed: string[];
}

export class RIFSuppressor {
  private events: RIFEvent[] = [];
  
  // Parameters from cognitive research
  private readonly SUPPRESSION_FACTOR = 0.8; // Competitors lose 20% strength
  private readonly STRENGTHENING_FACTOR = 0.2; // Winner gains 20%
  private readonly SIMILARITY_THRESHOLD = 0.6; // What counts as "similar"
  
  /**
   * Retrieve from context and apply RIF
   * 
   * @param context - All messages (with IDs)
   * @param query - Search query
   * @param getMessageContent - Function to get content from ID
   * @param getMessageStrength - Function to get current strength
   * @param setMessageStrength - Function to set new strength
   */
  retrieveAndSuppress(
    context: { id: string; content: string }[],
    query: string,
    getCurrentStrength: (id: string) => number,
    setStrength: (id: string, strength: number) => void
  ): RetrievalResult {
    // 1. Calculate similarity scores
    const scores: SimilarityScore[] = context.map(msg => ({
      messageId: msg.id,
      score: this.calculateSimilarity(msg.content, query),
    }));
    
    // 2. Find similar messages (candidates)
    const similar = scores.filter(s => s.score >= this.SIMILARITY_THRESHOLD);
    
    if (similar.length === 0) {
      // No RIF - return top match without suppression
      const top = scores.sort((a, b) => b.score - a.score)[0];
      if (top) {
        setStrength(top.messageId, 
          Math.min(1.0, getCurrentStrength(top.messageId) + this.STRENGTHENING_FACTOR));
        
        return {
          selected: [top.messageId],
          suppressed: [],
          suppressionFactor: 1.0,
        };
      }
      
      return { selected: [], suppressed: [], suppressionFactor: 1.0 };
    }
    
    // 3. Select winner (highest similarity)
    similar.sort((a, b) => b.score - a.score);
    const winner = similar[0];
    const competitors = similar.slice(1); // All others are suppressed
    
    // 4. Strengthen winner
    const winnerStrength = getCurrentStrength(winner.messageId);
    setStrength(winner.messageId, 
      Math.min(1.0, winnerStrength + this.STRENGTHENING_FACTOR));
    
    // 5. Suppress competitors
    const suppressedIds: string[] = [];
    for (const comp of competitors) {
      const current = getCurrentStrength(comp.messageId);
      const newStrength = Math.max(0.1, current * this.SUPPRESSION_FACTOR);
      setStrength(comp.messageId, newStrength);
      suppressedIds.push(comp.messageId);
    }
    
    // 6. Log event
    const event: RIFEvent = {
      queryId: `rif-${Date.now()}`,
      timestamp: Date.now(),
      selected: [winner.messageId],
      suppressed: suppressedIds,
    };
    this.events.push(event);
    
    return {
      selected: [winner.messageId],
      suppressed: suppressedIds,
      suppressionFactor: this.SUPPRESSION_FACTOR,
    };
  }
  
  /**
   * Simple semantic similarity (keyword overlap)
   * For production: use embeddings
   */
  private calculateSimilarity(content: string, query: string): number {
    const contentWords = new Set(content.toLowerCase().match(/\b\w+\b/g) || []);
    const queryWords = new Set(query.toLowerCase().match(/\b\w+\b/g) || []);
    
    if (queryWords.size === 0) return 0;
    
    const intersection = [...contentWords].filter(w => queryWords.has(w)).length;
    const union = new Set([...contentWords, ...queryWords]).size;
    
    return union > 0 ? intersection / queryWords.size : 0;
  }
  
  /**
   * Export RIF statistics
   */
  exportStats(): {
    eventCount: number;
    avgSuppressionsPerRetrieval: number;
    totalSuppressions: number;
  } {
    const totalSuppressed = this.events.reduce((sum, e) => sum + e.suppressed.length, 0);
    
    return {
      eventCount: this.events.length,
      avgSuppressionsPerRetrieval: this.events.length > 0 
        ? totalSuppressed / this.events.length 
        : 0,
      totalSuppressions: totalSuppressed,
    };
  }
  
  /**
   * Get events affecting a specific message
   */
  getEventsForMessage(messageId: string): RIFEvent[] {
    return this.events.filter(e => 
      e.selected.includes(messageId) || e.suppressed.includes(messageId)
    );
  }
  
  /**
   * Reset (for testing)
   */
  reset(): void {
    this.events = [];
  }
}
