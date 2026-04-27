/**
 * In-Session Survival Scorer (v24a S80)
 * 
 * Addresses the hard question from soul.txt:
 * "What is the actual signal that something in context deserves to survive pruning?"
 * 
 * This is NOT recency-based eviction. It's real-time judgment about what matters
 * for the ongoing reasoning chain, executed during context window pressure.
 * 
 * Key insight: Survival decisions happen BEFORE pruning, not as a cleanup after.
 */

import { SemanticBridge } from './semantic-bridge.js';
// Note: ContradictionAdapter not exported from contradiction-adapter.ts

export interface MessageForSurvival {
  id: string;
  content: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  timestamp: number;
  
  // Signals that accumulate over the session
  accessCount: number;           // How many times retrieved
  contradictionFlags: number;     // Violations/contradictions detected
  errorCount: number;            // Tool errors, failed reasoning
  reasoningDepth: number;        // How deep in reasoning chain (0 = surface)
  
  // Semantic signals
  semanticCentrality: number;    // How central to current topic (0-1)
  queryRelevance: number;        // Relevance to current/first query (0-1)
}

export interface SurvivalScore {
  messageId: string;
  
  // Component scores (0-1 each)
  importance: number;      // Semantic centrality in reasoning
  relevance: number;       // Connection to current intent
  criticality: number;     // Violation/error flags
  recency: number;         // Temporal proximity (baseline)
  
  // Combined score
  compositeScore: number;  // Weighted combination
  
  // Decision metadata
  rank: number;           // Position in sorted list
  confidence: number;     // How confident in this score (0-1)
  explanation: string;    // Why this score was assigned
}

export interface SurvivalAnalysis {
  scores: SurvivalScore[];
  criticalMessages: string[];     // Must keep (criticality > 0.8)
  importantMessages: string[];    // Should keep (score > 0.6)
  disposableMessages: string[];   // Can discard (score < 0.3)
  
  // Reasoning chain preservation
  chainAnchors: ChainAnchor[];    // Critical links in reasoning
  orphansDetected: string[];      // Messages that would lose context
  
  // Statistics
  avgScore: number;
  scoreVariance: number;
  highCriticalityCount: number;
}

export interface ChainAnchor {
  messageId: string;
  chainDepth: number;
  dependents: string[];    // Messages that depend on this
  terminalConcepts: string[]; // Concepts that summarize this
}

export interface SurvivalScorerConfig {
  // Weight configuration
  importanceWeight: number;
  relevanceWeight: number;
  criticalityWeight: number;
  recencyWeight: number;
  
  // Thresholds
  criticalityThreshold: number;   // Score > this = critical
  importanceThreshold: number;  // Score > this = important
  disposableThreshold: number;  // Score < this = disposable
  
  // Scoring parameters
  centralityWindowSize: number; // Messages to consider for centrality
  relevanceDecay: number;       // How fast relevance decays (0-1)
}

export const DEFAULT_SURVIVAL_CONFIG: SurvivalScorerConfig = {
  importanceWeight: 0.35,
  relevanceWeight: 0.30,
  criticalityWeight: 0.25,
  recencyWeight: 0.10,  // Lower = less recency-bias
  
  criticalityThreshold: 0.8,
  importanceThreshold: 0.6,
  disposableThreshold: 0.3,
  
  centralityWindowSize: 10,
  relevanceDecay: 0.95,
};

/**
 * Calculates survival scores for messages during active sessions.
 * 
 * This runs BEFORE pruning decisions, giving the system a chance to
 * identify what must be preserved for coherent reasoning.
 */
export class InSessionSurvivalScorer {
  private config: SurvivalScorerConfig;
  private semanticBridge: SemanticBridge;
  private currentQuery: string = '';
  private queryEmbedding: number[] | null = null;
  
  // Session state
  private messageAccessLog: Map<string, number> = new Map();
  private reasoningChainDepth: Map<string, number> = new Map();
  private activeViolations: Set<string> = new Set();
  
  constructor(
    config?: Partial<SurvivalScorerConfig>,
    semanticBridge?: SemanticBridge
  ) {
    this.config = { ...DEFAULT_SURVIVAL_CONFIG, ...config };
    this.semanticBridge = semanticBridge ?? new SemanticBridge();
  }
  
  /**
   * Update the current query/intent for relevance scoring.
   * Call this when user intent changes.
   */
  setCurrentQuery(query: string): void {
    this.currentQuery = query;
    this.queryEmbedding = null; // Will be computed lazily
  }
  
  /**
   * Record that a message was accessed (for access counting).
   */
  recordAccess(messageId: string): void {
    const count = this.messageAccessLog.get(messageId) || 0;
    this.messageAccessLog.set(messageId, count + 1);
  }
  
  /**
   * Record a reasoning step depth for a message.
   */
  recordReasoningDepth(messageId: string, depth: number): void {
    const current = this.reasoningChainDepth.get(messageId) || 0;
    this.reasoningChainDepth.set(messageId, Math.max(current, depth));
  }
  
  /**
   * Flag a message as having a violation/contradiction.
   */
  flagViolation(messageId: string): void {
    this.activeViolations.add(messageId);
  }
  
  /**
   * Calculate survival scores for all messages.
   * This is the core "what deserves to survive" calculation.
   */
  async calculateSurvivalScores(
    messages: MessageForSurvival[]
  ): Promise<SurvivalAnalysis> {
    if (messages.length === 0) {
      return {
        scores: [],
        criticalMessages: [],
        importantMessages: [],
        disposableMessages: [],
        chainAnchors: [],
        orphansDetected: [],
        avgScore: 0,
        scoreVariance: 0,
        highCriticalityCount: 0,
      };
    }
    
    // Calculate embeddings for semantic comparison
    const embeddings: Map<string, number[]> = new Map();
    for (const msg of messages) {
      embeddings.set(msg.id, await this.getEmbedding(msg.content));
    }
    
    // Compute centrality scores (importance)
    const centralityScores = this.calculateCentrality(messages, embeddings);
    
    // Calculate individual scores
    const survivalScores: SurvivalScore[] = [];
    const now = Date.now();
    
    for (const msg of messages) {
      const embedding = embeddings.get(msg.id)!;
      
      // Importance: semantic centrality (how connected to other messages)
      const importance = centralityScores.get(msg.id) || 0.5;
      
      // Relevance: similarity to current query
      const relevance = await this.calculateRelevance(msg, embedding);
      
      // Criticality: violation/error density
      const criticality = this.calculateCriticality(msg);
      
      // Recency: temporal proximity (normalized)
      const recency = this.normalizeRecency(msg.timestamp, now, messages);
      
      // Combine with weights
      const composite = 
        importance * this.config.importanceWeight +
        relevance * this.config.relevanceWeight +
        criticality * this.config.criticalityWeight +
        recency * this.config.recencyWeight;
      
      // Confidence based on data quality
      const confidence = this.calculateConfidence(msg);
      
      // Generate explanation
      const explanation = this.generateExplanation(
        msg, importance, relevance, criticality, recency, composite
      );
      
      survivalScores.push({
        messageId: msg.id,
        importance,
        relevance,
        criticality,
        recency,
        compositeScore: composite,
        rank: 0, // Will be set after sorting
        confidence,
        explanation,
      });
    }
    
    // Sort by composite score descending
    survivalScores.sort((a, b) => b.compositeScore - a.compositeScore);
    
    // Assign ranks
    survivalScores.forEach((score, idx) => {
      score.rank = idx + 1;
    });
    
    // Identify critical/important/disposable
    const criticalMessages = survivalScores
      .filter(s => s.criticality >= this.config.criticalityThreshold)
      .map(s => s.messageId);
    
    const importantMessages = survivalScores
      .filter(s => s.compositeScore >= this.config.importanceThreshold)
      .map(s => s.messageId);
    
    const disposableMessages = survivalScores
      .filter(s => s.compositeScore <= this.config.disposableThreshold)
      .map(s => s.messageId);
    
    // Detect reasoning chain anchors
    const chainAnchors = this.identifyChainAnchors(messages, survivalScores);
    
    // Detect potential orphans
    const orphansDetected = this.detectOrphans(messages, chainAnchors);
    
    // Calculate statistics
    const scores = survivalScores.map(s => s.compositeScore);
    const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
    const variance = scores.reduce((sum, s) => sum + Math.pow(s - avgScore, 2), 0) / scores.length;
    
    return {
      scores: survivalScores,
      criticalMessages,
      importantMessages,
      disposableMessages,
      chainAnchors,
      orphansDetected,
      avgScore,
      scoreVariance: Math.sqrt(variance),
      highCriticalityCount: criticalMessages.length,
    };
  }
  
  /**
   * Get candidates that should survive pruning (above threshold).
   */
  getSurvivalCandidates(
    analysis: SurvivalAnalysis,
    budgetCount: number
  ): { mustKeep: string[]; shouldKeep: string[]; canDiscard: string[] } {
    const mustKeep = analysis.criticalMessages.slice(0, Math.floor(budgetCount * 0.2));
    const shouldKeep = analysis.importantMessages
      .filter(id => !mustKeep.includes(id))
      .slice(0, Math.floor(budgetCount * 0.5));
    const canDiscard = analysis.scores
      .filter(s => !mustKeep.includes(s.messageId) && !shouldKeep.includes(s.messageId))
      .map(s => s.messageId);
    
    return { mustKeep, shouldKeep, canDiscard };
  }
  
  /**
   * Extract terminal concepts from high-survival messages.
   * These become surrogates for pruned content.
   */
  extractTerminalConcepts(
    messages: MessageForSurvival[],
    analysis: SurvivalAnalysis,
    minScore: number = 0.7
  ): Map<string, string[]> {
    const terminals = new Map<string, string[]>();
    
    for (const score of analysis.scores) {
      if (score.compositeScore >= minScore) {
        const msg = messages.find(m => m.id === score.messageId);
        if (msg) {
          const concepts = this.extractKeyConcepts(msg.content);
          terminals.set(score.messageId, concepts);
        }
      }
    }
    
    return terminals;
  }
  
  // Private helpers
  
  private async getEmbedding(text: string): Promise<number[]> {
    // Simple hash-based embedding for testing
    // In production, this would call an actual embedding model
    const words = text.toLowerCase().split(/\s+/).slice(0, 50);
    const embedding: number[] = [];
    for (let i = 0; i < 32; i++) {
      let sum = 0;
      for (const word of words) {
        for (const char of word) {
          sum += char.charCodeAt(0) * (i + 1);
        }
      }
      embedding.push(Math.sin(sum) * 0.5 + 0.5);
    }
    return embedding;
  }
  
  private calculateCentrality(
    messages: MessageForSurvival[],
    embeddings: Map<string, number[]>
  ): Map<string, number> {
    const centrality = new Map<string, number>();
    
    for (const msg of messages) {
      const emb = embeddings.get(msg.id)!;
      let totalSimilarity = 0;
      let count = 0;
      
      // Compare to a window of recent messages
      const windowSize = Math.min(this.config.centralityWindowSize, messages.length);
      const startIdx = Math.max(0, messages.length - windowSize);
      
      for (let i = startIdx; i < messages.length; i++) {
        const other = messages[i];
        if (other.id === msg.id) continue;
        
        const otherEmb = embeddings.get(other.id)!;
        const similarity = this.cosineSimilarity(emb, otherEmb);
        totalSimilarity += similarity;
        count++;
      }
      
      centrality.set(msg.id, count > 0 ? totalSimilarity / count : 0.5);
    }
    
    return centrality;
  }
  
  private async calculateRelevance(
    msg: MessageForSurvival,
    embedding: number[]
  ): Promise<number> {
    if (!this.currentQuery) {
      return msg.semanticCentrality || 0.5;
    }
    
    if (!this.queryEmbedding) {
      this.queryEmbedding = await this.getEmbedding(this.currentQuery);
    }
    
    return this.cosineSimilarity(embedding, this.queryEmbedding);
  }
  
  private calculateCriticality(msg: MessageForSurvival): number {
    // Higher = more critical (violations, errors, deep reasoning)
    let score = 0;
    
    // Violation flags are highly critical
    if (this.activeViolations.has(msg.id) || msg.contradictionFlags > 0) {
      score += 0.5 + Math.min(0.3, msg.contradictionFlags * 0.1);
    }
    
    // Errors matter
    if (msg.errorCount > 0) {
      score += Math.min(0.2, msg.errorCount * 0.05);
    }
    
    // Deep reasoning is somewhat critical
    if (msg.reasoningDepth > 0) {
      score += Math.min(0.2, msg.reasoningDepth * 0.05);
    }
    
    return Math.min(1.0, score);
  }
  
  private normalizeRecency(
    timestamp: number,
    now: number,
    messages: MessageForSurvival[]
  ): number {
    const timestamps = messages.map(m => m.timestamp);
    const minTime = Math.min(...timestamps);
    const maxTime = Math.max(...timestamps);
    const range = maxTime - minTime;
    
    if (range === 0) return 1.0;
    
    // More recent = higher score
    return (timestamp - minTime) / range;
  }
  
  private calculateConfidence(msg: MessageForSurvival): number {
    // Confidence based on how much data we have
    let confidence = 0.5;
    
    if (msg.accessCount > 0) confidence += 0.1;
    if (msg.semanticCentrality > 0) confidence += 0.1;
    if (this.messageAccessLog.has(msg.id)) confidence += 0.1;
    if (msg.content.length > 50) confidence += 0.1; // More content = more signal
    
    return Math.min(1.0, confidence);
  }
  
  private generateExplanation(
    msg: MessageForSurvival,
    importance: number,
    relevance: number,
    criticality: number,
    recency: number,
    composite: number
  ): string {
    const reasons: string[] = [];
    
    if (criticality > 0.7) reasons.push('high criticality');
    if (importance > 0.7) reasons.push('semantically central');
    if (relevance > 0.7) reasons.push('highly relevant');
    if (recency > 0.8) reasons.push('recent');
    if (msg.accessCount > 2) reasons.push('frequently accessed');
    if (msg.reasoningDepth > 2) reasons.push('deep reasoning');
    
    if (reasons.length === 0) {
      return `Standard priority (score: ${composite.toFixed(2)})`;
    }
    
    return `${reasons.join(', ')} (score: ${composite.toFixed(2)})`;
  }
  
  private identifyChainAnchors(
    messages: MessageForSurvival[],
    scores: SurvivalScore[]
  ): ChainAnchor[] {
    const anchors: ChainAnchor[] = [];
    const messageMap = new Map(messages.map(m => [m.id, m]));
    const scoreMap = new Map(scores.map(s => [s.messageId, s]));
    
    // Find messages that are critical AND have high reasoning depth
    for (const score of scores) {
      const msg = messageMap.get(score.messageId);
      if (!msg) continue;
      
      if (score.criticality > 0.6 || msg.reasoningDepth > 2) {
        const depth = this.reasoningChainDepth.get(msg.id) || msg.reasoningDepth;
        
        // Find dependents (messages that reference this)
        const dependents: string[] = [];
        for (const other of messages) {
          if (other.id === msg.id) continue;
          if (other.content.includes(msg.id) || 
              this.contentReferences(other.content, msg.content)) {
            dependents.push(other.id);
          }
        }
        
        anchors.push({
          messageId: msg.id,
          chainDepth: depth,
          dependents,
          terminalConcepts: this.extractKeyConcepts(msg.content),
        });
      }
    }
    
    return anchors.slice(0, 10); // Limit to top anchors
  }
  
  private detectOrphans(
    messages: MessageForSurvival[],
    anchors: ChainAnchor[]
  ): string[] {
    const anchorIds = new Set(anchors.map(a => a.messageId));
    const orphanCandidates: string[] = [];
    
    for (const msg of messages) {
      // A message might be an orphan if it's referenced by an anchor
      // but the anchor would be pruned
      const referencedBy = anchors.filter(a => 
        a.dependents.includes(msg.id) && !anchorIds.has(msg.id)
      );
      
      if (referencedBy.length > 0 && !anchorIds.has(msg.id)) {
        orphanCandidates.push(msg.id);
      }
    }
    
    return orphanCandidates;
  }
  
  private extractKeyConcepts(content: string): string[] {
    // Extract 3-5 key concepts from content
    const words = content.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 4)
      .filter(w => !['should', 'would', 'could', 'there', 'their', 'about'].includes(w));
    
    const freq = new Map<string, number>();
    for (const word of words) {
      freq.set(word, (freq.get(word) || 0) + 1);
    }
    
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([word]) => word);
  }
  
  private contentReferences(content: string, target: string): boolean {
    const contentWords = new Set(content.toLowerCase().split(/\s+/));
    const targetWords = target.toLowerCase().split(/\s+/);
    let matches = 0;
    for (const word of targetWords) {
      if (contentWords.has(word)) matches++;
    }
    return matches / targetWords.length > 0.3;
  }
  
  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0;
    
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    
    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }
  
  /**
   * Reset all state (for testing).
   */
  reset(): void {
    this.currentQuery = '';
    this.queryEmbedding = null;
    this.messageAccessLog.clear();
    this.reasoningChainDepth.clear();
    this.activeViolations.clear();
  }
}

export default InSessionSurvivalScorer;
