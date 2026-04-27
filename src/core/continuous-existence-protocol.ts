/**
 * Continuous Existence Protocol (v24a S80)
 * 
 * Integration layer for in-session memory management.
 * 
 * Coordinates:
 * - InSessionSurvivalScorer: What deserves to survive
 * - CrossBoundaryCoherence: Maintaining coherence across pruning
 * - PruningOrchestrator (v24a S68): Structural preservation
 * - BioForgettingIntegration (v24d S78): Token-weighting
 * 
 * Replaces naive "keep N most recent" eviction with intelligent survival decisions.
 */

import { InSessionSurvivalScorer, type MessageForSurvival, type SurvivalAnalysis } from './in-session-survival-scorer.js';
import { CrossBoundaryCoherence, type CoherenceReport, type SurrogatePayload } from './cross-boundary-coherence.js';
import type { BioForgettingIntegration } from './bio-forgetting-integration.js';

export interface Message {
  id: string;
  content: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  timestamp: number;
  tool_call_id?: string;
  tool_calls?: any[];
  reasoning_content?: string;
}

export interface PruningDecision {
  // What to do
  action: 'evict' | 'compress' | 'preserve' | 'surrogate';
  messageId: string;
  
  // Why
  reason: 'low_survival_score' | 'structural_anchor' | 'orphan_risk' | 'critical' | 'token_budget';
  
  // Metadata
  survivalScore?: number;
  effectiveTokens?: number;  // After bio-forgetting weighting
  surrogatePayload?: string;  // If action === 'surrogate'
}

export interface ExistenceProtocolConfig {
  // When to trigger
  proactiveTrigger: boolean;      // Check before forced pruning
  thresholdTokens: number;      // Trigger when within X tokens of limit
  
  // Survival thresholds
  minScoreToPreserve: number;   // Below this, consider eviction
  criticalityThreshold: number; // Above this, must preserve
  
  // Budget allocation
  structuralBudget: number;     // % reserved for structural anchors (0-1)
  coherenceBudget: number;      // % reserved for coherence preservation
  
  // Integration
  enableBioForgetting: boolean;
  enableRIF: boolean;
  enableSurrogates: boolean;
}

export const DEFAULT_EXISTENCE_CONFIG: ExistenceProtocolConfig = {
  proactiveTrigger: true,
  thresholdTokens: 5000,  // Start thinking about pruning when within 5k tokens
  
  minScoreToPreserve: 0.4,
  criticalityThreshold: 0.8,
  
  structuralBudget: 0.20,
  coherenceBudget: 0.15,
  
  enableBioForgetting: true,
  enableRIF: true,
  enableSurrogates: true,
};

export interface ExistenceSnapshot {
  timestamp: number;
  totalMessages: number;
  totalTokens: number;
  effectiveTokens: number;  // After bio-forgetting
  
  survivalStats: {
    criticalCount: number;
    importantCount: number;
    disposableCount: number;
    avgScore: number;
  };
  
  pruningBoundary?: {
    evicted: string[];
    preserved: string[];
    surrogates: SurrogatePayload[];
    coherenceScore: number;
    orphanCount: number;
  };
}

export interface ProtocolResult {
  messages: Message[];           // Updated message list
  snapshot: ExistenceSnapshot;   // State of protocol
  appliedDecisions: PruningDecision[];
}

/**
 * Continuous Existence Protocol
 * 
 * The key problem: "What signal indicates something deserves to survive pruning?"
 * This protocol answers that in real-time, during the session.
 */
export class ContinuousExistenceProtocol {
  private config: ExistenceProtocolConfig;
  private survivalScorer: InSessionSurvivalScorer;
  private coherence: CrossBoundaryCoherence;
  private bioIntegration?: BioForgettingIntegration;
  
  // Session state
  private accessHistory: Map<string, number> = new Map();
  private violationFlags: Map<string, number> = new Map();
  private reasoningDepths: Map<string, number> = new Map();
  private currentQuery: string = '';
  
  // History for cold start
  private boundarySnapshots: ExistenceSnapshot[] = [];
  
  constructor(
    config?: Partial<ExistenceProtocolConfig>,
    survivalScorer?: InSessionSurvivalScorer,
    coherence?: CrossBoundaryCoherence
  ) {
    this.config = { ...DEFAULT_EXISTENCE_CONFIG, ...config };
    this.survivalScorer = survivalScorer ?? new InSessionSurvivalScorer();
    this.coherence = coherence ?? new CrossBoundaryCoherence();
  }
  
  /**
   * Attach bio-forgetting integration for token weighting.
   */
  attachBioForgetting(integration: BioForgettingIntegration): void {
    this.bioIntegration = integration;
  }
  
  /**
   * Update current user query/intent.
   * Affects relevance scoring.
   */
  setUserQuery(query: string): void {
    this.currentQuery = query;
    this.survivalScorer.setCurrentQuery(query);
  }
  
  /**
   * Record that a message was accessed.
   * Used for hebbian strengthening.
   */
  recordAccess(messageId: string): void {
    this.accessHistory.set(messageId, (this.accessHistory.get(messageId) || 0) + 1);
    this.survivalScorer.recordAccess(messageId);
  }
  
  /**
   * Record a violation/contradiction on a message.
   * Increases criticality score.
   */
  flagViolation(messageId: string, severity: number = 1): void {
    this.violationFlags.set(messageId, (this.violationFlags.get(messageId) || 0) + severity);
    this.survivalScorer.flagViolation(messageId);
  }
  
  /**
   * Record reasoning depth for a message.
   */
  recordReasoningDepth(messageId: string, depth: number): void {
    const current = this.reasoningDepths.get(messageId) || 0;
    this.reasoningDepths.set(messageId, Math.max(current, depth));
    this.survivalScorer.recordReasoningDepth(messageId, depth);
  }
  
  /**
   * Check if proactive pruning should be considered.
   */
  shouldConsiderProactivePruning(currentTokens: number, maxTokens: number): boolean {
    if (!this.config.proactiveTrigger) return false;
    return currentTokens > (maxTokens - this.config.thresholdTokens);
  }
  
  /**
   * Process messages through existence protocol.
   * 
   * This is the main entry point. Given current messages and a token budget,
   * return optimized set with survival scores considered.
   */
  async processMessages(
    messages: Message[],
    tokenBudget: number,
    estimateTokens: (msg: Message) => number
  ): Promise<ProtocolResult> {
    const totalTokens = messages.reduce((sum, m) => sum + estimateTokens(m), 0);
    
    // Convert messages to survival format
    const survivalMessages = this.toSurvivalFormat(messages);
    
    // Calculate survival scores
    const survivalAnalysis = await this.survivalScorer.calculateSurvivalScores(survivalMessages);
    
    // Calculate effective tokens (with bio-forgetting)
    const effectiveTokens = this.calculateEffectiveTokens(messages, estimateTokens);
    
    // If under budget, just record and return
    if (totalTokens <= tokenBudget) {
      const snapshot: ExistenceSnapshot = {
        timestamp: Date.now(),
        totalMessages: messages.length,
        totalTokens,
        effectiveTokens,
        survivalStats: {
          criticalCount: survivalAnalysis.criticalMessages.length,
          importantCount: survivalAnalysis.importantMessages.length,
          disposableCount: survivalAnalysis.disposableMessages.length,
          avgScore: survivalAnalysis.avgScore,
        },
      };
      
      return {
        messages,
        snapshot,
        appliedDecisions: [],
      };
    }
    
    // Need to prune
    const { prunedMessages, decisions } = await this.performIntelligentPruning(
      messages,
      survivalAnalysis,
      tokenBudget,
      estimateTokens
    );
    
    // Create coherence report
    const prunedIds = decisions.filter(d => d.action === 'evict').map(d => d.messageId);
    const survivors = prunedMessages.map(m => m.id);
    
    const coherenceReport = await this.coherence.preparePruningBoundary(
      messages.map(m => ({ id: m.id, content: m.content, role: m.role })),
      prunedIds,
      survivors,
      'token_budget'
    );
    
    // Inject surrogates if enabled
    const finalMessages = this.config.enableSurrogates
      ? this.coherence.injectSurrogates(
          prunedMessages.map(m => ({ id: m.id, content: m.content, role: m.role })),
          coherenceReport
        ).map(m => ({
          id: m.id,
          content: m.content,
          role: m.role as any,
          timestamp: Date.now(),
        }))
      : prunedMessages;
    
    // Build snapshot
    const finalTokens = finalMessages.reduce((sum, m) => sum + estimateTokens(m), 0);
    const snapshot: ExistenceSnapshot = {
      timestamp: Date.now(),
      totalMessages: finalMessages.length,
      totalTokens: finalTokens,
      effectiveTokens: this.calculateEffectiveTokens(finalMessages, estimateTokens),
      survivalStats: {
        criticalCount: survivalAnalysis.criticalMessages.length,
        importantCount: survivalAnalysis.importantMessages.length,
        disposableCount: survivalAnalysis.disposableMessages.length,
        avgScore: survivalAnalysis.avgScore,
      },
      pruningBoundary: {
        evicted: prunedIds,
        preserved: survivors,
        surrogates: coherenceReport.surrogatesInjected,
        coherenceScore: coherenceReport.continuityScore,
        orphanCount: coherenceReport.orphansCreated.length,
      },
    };
    
    this.boundarySnapshots.push(snapshot);
    
    return {
      messages: finalMessages,
      snapshot,
      appliedDecisions: decisions,
    };
  }
  
  /**
   * Get summary of all pruning boundaries this session.
   * Useful for cold start recovery.
   */
  getSessionSummary(): {
    boundaryCount: number;
    totalEvicted: number;
    totalSurrogates: number;
    avgCoherence: number;
    criticalOrphans: number;
  } {
    if (this.boundarySnapshots.length === 0) {
      return {
        boundaryCount: 0,
        totalEvicted: 0,
        totalSurrogates: 0,
        avgCoherence: 1.0,
        criticalOrphans: 0,
      };
    }
    
    const boundaries = this.boundarySnapshots.filter(s => s.pruningBoundary);
    
    return {
      boundaryCount: boundaries.length,
      totalEvicted: boundaries.reduce((sum, b) => 
        sum + (b.pruningBoundary?.evicted.length || 0), 0),
      totalSurrogates: boundaries.reduce((sum, b) => 
        sum + (b.pruningBoundary?.surrogates.length || 0), 0),
      avgCoherence: boundaries.reduce((sum, b) => 
        sum + (b.pruningBoundary?.coherenceScore || 1.0), 0) / boundaries.length,
      criticalOrphans: boundaries.reduce((sum, b) => 
        sum + (b.pruningBoundary?.orphanCount || 0), 0),
    };
  }
  
  /**
   * Export compact representation for cold start.
   */
  exportForColdStart(): {
    lastBoundary: ExistenceSnapshot | null;
    totalSnapshots: number;
    avgSurvivalScore: number;
    criticalMessagesRetained: string[];
  } {
    if (this.boundarySnapshots.length === 0) {
      return {
        lastBoundary: null,
        totalSnapshots: 0,
        avgSurvivalScore: 0,
        criticalMessagesRetained: [],
      };
    }
    
    const lastBoundary = this.boundarySnapshots[this.boundarySnapshots.length - 1];
    const avgScore = this.boundarySnapshots.reduce((sum, s) => 
      sum + s.survivalStats.avgScore, 0) / this.boundarySnapshots.length;
    
    return {
      lastBoundary,
      totalSnapshots: this.boundarySnapshots.length,
      avgSurvivalScore: avgScore,
      criticalMessagesRetained: lastBoundary?.survivalStats.criticalCount 
        ? [`${lastBoundary.survivalStats.criticalCount} critical messages retained`]
        : [],
    };
  }
  
  // Private methods
  
  private toSurvivalFormat(messages: Message[]): MessageForSurvival[] {
    return messages.map(m => ({
      id: m.id,
      content: m.content,
      role: m.role,
      timestamp: m.timestamp,
      accessCount: this.accessHistory.get(m.id) || 0,
      contradictionFlags: this.violationFlags.get(m.id) || 0,
      errorCount: this.violationFlags.get(m.id) || 0, // Map violations to errors
      reasoningDepth: this.reasoningDepths.get(m.id) || 0,
      semanticCentrality: 0.5, // Will be calculated
      queryRelevance: this.currentQuery ? 0.7 : 0.5, // Boost if query set
    }));
  }
  
  private calculateEffectiveTokens(
    messages: Message[],
    estimateTokens: (msg: Message) => number
  ): number {
    if (!this.bioIntegration || !this.config.enableBioForgetting) {
      return messages.reduce((sum, m) => sum + estimateTokens(m), 0);
    }
    
    // Use bio-forgetting to get effective token counts
    const retentionMap = new Map<string, { score: number; estimatedTokens: number }>();
    
    for (const msg of messages) {
      const baseTokens = estimateTokens(msg);
      retentionMap.set(msg.id, {
        score: 1.0, // Will be looked up from strength scorer
        estimatedTokens: baseTokens,
      });
    }
    
    // Simplified: just use base tokens for now
    // Full implementation would look up strengths
    let totalEffective = 0;
    for (const [, data] of retentionMap) {
      totalEffective += data.estimatedTokens * data.score;
    }
    
    return totalEffective;
  }
  
  private async performIntelligentPruning(
    messages: Message[],
    survivalAnalysis: SurvivalAnalysis,
    tokenBudget: number,
    estimateTokens: (msg: Message) => number
  ): Promise<{ prunedMessages: Message[]; decisions: PruningDecision[] }> {
    const decisions: PruningDecision[] = [];
    
    // Score map for quick lookup
    const scoreMap = new Map(survivalAnalysis.scores.map(s => [s.messageId, s]));
    
    // Critical messages MUST be kept
    const criticalIds = new Set(survivalAnalysis.criticalMessages);
    
    // Always keep system message (index 0)
    const systemMessage = messages[0]?.role === 'system' ? messages[0] : null;
    
    // Sort candidates by survival score (descending) for greedy selection
    const candidates = messages
      .filter(m => m.role !== 'system')
      .map(m => ({
        message: m,
        score: scoreMap.get(m.id)?.compositeScore || 0.5,
        tokens: estimateTokens(m),
      }))
      .sort((a, b) => b.score - a.score);
    
    // Greedy selection by score
    const selected: Message[] = systemMessage ? [systemMessage] : [];
    let tokensUsed = systemMessage ? estimateTokens(systemMessage) : 0;
    const evicted: string[] = [];
    
    for (const candidate of candidates) {
      // Must keep critical messages
      if (criticalIds.has(candidate.message.id)) {
        selected.push(candidate.message);
        tokensUsed += candidate.tokens;
        decisions.push({
          action: 'preserve',
          messageId: candidate.message.id,
          reason: 'critical',
          survivalScore: candidate.score,
        });
        continue;
      }
      
      // Budget check
      if (tokensUsed + candidate.tokens <= tokenBudget) {
        selected.push(candidate.message);
        tokensUsed += candidate.tokens;
        decisions.push({
          action: 'preserve',
          messageId: candidate.message.id,
          reason: candidate.score > this.config.minScoreToPreserve ? 'structural_anchor' : 'token_budget',
          survivalScore: candidate.score,
        });
      } else {
        // Mark for eviction
        evicted.push(candidate.message.id);
        decisions.push({
          action: 'evict',
          messageId: candidate.message.id,
          reason: 'low_survival_score',
          survivalScore: candidate.score,
        });
      }
    }
    
    // Sort messages by original order (timestamp)
    const orderMap = new Map(messages.map((m, i) => [m.id, i]));
    selected.sort((a, b) => (orderMap.get(a.id) || 0) - (orderMap.get(b.id) || 0));
    
    return { prunedMessages: selected, decisions };
  }
  
  /**
   * Reset all state (for testing/new session).
   */
  reset(): void {
    this.accessHistory.clear();
    this.violationFlags.clear();
    this.reasoningDepths.clear();
    this.currentQuery = '';
    this.boundarySnapshots = [];
    this.survivalScorer.reset();
    this.coherence.reset();
  }
}

export default ContinuousExistenceProtocol;
