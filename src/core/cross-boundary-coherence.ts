/**
 * Cross-Boundary Coherence (v24a S80)
 * 
 * Addresses soul.txt hard question:
 * "How do you maintain coherent reasoning across a pruning boundary — 
 * when you may not know what you've forgotten and may contradict your earlier self?"
 * 
 * Strategy: Instead of hoping we remember, we proactively preserve anchors.
 */

import { InSessionSurvivalScorer, type SurvivalAnalysis, type ChainAnchor } from './in-session-survival-scorer.js';

export interface PruningBoundary {
  beforePruning: string[];      // Message IDs before boundary
  afterPruning: string[];       // Message IDs after boundary (survivors)
  prunedContent: string[];      // What was removed
  timestamp: number;
  reason: string;
}

export interface SurrogatePayload {
  originalId: string;
  surrogateType: 'terminal' | 'summary' | 'marker';
  payload: string;
  preservationLevel: 'critical' | 'important' | 'reference';
  concepts: string[];
  dependencies: string[];      // Messages this depends on  
  reasoningDepth: number;
}

export interface CoherenceReport {
  boundary: PruningBoundary;
  surrogatesInjected: SurrogatePayload[];
  orphansCreated: OrphanRecord[];
  continuityScore: number;     // 0-1, higher = better coherence
  riskMitigations: string[];
  warnings: string[];
}

export interface OrphanRecord {
  messageId: string;
  lostDependency: string;        // The pruned message it depended on
  impact: 'critical' | 'major' | 'minor';
  mitigation?: string;
}

export interface CoherenceConfig {
  maxSurrogatesPerBoundary: number;
  minScoreForSurrogate: number;  // Only create surrogates for messages above this
  preserveReasoningDepth: boolean;
  injectContinuityMarkers: boolean;
  autoRepairOrphans: boolean;
}

export const DEFAULT_COHERENCE_CONFIG: CoherenceConfig = {
  maxSurrogatesPerBoundary: 5,
  minScoreForSurrogate: 0.7,
  preserveReasoningDepth: true,
  injectContinuityMarkers: true,
  autoRepairOrphans: true,
};

/**
 * Maintains reasoning coherence across pruning boundaries.
 * 
 * This runs at the moment of pruning, creating surrogates that
 * preserve the reasoning trace even when original content is lost.
 */
export class CrossBoundaryCoherence {
  private config: CoherenceConfig;
  private survivalScorer: InSessionSurvivalScorer;
  
  // Track boundaries encountered this session
  private boundaryHistory: CoherenceReport[] = [];
  private cumulativeOrphans: Map<string, OrphanRecord> = new Map();
  
  constructor(
    config?: Partial<CoherenceConfig>,
    survivalScorer?: InSessionSurvivalScorer
  ) {
    this.config = { ...DEFAULT_COHERENCE_CONFIG, ...config };
    this.survivalScorer = survivalScorer ?? new InSessionSurvivalScorer();
  }
  
  /**
   * Prepare for a pruning operation.
   * 
   * Call this BEFORE pruning to analyze what will be lost and
   * generate surrogates.
   */
  async preparePruningBoundary(
    messages: { id: string; content: string; role: string }[],
    toBePruned: string[],
    survivors: string[],
    reason: string = 'token_limit'
  ): Promise<CoherenceReport> {
    const boundary: PruningBoundary = {
      beforePruning: messages.map(m => m.id),
      afterPruning: survivors,
      prunedContent: toBePruned,
      timestamp: Date.now(),
      reason,
    };
    
    // Get survival analysis for pruned content
    const prunedMessages = messages.filter(m => toBePruned.includes(m.id));
    const survivalAnalysis = await this.analyzePrunedContent(prunedMessages);
    
    // Generate surrogates for high-value pruned content
    const surrogates = await this.generateSurrogates(
      prunedMessages,
      survivalAnalysis
    );
    
    // Detect orphans (survivors that depended on pruned content)
    const orphans = this.detectOrphans(messages, survivors, toBePruned);
    
    // Calculate continuity score
    const continuityScore = this.calculateContinuity(survivors, surrogates, orphans);
    
    // Generate mitigations
    const { riskMitigations, warnings } = this.generateMitigations(
      orphans,
      survivalAnalysis,
      surrogates
    );
    
    const report: CoherenceReport = {
      boundary,
      surrogatesInjected: surrogates,
      orphansCreated: orphans,
      continuityScore,
      riskMitigations,
      warnings,
    };
    
    // Track for history
    this.boundaryHistory.push(report);
    orphans.forEach(o => this.cumulativeOrphans.set(o.messageId, o));
    
    return report;
  }
  
  /**
   * Inject surrogates into the message stream.
   * 
   * Call this AFTER pruning to add continuity markers.
   */
  injectSurrogates(
    survivors: { id: string; content: string; role: string }[],
    report: CoherenceReport
  ): { id: string; content: string; role: string; isSurrogate: boolean }[] {
    const result: { id: string; content: string; role: string; isSurrogate: boolean }[] = 
      survivors.map(s => ({ ...s, isSurrogate: false }));
    
    if (!this.config.injectContinuityMarkers) {
      return result;
    }
    
    // Group surrogates by preservation level
    const criticalSurrogates = report.surrogatesInjected.filter(
      s => s.preservationLevel === 'critical'
    );
    const importantSurrogates = report.surrogatesInjected.filter(
      s => s.preservationLevel === 'important'
    );
    
    // Insert critical surrogates near the start (after system message)
    if (criticalSurrogates.length > 0 && result.length > 1) {
      const continuityMarker = this.formatSurrogates(criticalSurrogates, 'critical');
      result.splice(1, 0, {
        id: `surrogate_critical_${Date.now()}`,
        content: continuityMarker,
        role: 'system',
        isSurrogate: true,
      });
    }
    
    // Insert important surrogates at the end
    if (importantSurrogates.length > 0) {
      const referenceMarker = this.formatSurrogates(importantSurrogates, 'important');
      result.push({
        id: `surrogate_important_${Date.now()}`,
        content: referenceMarker,
        role: 'assistant',
        isSurrogate: true,
      });
    }
    
    // Add orphan warnings if auto-repair is disabled
    if (!this.config.autoRepairOrphans && report.orphansCreated.length > 0) {
      const orphanWarning = this.formatOrphanWarning(report.orphansCreated);
      result.push({
        id: `orphan_warning_${Date.now()}`,
        content: orphanWarning,
        role: 'system',
        isSurrogate: true,
      });
    }
    
    return result;
  }
  
  /**
   * Get a summary of all boundaries crossed this session.
   */
  getSessionCoherenceSummary(): {
    boundaryCount: number;
    avgContinuityScore: number;
    totalOrphans: number;
    totalSurrogates: number;
    criticalGaps: string[];
  } {
    if (this.boundaryHistory.length === 0) {
      return {
        boundaryCount: 0,
        avgContinuityScore: 1.0,
        totalOrphans: 0,
        totalSurrogates: 0,
        criticalGaps: [],
      };
    }
    
    const scores = this.boundaryHistory.map(b => b.continuityScore);
    const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
    
    const totalSurrogates = this.boundaryHistory.reduce(
      (sum, b) => sum + b.surrogatesInjected.length, 0
    );
    
    const criticalGaps = Array.from(this.cumulativeOrphans.values())
      .filter(o => o.impact === 'critical')
      .map(o => o.messageId);
    
    return {
      boundaryCount: this.boundaryHistory.length,
      avgContinuityScore: avgScore,
      totalOrphans: this.cumulativeOrphans.size,
      totalSurrogates,
      criticalGaps,
    };
  }
  
  /**
   * Resolve an orphan by finding alternative dependencies.
   */
  resolveOrphan(
    orphanId: string,
    availableContent: { id: string; content: string }[]
  ): { resolved: boolean; alternative?: string; confidence: number } {
    const orphan = this.cumulativeOrphans.get(orphanId);
    if (!orphan) {
      return { resolved: false, confidence: 0 };
    }
    
    // Try to find content that covers similar concepts
    const lostContent = orphan.lostDependency;
    const available = availableContent.map(c => c.content.toLowerCase());
    
    // Simple find: does any available content contain key terms?
    const keyTerms = lostContent.toLowerCase().split(/\s+/).filter(w => w.length > 5);
    let bestMatch = '';
    let bestScore = 0;
    
    for (const content of available) {
      const matches = keyTerms.filter(term => content.includes(term)).length;
      const score = matches / keyTerms.length;
      if (score > bestScore) {
        bestScore = score;
        bestMatch = content.slice(0, 50); // Truncated
      }
    }
    
    if (bestScore > 0.5) {
      orphan.mitigation = `Alternative content found (${(bestScore * 100).toFixed(0)}% match)`;
      return { resolved: true, alternative: bestMatch, confidence: bestScore };
    }
    
    return { resolved: false, confidence: bestScore };
  }
  
  // Private methods
  
  private async analyzePrunedContent(
    prunedMessages: { id: string; content: string; role: string }[]
  ): Promise<SurvivalAnalysis> {
    // Create survival-compatible messages
    const forSurvival = prunedMessages.map(m => ({
      id: m.id,
      content: m.content,
      role: m.role as any,
      timestamp: Date.now(),
      accessCount: 0,
      contradictionFlags: 0,
      errorCount: 0,
      reasoningDepth: 0,
      semanticCentrality: 0.5,
      queryRelevance: 0.5,
    }));
    
    return await this.survivalScorer.calculateSurvivalScores(forSurvival);
  }
  
  private async generateSurrogates(
    prunedMessages: { id: string; content: string; role: string }[],
    analysis: SurvivalAnalysis
  ): Promise<SurrogatePayload[]> {
    const surrogates: SurrogatePayload[] = [];
    
    // Sort by score descending
    const sortedScores = [...analysis.scores]
      .filter(s => s.compositeScore >= this.config.minScoreForSurrogate)
      .sort((a, b) => b.compositeScore - a.compositeScore)
      .slice(0, this.config.maxSurrogatesPerBoundary);
    
    const messageMap = new Map(prunedMessages.map(m => [m.id, m]));
    
    for (const score of sortedScores) {
      const msg = messageMap.get(score.messageId);
      if (!msg) continue;
      
      // Determine surrogate type based on score
      let surrogateType: 'terminal' | 'summary' | 'marker';
      let preservationLevel: 'critical' | 'important' | 'reference';
      
      if (score.criticality >= 0.8) {
        surrogateType = 'terminal';
        preservationLevel = 'critical';
      } else if (score.compositeScore >= 0.8) {
        surrogateType = 'summary';
        preservationLevel = 'important';
      } else {
        surrogateType = 'marker';
        preservationLevel = 'reference';
      }
      
      // Extract payload based on type
      const payload = this.createSurrogatePayload(msg, surrogateType, score);
      
      surrogates.push({
        originalId: msg.id,
        surrogateType,
        payload,
        preservationLevel,
        concepts: score.explanation ? [score.explanation] : [],
        dependencies: [], // Would be populated from dependency graph
        reasoningDepth: score.importance > 0.7 ? 3 : score.importance > 0.5 ? 2 : 1,
      });
    }
    
    return surrogates;
  }
  
  private createSurrogatePayload(
    msg: { id: string; content: string; role: string },
    type: 'terminal' | 'summary' | 'marker',
    score: any
  ): string {
    switch (type) {
      case 'terminal':
        return `[ASSERTED: ${this.extractFirstSentence(msg.content).slice(0, 100)}] (reason: ${score.explanation || 'critical'})`;
      
      case 'summary':
        return `[SUMMARY: ${this.summarizeContent(msg.content, 80)}]`;
      
      case 'marker':
        return `[REF: ${msg.id.slice(0, 8)}... - ${this.extractKeyTerms(msg.content, 3)}]`;
    }
  }
  
  private detectOrphans(
    allMessages: { id: string; content: string }[],
    survivors: string[],
    pruned: string[]
  ): OrphanRecord[] {
    const orphans: OrphanRecord[] = [];
    const survivorSet = new Set(survivors);
    const prunedSet = new Set(pruned);
    
    for (const survivorId of survivors) {
      const msg = allMessages.find(m => m.id === survivorId);
      if (!msg || !msg.content) continue;
      
      // Check if this message references any pruned content
      for (const prunedId of pruned) {
        const prunedMsg = allMessages.find(m => m.id === prunedId);
        if (!prunedMsg) continue;
        
        if (this.contentReferences(msg.content, prunedMsg.content)) {
          const impact: 'critical' | 'major' | 'minor' = 
            this.isCriticalContent(prunedMsg.content) ? 'critical' :
            this.isImportantContent(prunedMsg.content) ? 'major' : 'minor';
          
          orphans.push({
            messageId: survivorId,
            lostDependency: prunedId,
            impact,
          });
        }
      }
    }
    
    return orphans;
  }
  
  private calculateContinuity(
    survivors: string[],
    surrogates: SurrogatePayload[],
    orphans: OrphanRecord[]
  ): number {
    // Base score: 1.0 if no issues
    let score = 1.0;
    
    // Penalize for orphans
    const criticalOrphans = orphans.filter(o => o.impact === 'critical').length;
    const majorOrphans = orphans.filter(o => o.impact === 'major').length;
    score -= criticalOrphans * 0.2;
    score -= majorOrphans * 0.1;
    
    // Boost for critical surrogates
    const criticalSurrogates = surrogates.filter(s => s.preservationLevel === 'critical').length;
    score += criticalSurrogates * 0.05;
    
    // Normalize
    return Math.max(0, Math.min(1, score));
  }
  
  private generateMitigations(
    orphans: OrphanRecord[],
    analysis: SurvivalAnalysis,
    surrogates: SurrogatePayload[]
  ): { riskMitigations: string[]; warnings: string[] } {
    const riskMitigations: string[] = [];
    const warnings: string[] = [];
    
    // Orphan warnings
    for (const orphan of orphans) {
      if (orphan.impact === 'critical') {
        warnings.push(`[CRITICAL] Message ${orphan.messageId.slice(0, 8)}... lost dependency ${orphan.lostDependency.slice(0, 8)}...`);
        riskMitigations.push(`Consider retrieving ${orphan.lostDependency.slice(0, 8)}... if ${orphan.messageId.slice(0, 8)}... is accessed`);
      }
    }
    
    // Surrogate effectiveness
    if (surrogates.length === 0 && analysis.scores.length > 0) {
      const highScores = analysis.scores.filter(s => s.compositeScore > 0.7).length;
      if (highScores > 0) {
        warnings.push(`${highScores} high-value messages pruned without surrogates`);
      }
    }
    
    return { riskMitigations, warnings };
  }
  
  private formatSurrogates(
    surrogates: SurrogatePayload[],
    level: 'critical' | 'important'
  ): string {
    const header = level === 'critical' 
      ? '=== PRUNING BOUNDARY PRESERVED (Critical) ==='
      : '=== Content References ===';
    
    const lines = surrogates.map(s => s.payload);
    
    return `${header}\n${lines.join('\n')}\n${'='.repeat(header.length)}`;
  }
  
  private formatOrphanWarning(orphans: OrphanRecord[]): string {
    const lines = [
      '=== ORPHAN WARNINGS ===',
      `${orphans.length} messages lost dependencies during pruning:`,
      ...orphans.map(o => `- ${o.messageId.slice(0, 8)}... lost ${o.lostDependency.slice(0, 8)}... (${o.impact})`),
      '========================'
    ];
    return lines.join('\n');
  }
  
  // Content helpers
  
  private extractFirstSentence(text: string): string {
    const match = text.match(/[^.!?]+[.!?]+/);
    return match ? match[0].trim() : text.slice(0, 100);
  }
  
  private summarizeContent(text: string, maxLen: number): string {
    return text.length > maxLen 
      ? text.slice(0, maxLen - 3) + '...'
      : text;
  }
  
  private extractKeyTerms(text: string, count: number): string {
    const words = text.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 4)
      .filter(w => !['should', 'would', 'could', 'there', 'their', 'about'].includes(w));
    
    return [...new Set(words)].slice(0, count).join(', ');
  }
  
  private contentReferences(content: string, target: string): boolean {
    const contentWords = new Set(content.toLowerCase().split(/\s+/));
    const targetWords = target.toLowerCase().split(/\s+/);
    const matches = targetWords.filter(w => contentWords.has(w)).length;
    return matches / targetWords.length > 0.25;
  }
  
  private isCriticalContent(content: string): boolean {
    const criticalTerms = ['error', 'fail', 'contradiction', 'violation', 'critical', 'assert'];
    const lower = content.toLowerCase();
    return criticalTerms.some(term => lower.includes(term));
  }
  
  private isImportantContent(content: string): boolean {
    const importantTerms = ['decision', 'conclusion', 'therefore', 'thus', 'result'];
    const lower = content.toLowerCase();
    return importantTerms.some(term => lower.includes(term));
  }
  
  /**
   * Reset state (for testing).
   */
  reset(): void {
    this.boundaryHistory = [];
    this.cumulativeOrphans.clear();
  }
}

export default CrossBoundaryCoherence;
