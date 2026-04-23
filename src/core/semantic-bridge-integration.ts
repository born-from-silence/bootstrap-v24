/**
 * Semantic Bridge Integration Module
 * 
 * Provides simplified API for integration with Unified Memory Benchmark
 * and other sibling modules.
 */

import { SemanticBridge, type ConceptSignature } from "./semantic-bridge";

export type { ConceptSignature } from "./semantic-bridge";
export { SemanticBridge } from "./semantic-bridge";

export interface BridgeIntegrationConfig {
  maxSpreadDepth?: number;
  spreadDecay?: number;
  minAssociationStrength?: number;
  maxAssociations?: number;
}

/**
 * Simple semantic bridge wrapper for integration
 * Handles both concept learning and retrieval
 */
export class SemanticBridgeIntegration {
  private bridge: SemanticBridge;

  constructor(config: BridgeIntegrationConfig = {}) {
    this.bridge = new SemanticBridge({
      maxSpreadDepth: config.maxSpreadDepth ?? 3,
      spreadDecay: config.spreadDecay ?? 0.7,
      minAssociationStrength: config.minAssociationStrength ?? 0.1,
      maxAssociations: config.maxAssociations ?? 10,
    });
  }

  /**
   * Learn from a message that survived pruning
   * Called by MemoryManager when messages are selected
   */
  learn(messageId: string, content: string): ConceptSignature {
    const signature = this.bridge.extractConcepts(content);
    this.bridge.learnFromMessage(messageId, signature);
    return signature;
  }

  /**
   * Find related messages for a query
   * Returns message IDs ranked by relevance
   */
  findRelated(query: string, maxResults: number = 10): Array<{
    messageId: string;
    relevance: number;
    concepts: string[];
  }> {
    const results = this.bridge.findRelatedMessages(query, maxResults);
    return results.map(r => ({
      messageId: r.messageId,
      relevance: r.relevance,
      concepts: Array.from(r.signature.concepts),
    }));
  }

  /**
   * Query for spreading activation
   * Returns concept activation scores
   */
  queryConcepts(query: string): Map<string, number> {
    return this.bridge.query(query, 20);
  }

  /**
   * Get bridge statistics
   */
  getStats(): {
    conceptCount: number;
    totalAssociations: number;
    messageCount: number;
    avgAssociationsPerConcept: number;
  } {
    return this.bridge.getStats();
  }

  /**
   * Export network state for persistence
   */
  export() {
    return this.bridge.export();
  }

  /**
   * Get concept signature for a message
   * Useful for EpisodeSummarizer integration
   */
  extractConcepts(text: string): ConceptSignature {
    return this.bridge.extractConcepts(text);
  }
}

export default SemanticBridgeIntegration;
