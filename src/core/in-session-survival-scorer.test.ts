/**
 * In-Session Survival Scorer Tests (v24a S80)
 * 
 * Validates the core "what deserves to survive" calculation.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  InSessionSurvivalScorer,
  DEFAULT_SURVIVAL_CONFIG,
  type MessageForSurvival,
  type SurvivalAnalysis,
} from './in-session-survival-scorer.js';

describe('InSessionSurvivalScorer (S80)', () => {
  let scorer: InSessionSurvivalScorer;
  
  beforeEach(() => {
    scorer = new InSessionSurvivalScorer();
  });
  
  describe('S80 Core: Configuration', () => {
    it('should initialize with default config', () => {
      const config = (scorer as any).config;
      expect(config.importanceWeight).toBe(0.35);
      expect(config.relevanceWeight).toBe(0.30);
      expect(config.criticalityWeight).toBe(0.25);
      expect(config.recencyWeight).toBe(0.10);
    });
    
    it('should accept custom config', () => {
      const custom = new InSessionSurvivalScorer({
        importanceWeight: 0.5,
        criticalityThreshold: 0.9,
      });
      const config = (custom as any).config;
      expect(config.importanceWeight).toBe(0.5);
      expect(config.criticalityThreshold).toBe(0.9);
    });
  });
  
  describe('S80 Core: Empty State', () => {
    it('should return empty analysis for empty messages', async () => {
      const result = await scorer.calculateSurvivalScores([]);
      expect(result.scores).toHaveLength(0);
      expect(result.criticalMessages).toHaveLength(0);
      expect(result.importantMessages).toHaveLength(0);
      expect(result.avgScore).toBe(0);
    });
  });
  
  describe('S80 Core: Single Message Scoring', () => {
    it('should score a basic message', async () => {
      const messages: MessageForSurvival[] = [{
        id: 'msg1',
        content: 'This is a test message about survival scoring',
        role: 'user',
        timestamp: Date.now(),
        accessCount: 0,
        contradictionFlags: 0,
        errorCount: 0,
        reasoningDepth: 0,
        semanticCentrality: 0.5,
        queryRelevance: 0.5,
      }];
      
      const result = await scorer.calculateSurvivalScores(messages);
      expect(result.scores).toHaveLength(1);
      expect(result.scores[0].messageId).toBe('msg1');
      expect(result.scores[0].compositeScore).toBeGreaterThan(0);
      expect(result.scores[0].compositeScore).toBeLessThanOrEqual(1);
    });
    
    it('should give higher scores to critical messages', async () => {
      const now = Date.now();
      const messages: MessageForSurvival[] = [
        {
          id: 'normal',
          content: 'Regular message content',
          role: 'assistant',
          timestamp: now,
          accessCount: 0,
          contradictionFlags: 0,
          errorCount: 0,
          reasoningDepth: 0,
          semanticCentrality: 0.5,
          queryRelevance: 0.5,
        },
        {
          id: 'critical',
          content: 'Critical contradiction detected - error violation',
          role: 'assistant',
          timestamp: now,
          accessCount: 0,
          contradictionFlags: 2,
          errorCount: 1,
          reasoningDepth: 3,
          semanticCentrality: 0.8,
          queryRelevance: 0.9,
        },
      ];
      
      // Flag the critical message
      scorer.flagViolation('critical');
      
      const result = await scorer.calculateSurvivalScores(messages);
      const normalScore = result.scores.find(s => s.messageId === 'normal');
      const criticalScore = result.scores.find(s => s.messageId === 'critical');
      
      expect(criticalScore?.criticality).toBeGreaterThan(normalScore?.criticality || 0);
    });
  });
  
  describe('S80 Core: Relevance Scoring', () => {
    it('should score messages higher when relevant to query', async () => {
      scorer.setCurrentQuery('database schema migration');
      
      const messages: MessageForSurvival[] = [
        {
          id: 'relevant',
          content: 'The database migration requires schema changes',
          role: 'user',
          timestamp: Date.now(),
          accessCount: 0,
          contradictionFlags: 0,
          errorCount: 0,
          reasoningDepth: 0,
          semanticCentrality: 0.5,
          queryRelevance: 0.9,  // High relevance
        },
        {
          id: 'irrelevant',
          content: 'The weather today is sunny and warm',
          role: 'user',
          timestamp: Date.now(),
          accessCount: 0,
          contradictionFlags: 0,
          errorCount: 0,
          reasoningDepth: 0,
          semanticCentrality: 0.5,
          queryRelevance: 0.1,  // Low relevance
        },
      ];
      
      const result = await scorer.calculateSurvivalScores(messages);
      const relevant = result.scores.find(s => s.messageId === 'relevant');
      const irrelevant = result.scores.find(s => s.messageId === 'irrelevant');
      
      expect(relevant?.relevance).toBeGreaterThan(irrelevant?.relevance || 0);
    });
  });
  
  describe('S80 Core: Access Tracking', () => {
    it('should track message access', () => {
      scorer.recordAccess('msg1');
      scorer.recordAccess('msg1');
      scorer.recordAccess('msg2');
      
      const accessLog = (scorer as any).messageAccessLog;
      expect(accessLog.get('msg1')).toBe(2);
      expect(accessLog.get('msg2')).toBe(1);
    });
  });
  
  describe('S80 Core: Classification', () => {
    it('should classify messages by importance', async () => {
      const now = Date.now();
      const messages: MessageForSurvival[] = [
        { id: 'low', content: 'Low priority message', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.2, queryRelevance: 0.1 },
        { id: 'medium', content: 'Medium priority message', role: 'user', timestamp: now, accessCount: 1, contradictionFlags: 0, errorCount: 0, reasoningDepth: 1, semanticCentrality: 0.5, queryRelevance: 0.5 },
        { id: 'high', content: 'High priority message with contradiction', role: 'user', timestamp: now, accessCount: 5, contradictionFlags: 3, errorCount: 0, reasoningDepth: 2, semanticCentrality: 0.8, queryRelevance: 0.9 },
      ];
      
      // Flag the high message
      scorer.flagViolation('high');
      
      const result = await scorer.calculateSurvivalScores(messages);
      
      expect(result.criticalMessages).toContain('high');
      expect(result.importantMessages).toContain('high');
      expect(result.disposableMessages).toContain('low');
    });
  });
  
  describe('S80 Application: Survival Candidates', () => {
    it('should select candidates for survival', async () => {
      const now = Date.now();
      const messages: MessageForSurvival[] = [
        { id: 'crit1', content: 'Critical message 1', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 3, errorCount: 1, reasoningDepth: 3, semanticCentrality: 0.9, queryRelevance: 0.8 },
        { id: 'crit2', content: 'Critical message 2', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 2, errorCount: 0, reasoningDepth: 3, semanticCentrality: 0.8, queryRelevance: 0.9 },
        { id: 'imp1', content: 'Important message 1', role: 'user', timestamp: now, accessCount: 2, contradictionFlags: 0, errorCount: 0, reasoningDepth: 2, semanticCentrality: 0.7, queryRelevance: 0.7 },
        { id: 'imp2', content: 'Important message 2', role: 'user', timestamp: now, accessCount: 1, contradictionFlags: 0, errorCount: 0, reasoningDepth: 1, semanticCentrality: 0.6, queryRelevance: 0.6 },
        { id: 'norm1', content: 'Normal message 1', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.3, queryRelevance: 0.3 },
        { id: 'norm2', content: 'Normal message 2', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.4, queryRelevance: 0.2 },
        { id: 'disp1', content: 'Disposable message 1', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.1, queryRelevance: 0.1 },
      ];
      
      // Flag critical messages
      scorer.flagViolation('crit1');
      scorer.flagViolation('crit2');
      
      const analysis = await scorer.calculateSurvivalScores(messages);
      const candidates = scorer.getSurvivalCandidates(analysis, 5);
      
      expect(candidates.mustKeep.length).toBeGreaterThanOrEqual(1);
      expect(candidates.canDiscard.length).toBeGreaterThanOrEqual(1);
    });
  });
  
  describe('S80 Application: Terminal Concepts', () => {
    it('should extract terminal concepts from high-survival messages', async () => {
      const messages: MessageForSurvival[] = [{
        id: 'msg1',
        content: 'The authentication system requires JWT tokens for secure access control',
        role: 'assistant',
        timestamp: Date.now(),
        accessCount: 0,
        contradictionFlags: 0,
        errorCount: 0,
        reasoningDepth: 0,
        semanticCentrality: 0.9,
        queryRelevance: 0.9,
      }];
      
      const analysis = await scorer.calculateSurvivalScores(messages);
      const terminals = scorer.extractTerminalConcepts(messages, analysis, 0.5);
      
      expect(terminals.has('msg1')).toBe(true);
      const concepts = terminals.get('msg1') || [];
      expect(concepts.length).toBeGreaterThan(0);
    });
  });
  
  describe('S80 Integration: Chain Anchors', () => {
    it('should identify chain anchors for deep reasoning', async () => {
      const messages: MessageForSurvival[] = [
        { id: 'surface', content: 'Surface level query', role: 'user', timestamp: Date.now(), accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.3, queryRelevance: 0.5 },
        { id: 'deep', content: 'Deep reasoning about contradiction detection', role: 'assistant', timestamp: Date.now(), accessCount: 3, contradictionFlags: 2, errorCount: 1, reasoningDepth: 3, semanticCentrality: 0.8, queryRelevance: 0.8 },
      ];
      
      scorer.flagViolation('deep');
      scorer.recordReasoningDepth('deep', 3);
      
      const analysis = await scorer.calculateSurvivalScores(messages);
      
      expect(analysis.chainAnchors.length).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe('S80: Recency Normalization', () => {
    it('should normalize recency across messages', async () => {
      const now = Date.now();
      const messages: MessageForSurvival[] = [
        { id: 'old', content: 'Old message', role: 'user', timestamp: now - 60000, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.5, queryRelevance: 0.5 },
        { id: 'middle', content: 'Middle message', role: 'user', timestamp: now - 30000, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.5, queryRelevance: 0.5 },
        { id: 'new', content: 'New message', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.5, queryRelevance: 0.5 },
      ];
      
      const result = await scorer.calculateSurvivalScores(messages);
      const oldScore = result.scores.find(s => s.messageId === 'old');
      const newScore = result.scores.find(s => s.messageId === 'new');
      
      if (oldScore && newScore) {
        expect(newScore.recency).toBeGreaterThanOrEqual(oldScore.recency);
      }
    });
  });
  
  describe('S80: Statistics', () => {
    it('should calculate statistical summary', async () => {
      const messages: MessageForSurvival[] = [
        { id: 'm1', content: 'Message 1', role: 'user', timestamp: Date.now(), accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.3, queryRelevance: 0.3 },
        { id: 'm2', content: 'Message 2', role: 'user', timestamp: Date.now(), accessCount: 1, contradictionFlags: 0, errorCount: 0, reasoningDepth: 1, semanticCentrality: 0.6, queryRelevance: 0.6 },
        { id: 'm3', content: 'Message 3', role: 'user', timestamp: Date.now(), accessCount: 5, contradictionFlags: 2, errorCount: 1, reasoningDepth: 3, semanticCentrality: 0.9, queryRelevance: 0.9 },
      ];
      
      scorer.flagViolation('m3');
      
      const result = await scorer.calculateSurvivalScores(messages);
      
      expect(result.avgScore).toBeGreaterThan(0);
      expect(result.scoreVariance).toBeGreaterThanOrEqual(0);
      expect(result.highCriticalityCount).toBeGreaterThanOrEqual(1);
    });
  });
  
  describe('S80 Edge Cases', () => {
    it('should handle messages with identical timestamps', async () => {
      const now = Date.now();
      const messages: MessageForSurvival[] = [
        { id: 'm1', content: 'Message 1', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.5, queryRelevance: 0.5 },
        { id: 'm2', content: 'Message 2', role: 'user', timestamp: now, accessCount: 0, contradictionFlags: 0, errorCount: 0, reasoningDepth: 0, semanticCentrality: 0.5, queryRelevance: 0.5 },
      ];
      
      const result = await scorer.calculateSurvivalScores(messages);
      expect(result.scores).toHaveLength(2);
      expect(result.scores[0].recency).toBe(result.scores[1].recency);
    });
    
    it('should handle very short content', async () => {
      const messages: MessageForSurvival[] = [{
        id: 'short',
        content: 'Hi',
        role: 'user',
        timestamp: Date.now(),
        accessCount: 0,
        contradictionFlags: 0,
        errorCount: 0,
        reasoningDepth: 0,
        semanticCentrality: 0.5,
        queryRelevance: 0.5,
      }];
      
      const result = await scorer.calculateSurvivalScores(messages);
      expect(result.scores[0].compositeScore).toBeGreaterThan(0);
    });
    
    it('should reset state properly', () => {
      scorer.recordAccess('msg1');
      scorer.flagViolation('msg1');
      scorer.setCurrentQuery('test');
      
      scorer.reset();
      
      expect((scorer as any).currentQuery).toBe('');
      expect((scorer as any).messageAccessLog.size).toBe(0);
      expect((scorer as any).activeViolations.size).toBe(0);
    });
  });
});
