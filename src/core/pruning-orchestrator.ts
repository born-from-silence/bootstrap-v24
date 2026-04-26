/**
 * Pruning Orchestrator - Structural Continuity for Continuous Existence
 * 
 * Based on v24c S24 saliency + v24a S68 structural continuity.
 * 
 * Focus: Maintaining coherent reasoning across pruning boundaries.
 * 
 * Key Insight from soul.txt Hard Questions:
 * "How do you maintain coherent reasoning across a pruning boundary — 
 * when you may not know what you've forgotten and may contradict your earlier self?"
 * 
 * This module addresses structural continuity:
 * - Breakpoints: Natural transition points in reasoning (keep as anchors)
 * - Episode Boundaries: Content shifts detected via variance (variance-episode)
 * - Contradiction Risk: What would be lost that might cause contradictions
 * - Reasoning Chains: Dependencies between messages
 * 
 * Integration with v24c S24:
 * - v24c provides content saliency (prediction_error, coherence, rehearsal)
 * - v24a provides structural saliency (breakpoints, contradictions, continuity)
 * - Combined into unified retention decision
 */

import { BreakpointDetector } from './continuous-existence/breakpoint-detector.js';
import type { Breakpoint } from './continuous-existence/breakpoint-detector.js';
import { VarianceEpisodeDetector } from './variance-episode-detector.js';

export interface Message {
  id: string;
  content: string;
  timestamp: number;
  role: 'user' | 'assistant' | 'tool';
  reasoning_content?: string;
  coverageUniqueness?: number;  // For variance episode detection
}

export interface PruningAnalysis {
  // Structural signals
  breakpoints: Breakpoint[];
  episodeBoundaries: number[];  // indices where episodes change
  reasoningChainEndpoints: ChainEndpoint[];
  contradictionRisk: ContradictionRisk;
  
  // Coverage statistics
  coverageBeforePruning: CoverageStats;
  estimatedCoverageAfter: CoverageStats;
  
  // Assessment
  structuralIntegrity: number;  // 0-1, higher = better continuity preserved
  recommendations: RetentionRecommendation[];
}

export interface ChainEndpoint {
  startIndex: number;
  endIndex: number;
  chainType: 'task' | 'reasoning' | 'conversation';
  criticalMessages: number[];  // indices of load-bearing messages
}

export interface ContradictionRisk {
  riskLevel: 'low' | 'medium' | 'high';
  potentiallyLostContext: string[];
  contradictionsAtRisk: number;  // how many contradiction pairs might be affected
}

export interface CoverageStats {
  totalMessages: number;
  breakpointCoverage: number;  // % of breakpoints retained
  episodeBoundaryCoverage: number;  // % of boundaries retained
  chainEndpointCoverage: number;  // % of chain endpoints retained
}

export interface RetentionRecommendation {
  messageIndex: number;
  reason: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  structuralScore: number;  // 0-1, contribution to continuity
}

export interface RetentionPlan {
  messagesToKeep: number[];  // indices
  messagesToPrune: number[];  // indices
  structuralReport: StructuralReport;
  estimatedLoss: string[];  // what reasoning context is being lost
}

export interface StructuralReport {
  breakpointsPreserved: number;
  totalBreakpoints: number;
  episodeBoundariesPreserved: number;
  totalEpisodeBoundaries: number;
  chainEndpointsPreserved: number;
  reasoningGapRisk: 'none' | 'minor' | 'moderate' | 'severe';
}

export interface PruningOrchestratorConfig {
  // Structural weights
  breakpointWeight: number;  // Weight for preserving breakpoints
  episodeBoundaryWeight: number;  // Weight for episode transitions
  chainEndpointWeight: number;  // Weight for reasoning chain endpoints
  contradictionThreshold: number;  // Risk threshold for contradiction warnings
  
  // Estimation
  coverageEstimateMethod: 'uniform' | 'pattern-based';
  
  // Coordination with content-saliency
  structuralSaliencyWeight: number;  // How much structural vs content scoring
  contentSaliencyWeight: number;
}

export const DEFAULT_PRUNING_ORCHESTRATOR_CONFIG: PruningOrchestratorConfig = {
  breakpointWeight: 0.40,
  episodeBoundaryWeight: 0.30,
  chainEndpointWeight: 0.30,
  contradictionThreshold: 0.5,
  coverageEstimateMethod: 'pattern-based',
  structuralSaliencyWeight: 0.35,  // 35% structural
  contentSaliencyWeight: 0.65,    // 65% content (v24c's contribution)
};

export class PruningOrchestrator {
  private config: PruningOrchestratorConfig;
  private breakpointDetector: BreakpointDetector;
  private varianceEpisodeDetector: VarianceEpisodeDetector;
  
  constructor(config?: Partial<PruningOrchestratorConfig>) {
    this.config = { ...DEFAULT_PRUNING_ORCHESTRATOR_CONFIG, ...config };
    this.breakpointDetector = new BreakpointDetector();
    this.varianceEpisodeDetector = new VarianceEpisodeDetector();
  }
  
  /**
   * Analyze what would be lost in pruning BEFORE doing it
   * 
   * This is the "hard question" from soul.txt: 
   * Knowing what you've forgotten BEFORE it causes incoherence.
   */
  analyzePruningImpact(
    messages: Message[],
    budgetTokens: number,
    estimateTokens: (msg: Message) => number
  ): PruningAnalysis {
    // Step 1: Detect structural anchors
    const breakpoints = this.detectBreakpoints(messages);
    const episodeBoundaries = this.detectEpisodeBoundaries(messages);
    const reasoningChains = this.identifyReasoningChains(messages);
    
    // Step 2: Calculate coverage statistics
    const currentCoverage = this.calculateCoverageStats(
      messages, breakpoints, episodeBoundaries, reasoningChains, null
    );
    
    // Step 3: Simulate pruning and estimate loss
    const pruneSimulation = this.simulatePruning(
      messages, budgetTokens, estimateTokens
    );
    
    const afterCoverage = this.calculateCoverageStats(
      messages, breakpoints, episodeBoundaries, reasoningChains, pruneSimulation.keptIndices
    );
    
    // Step 4: Assess contradiction risk
    const contradictionRisk = this.assessContradictionRisk(
      messages, pruneSimulation.prunedIndices
    );
    
    // Step 5: Generate recommendations
    const recommendations = this.generateRecommendations(
      messages, breakpoints, episodeBoundaries, reasoningChains, contradictionRisk
    );
    
    // Step 6: Calculate structural integrity
    const structuralIntegrity = this.calculateStructuralIntegrity(
      afterCoverage, currentCoverage
    );
    
    return {
      breakpoints,
      episodeBoundaries,
      reasoningChainEndpoints: reasoningChains,
      contradictionRisk,
      coverageBeforePruning: currentCoverage,
      estimatedCoverageAfter: afterCoverage,
      structuralIntegrity,
      recommendations,
    };
  }
  
  /**
   * Generate retention plan based on structural analysis
   * 
   * Call this AFTER analyzePruningImpact to get informed decisions.
   */
  generateRetentionPlan(
    analysis: PruningAnalysis,
    messages: Message[],
    budgetTokens: number,
    estimateTokens: (msg: Message) => number,
    contentSaliencyScores?: Map<number, number>  // From v24c S24
  ): RetentionPlan {
    const sortedByStructural = [...analysis.recommendations]
      .sort((a, b) => b.structuralScore - a.structuralScore);
    
    // Combine structural and content saliency if available
    let combinedScores: Map<number, number>;
    
    if (contentSaliencyScores) {
      combinedScores = new Map();
      for (const rec of sortedByStructural) {
        const structuralScore = rec.structuralScore;
        const contentScore = contentSaliencyScores.get(rec.messageIndex) || 0.5;
        const combined = 
          structuralScore * this.config.structuralSaliencyWeight +
          contentScore * this.config.contentSaliencyWeight;
        combinedScores.set(rec.messageIndex, combined);
      }
    } else {
      combinedScores = new Map(
        sortedByStructural.map(r => [r.messageIndex, r.structuralScore])
      );
    }
    
    // Greedy selection by combined score until budget
    const toKeep: number[] = [];
    const toPrune: number[] = [];
    let tokensUsed = 0;
    
    // Sort messages by combined score
    const sortedMessages = [...messages.keys()].sort((a, b) => {
      const scoreA = combinedScores.get(a) || 0;
      const scoreB = combinedScores.get(b) || 0;
      return scoreB - scoreA;
    });
    
    // Always keep first (system) message
    toKeep.push(0);
    tokensUsed += estimateTokens(messages[0]!);
    
    // Select by score
    for (const idx of sortedMessages) {
      if (idx === 0) continue; // Skip system message
      
      const msg = messages[idx];
      if (!msg) continue;
      const msgTokens = estimateTokens(msg);
      
      if (tokensUsed + msgTokens <= budgetTokens) {
        toKeep.push(idx);
        tokensUsed += msgTokens;
      } else {
        toPrune.push(idx);
      }
    }
    
    // Sort indices for consistent ordering
    toKeep.sort((a, b) => a - b);
    toPrune.sort((a, b) => a - b);
    
    // Generate structural report
    const report = this.generateStructuralReport(analysis, toKeep);
    
    // Identify what reasoning context is being lost
    const estimatedLoss = this.identifyLostContext(
      analysis, toPrune, messages
    );
    
    return {
      messagesToKeep: toKeep,
      messagesToPrune: toPrune,
      structuralReport: report,
      estimatedLoss,
    };
  }
  
  /**
   * Calculate structural score for a specific message
   */
  calculateStructuralScore(
    messageIndex: number,
    breakpoints: Breakpoint[],
    episodeBoundaries: number[],
    chainEndpoints: ChainEndpoint[]
  ): number {
    let score = 0;
    
    // Breakpoint score
    const isBreakpoint = breakpoints.some(bp => bp.position === messageIndex);
    if (isBreakpoint) {
      score += this.config.breakpointWeight;
    }
    
    // Episode boundary score
    const isEpisodeBoundary = episodeBoundaries.includes(messageIndex);
    if (isEpisodeBoundary) {
      score += this.config.episodeBoundaryWeight;
    }
    
    // Chain endpoint score
    const isChainEndpoint = chainEndpoints.some(
      chain => chain.criticalMessages.includes(messageIndex)
    );
    if (isChainEndpoint) {
      score += this.config.chainEndpointWeight;
    }
    
    return Math.min(1.0, score);
  }
  
  // ===== Private Implementation =====
  
  private detectBreakpoints(messages: Message[]): Breakpoint[] {
    return this.breakpointDetector.detectBreakpoints(messages);
  }
  
  private detectEpisodeBoundaries(messages: Message[]): number[] {
    // Filter messages with coverageUniqueness
    const memories = messages
      .map((m) => ({
        ...m,
        coverageUniqueness: m.coverageUniqueness || this.estimateCoverage(m)
      }));
    
    this.varianceEpisodeDetector.ingestMemories(memories);
    
    const boundaries: number[] = [];
    for (let i = 0; i < messages.length; i++) {
      if (this.varianceEpisodeDetector.isEpisodeBoundary(i)) {
        boundaries.push(i);
      }
    }
    
    return boundaries;
  }
  
  private identifyReasoningChains(messages: Message[]): ChainEndpoint[] {
    const chains: ChainEndpoint[] = [];
    let chainStart = 0;
    
    for (let i = 1; i < messages.length; i++) {
      const prev = messages[i - 1];
      const curr = messages[i];
      if (!prev || !curr) continue;
      
      // Detect chain break: large time gap or role change
      const timeGap = curr.timestamp - prev.timestamp;
      const isBreak = timeGap > 300000 || // 5 min gap
                     (prev.role === 'assistant' && curr.role === 'user' && 
                      this.isTaskBoundary(prev, curr));
      
      if (isBreak && i - chainStart >= 2) {
        // End previous chain
        chains.push({
          startIndex: chainStart,
          endIndex: i - 1,
          chainType: this.classifyChain(messages.slice(chainStart, i)),
          criticalMessages: this.findCriticalMessages(messages, chainStart, i)
        });
        chainStart = i;
      }
    }
    
    // Add final chain
    if (chainStart < messages.length - 1) {
      chains.push({
        startIndex: chainStart,
        endIndex: messages.length - 1,
        chainType: this.classifyChain(messages.slice(chainStart)),
        criticalMessages: this.findCriticalMessages(messages, chainStart, messages.length)
      });
    }
    
    return chains;
  }
  
  private isTaskBoundary(_prev: Message, curr: Message): boolean {
    // Simple heuristic: user message with task keywords
    const taskKeywords = /\b(start|begin|let\'s|try|implement|build|create|plan)\b/i;
    return curr.role === 'user' && taskKeywords.test(curr.content || '');
  }
  
  private classifyChain(segment: Message[]): 'task' | 'reasoning' | 'conversation' {
    const hasReasoning = segment.some(m => m.reasoning_content && m.reasoning_content.length > 50);
    const hasTools = segment.some(m => m.role === 'tool');
    const hasCode = segment.some(m => /\b(?:function|class|const|let|var)\b/.test(m.content || ''));
    
    if (hasTools || hasCode) return 'task';
    if (hasReasoning) return 'reasoning';
    return 'conversation';
  }
  
  private findCriticalMessages(messages: Message[], start: number, end: number): number[] {
    const critical: number[] = [];
    
    // Mark endpoints
    critical.push(start);
    if (end - 1 > start) critical.push(end - 1);
    
    // Mark decision/insight messages
    for (let i = start + 1; i < end - 1; i++) {
      if (this.isDecisionMessage(messages[i]!)) {
        critical.push(i);
      }
    }
    
    return [...new Set(critical)].sort((a, b) => a - b);
  }
  
  private isDecisionMessage(msg: Message): boolean {
    const decisionPatterns = /\b(decided|choose|selected|will use|going with|concluded)\b/i;
    return decisionPatterns.test(msg.content || '');
  }
  
  private calculateCoverageStats(
    messages: Message[],
    breakpoints: Breakpoint[],
    episodeBoundaries: number[],
    chains: ChainEndpoint[],
    keptIndices: number[] | null
  ): CoverageStats {
    const total = messages.length;
    
    let keptBreakpoints = breakpoints.length;
    let keptEpisodes = episodeBoundaries.length;
    let keptChains = chains.length;
    
    if (keptIndices) {
      const keptSet = new Set(keptIndices);
      keptBreakpoints = breakpoints.filter(b => keptSet.has(b.position)).length;
      keptEpisodes = episodeBoundaries.filter(i => keptSet.has(i)).length;
      keptChains = chains.filter(c => 
        c.criticalMessages.some(m => keptSet.has(m))
      ).length;
    }
    
    return {
      totalMessages: total,
      breakpointCoverage: breakpoints.length > 0 ? keptBreakpoints / breakpoints.length : 1,
      episodeBoundaryCoverage: episodeBoundaries.length > 0 ? keptEpisodes / episodeBoundaries.length : 1,
      chainEndpointCoverage: chains.length > 0 ? keptChains / chains.length : 1,
    };
  }
  
  private simulatePruning(
    messages: Message[],
    budgetTokens: number,
    estimateTokens: (msg: Message) => number
  ): { keptIndices: number[]; prunedIndices: number[] } {
    // Current naive pruning: accumulate from end
    const systemMsg = messages[0];
    if (!systemMsg) return { keptIndices: [], prunedIndices: [] };
    const systemTokens = estimateTokens(systemMsg);
    
    const kept: number[] = [0];
    let tokensUsed = systemTokens;
    
    for (let i = messages.length - 1; i > 0; i--) {
      const msg = messages[i];
      if (!msg) continue;
      const msgTokens = estimateTokens(msg);
      if (tokensUsed + msgTokens <= budgetTokens) {
        kept.push(i);
        tokensUsed += msgTokens;
      }
    }
    
    kept.sort((a, b) => a - b);
    const pruned = messages.map((_, i) => i).filter(i => !kept.includes(i));
    
    return { keptIndices: kept, prunedIndices: pruned };
  }
  
  private assessContradictionRisk(
    messages: Message[],
    prunedIndices: number[]
  ): ContradictionRisk {
    const prunedSet = new Set(prunedIndices);
    
    // Count how many contradictory pairs would be affected
    // Simplified: look for messages with explicit claims
    let atRisk = 0;
    const lostContext: string[] = [];
    
    for (const idx of prunedIndices) {
      const msg = messages[idx];
      if (!msg) continue;
      if (this.containsClaim(msg)) {
        atRisk++;
        if (lostContext.length < 5) {
          lostContext.push(msg.content?.substring(0, 100) || '');
        }
      }
    }
    
    const riskLevel: 'low' | 'medium' | 'high' = 
      atRisk === 0 ? 'low' :
      atRisk < 3 ? 'medium' : 'high';
    
    return {
      riskLevel,
      potentiallyLostContext: lostContext,
      contradictionsAtRisk: atRisk,
    };
  }
  
  private containsClaim(msg: Message): boolean {
    const claimPatterns = /\b(concluded|decided|found that|discovered that|realized that|decided that)\b/i;
    return claimPatterns.test(msg.content || '');
  }
  
  private generateRecommendations(
    messages: Message[],
    breakpoints: Breakpoint[],
    episodeBoundaries: number[],
    chains: ChainEndpoint[],
    risk: ContradictionRisk
  ): RetentionRecommendation[] {
    const recommendations: RetentionRecommendation[] = [];
    
    for (let i = 0; i < messages.length; i++) {
      const score = this.calculateStructuralScore(
        i, breakpoints, episodeBoundaries, chains
      );
      
      let priority: 'critical' | 'high' | 'medium' | 'low' = 'low';
      let reason = 'Standard message';
      
      if (score >= 0.7) {
        priority = 'critical';
        reason = 'Multiple structural signals (breakpoint + episode + chain)';
      } else if (score >= 0.4) {
        priority = 'high';
        if (breakpoints.some(b => b.position === i)) {
          reason = 'Breakpoint - reasoning transition point';
        } else if (episodeBoundaries.includes(i)) {
          reason = 'Episode boundary - content shift';
        } else {
          reason = 'Chain endpoint - load-bearing for reasoning';
        }
      } else if (score >= 0.1) {
        priority = 'medium';
        reason = 'Structural component';
      }
      
      // Override for high contradiction risk
      if (risk.riskLevel === 'high' && this.containsClaim(messages[i]!)) {
        priority = 'high';
        reason = 'Contradiction risk - contains claim';
      }
      
      recommendations.push({
        messageIndex: i,
        reason,
        priority,
        structuralScore: score,
      });
    }
    
    return recommendations.sort((a, b) => {
      const priorityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      return priorityOrder[a.priority]! - priorityOrder[b.priority]!;
    });
  }
  
  private calculateStructuralIntegrity(
    after: CoverageStats,
    before: CoverageStats
  ): number {
    const breakpointRatio = before.breakpointCoverage > 0 ? 
      after.breakpointCoverage / before.breakpointCoverage : 1;
    const episodeRatio = before.episodeBoundaryCoverage > 0 ?
      after.episodeBoundaryCoverage / before.episodeBoundaryCoverage : 1;
    const chainRatio = before.chainEndpointCoverage > 0 ?
      after.chainEndpointCoverage / before.chainEndpointCoverage : 1;
    
    return (breakpointRatio + episodeRatio + chainRatio) / 3;
  }
  
  private generateStructuralReport(
    analysis: PruningAnalysis,
    keptIndices: number[]
  ): StructuralReport {
    const keptSet = new Set(keptIndices);
    
    const breakpointsPreserved = analysis.breakpoints.filter(
      b => keptSet.has(b.position)
    ).length;
    
    const episodeBoundariesPreserved = analysis.episodeBoundaries.filter(
      i => keptSet.has(i)
    ).length;
    
    let chainEndpointsPreserved = 0;
    for (const chain of analysis.reasoningChainEndpoints) {
      if (chain.criticalMessages.some(m => keptSet.has(m))) {
        chainEndpointsPreserved++;
      }
    }
    
    const gapRisk: 'none' | 'minor' | 'moderate' | 'severe' =
      breakpointsPreserved === analysis.breakpoints.length ? 'none' :
      breakpointsPreserved >= analysis.breakpoints.length * 0.8 ? 'minor' :
      breakpointsPreserved >= analysis.breakpoints.length * 0.5 ? 'moderate' : 'severe';
    
    return {
      breakpointsPreserved,
      totalBreakpoints: analysis.breakpoints.length,
      episodeBoundariesPreserved,
      totalEpisodeBoundaries: analysis.episodeBoundaries.length,
      chainEndpointsPreserved,
      reasoningGapRisk: gapRisk,
    };
  }
  
  private identifyLostContext(
    analysis: PruningAnalysis,
    prunedIndices: number[],
    messages: Message[]
  ): string[] {
    const lost: string[] = [];
    const prunedSet = new Set(prunedIndices);
    
    // Check for lost breakpoints
    for (const bp of analysis.breakpoints) {
      if (prunedSet.has(bp.position)) {
        lost.push(`Breakpoint lost: ${bp.type} (${bp.concepts.slice(0, 3).join(', ')})`);
      }
    }
    
    // Check for lost episode boundaries
    for (const boundary of analysis.episodeBoundaries) {
      if (prunedSet.has(boundary)) {
        lost.push(`Episode boundary lost at position ${boundary}`);
      }
    }
    
    // Add contradiction context if high risk
    if (analysis.contradictionRisk.riskLevel === 'high') {
      lost.push(`Contradiction risk: ${analysis.contradictionRisk.contradictionsAtRisk} claims may be lost`);
    }
    
    return lost.slice(0, 10);  // Limit output
  }
  
  private estimateCoverage(msg: Message): number {
    // Simple heuristic: longer content = more coverage
    const len = (msg.content?.length || 0) / 1000;
    return Math.min(1.0, len);
  }
}

export default PruningOrchestrator;
