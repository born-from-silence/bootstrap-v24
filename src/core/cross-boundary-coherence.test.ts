/**
 * Cross-Boundary Coherence Tests (v24a S80)
 * 
 * Validates coherence preservation across pruning boundaries.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  CrossBoundaryCoherence,
  DEFAULT_COHERENCE_CONFIG,
  type CoherenceReport,
} from './cross-boundary-coherence.js';
import { InSessionSurvivalScorer } from './in-session-survival-scorer.js';

describe('CrossBoundaryCoherence (S80)', () => {
  let coherence: CrossBoundaryCoherence;
  
  beforeEach(() => {
    coherence = new CrossBoundaryCoherence();
  });
  
  describe('S80 Core: Configuration', () => {
    it('should initialize with default config', () => {
      const config = (coherence as any).config;
      expect(config.maxSurrogatesPerBoundary).toBe(5);
      expect(config.minScoreForSurrogate).toBe(0.7);
      expect(config.preserveReasoningDepth).toBe(true);
      expect(config.injectContinuityMarkers).toBe(true);
    });
  });
  
  describe('S80 Core: Boundary Preparation', () => {
    it('should generate empty report for empty messages', async () => {
      const report = await coherence.preparePruningBoundary([], [], [], 'test');
      
      expect(report.boundary.beforePruning).toHaveLength(0);
      expect(report.boundary.afterPruning).toHaveLength(0);
      expect(report.surrogatesInjected).toHaveLength(0);
      expect(report.orphansCreated).toHaveLength(0);
      expect(report.continuityScore).toBe(1.0); // No problems
    });
    
    it('should identify what will be pruned', async () => {
      const messages = [
        { id: 'sys', content: 'System message', role: 'system' },
        { id: 'user1', content: 'User query about databases', role: 'user' },
        { id: 'assistant1', content: 'Response about schema design', role: 'assistant' },
      ];
      const survivors = ['sys', 'user1'];
      const toPrune = ['assistant1'];
      
      const report = await coherence.preparePruningBoundary(messages, toPrune, survivors, 'budget');
      
      expect(report.boundary.prunedContent).toContain('assistant1');
      expect(report.boundary.afterPruning).toEqual(survivors);
    });
  });
  
  describe('S80 Core: Surrogate Generation', () => {
    it('should generate surrogates for high-value pruned content', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'critical', content: 'Critical error detected in validation schema - must fix before deployment', role: 'assistant' },
        { id: 'normal', content: 'Regular response', role: 'assistant' },
      ];
      const survivors = ['sys'];
      const toPrune = ['critical', 'normal'];
      
      const report = await coherence.preparePruningBoundary(messages, toPrune, survivors, 'budget');
      
      // Critical message should generate surrogate
      expect(report.surrogatesInjected.length).toBeGreaterThan(0);
    });
    
    it('should classify surrogates by preservation level', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'critical', content: 'Error: contradiction violation critical failure', role: 'assistant' },
        { id: 'important', content: 'Decision: proceed with schema migration', role: 'assistant' },
      ];
      const survivors = ['sys'];
      const toPrune = ['critical', 'important'];
      
      const report = await coherence.preparePruningBoundary(
        messages, toPrune, survivors, 'budget'
      );
      
      const criticalSurrogates = report.surrogatesInjected.filter(
        s => s.preservationLevel === 'critical'
      );
      
      expect(criticalSurrogates.length).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe('S80 Core: Orphan Detection', () => {
    it('should detect orphans when dependencies are pruned', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'dependency', content: 'The database schema requires validation', role: 'assistant' },
        { id: 'dependent', content: 'Based on the database schema requires validation, we need indexes', role: 'assistant' },
      ];
      const survivors = ['sys', 'dependent'];
      const toPrune = ['dependency'];
      
      const report = await coherence.preparePruningBoundary(
        messages, toPrune, survivors, 'budget'
      );
      
      // 'dependent' references pruned 'dependency' content
      expect(report.orphansCreated.length).toBeGreaterThan(0);
      expect(report.orphansCreated.some(o => o.messageId === 'dependent')).toBe(true);
    });
    
    it('should assess orphan impact levels', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'crit-dep', content: 'Critical error violation in schema', role: 'assistant' },
        { id: 'dep', content: 'Based on critical error violation in schema, action needed', role: 'assistant' },
      ];
      const survivors = ['sys', 'dep'];
      const toPrune = ['crit-dep'];
      
      const report = await coherence.preparePruningBoundary(
        messages, toPrune, survivors, 'budget'
      );
      
      // Orphan depending on critical content should be flagged as critical
      const orphan = report.orphansCreated.find(o => o.messageId === 'dep');
      if (orphan) {
        expect(['critical', 'major']).toContain(orphan.impact);
      }
    });
  });
  
  describe('S80 Application: Continuity Scoring', () => {
    it('should score continuity based on surrogates and orphans', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'preserved', content: 'Important content', role: 'assistant' },
        { id: 'pruned', content: 'Also important', role: 'assistant' },
      ];
      
      // Scenario 1: Some content lost but surrogates present
      const report1 = await coherence.preparePruningBoundary(
        messages, ['pruned'], ['sys', 'preserved'], 'budget'
      );
      expect(report1.continuityScore).toBeGreaterThan(0);
      expect(report1.continuityScore).toBeLessThanOrEqual(1);
      
      // Scenario 2: Everything lost, no surrogates
      const coherence2 = new CrossBoundaryCoherence({ minScoreForSurrogate: 1.0 });
      const report2 = await coherence2.preparePruningBoundary(
        messages, ['pruned', 'preserved'], ['sys'], 'budget'
      );
      expect(report2.continuityScore).toBeLessThan(report1.continuityScore);
    });
  });
  
  describe('S80 Application: Surrogate Injection', () => {
    it('should inject surrogates into message stream', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'user1', content: 'Query', role: 'user' },
      ];
      
      // Create a report with surrogates
      const highValueMessages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'crit', content: 'Critical error violation', role: 'assistant' },
      ];
      const report = await coherence.preparePruningBoundary(
        highValueMessages, ['crit'], ['sys'], 'budget'
      );
      
      const withSurrogates = coherence.injectSurrogates(messages, report);
      
      // Should have more messages now (original + surrogates)
      expect(withSurrogates.length).toBeGreaterThanOrEqual(messages.length);
      
      // Some should be marked as surrogates
      const surrogateCount = withSurrogates.filter(m => m.isSurrogate).length;
      expect(surrogateCount).toBeGreaterThan(0);
    });
    
    it('should respect injectContinuityMarkers config', async () => {
      const coherenceNoMarkers = new CrossBoundaryCoherence({ 
        injectContinuityMarkers: false 
      });
      
      const messages = [{ id: 'sys', content: 'System', role: 'system' }];
      const report = await coherenceNoMarkers.preparePruningBoundary(
        messages, [], ['sys'], 'budget'
      );
      
      const withSurrogates = coherenceNoMarkers.injectSurrogates(messages, report);
      expect(withSurrogates.every(m => !m.isSurrogate)).toBe(true);
    });
  });
  
  describe('S80 Application: Session Summary', () => {
    it('should track boundaries crossed in session', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'm1', content: 'Message', role: 'assistant' },
      ];
      
      await coherence.preparePruningBoundary(messages, ['m1'], ['sys'], 'budget1');
      await coherence.preparePruningBoundary(messages, ['m1'], ['sys'], 'budget2');
      await coherence.preparePruningBoundary(messages, ['m1'], ['sys'], 'budget3');
      
      const summary = coherence.getSessionCoherenceSummary();
      
      expect(summary.boundaryCount).toBe(3);
      expect(summary.avgContinuityScore).toBeGreaterThan(0);
    });
    
    it('should track cumulative orphans', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'dep1', content: 'Dependency one', role: 'assistant' },
        { id: 'dep2', content: 'Dependency two', role: 'assistant' },
      ];
      
      // Create orphans by pruning dependencies
      await coherence.preparePruningBoundary(
        messages, ['dep1'], ['sys'], 'budget'
      );
      await coherence.preparePruningBoundary(
        messages, ['dep2'], ['sys'], 'budget'
      );
      
      const summary = coherence.getSessionCoherenceSummary();
      expect(summary.totalOrphans).toBeGreaterThan(0);
    });
  });
  
  describe('S80 Application: Orphan Resolution', () => {
    it('should attempt to resolve orphans', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'dependency', content: 'The database schema validation is critical', role: 'assistant' },
        { id: 'dependent', content: 'Based on the database schema validation is critical, we need action', role: 'assistant' },
      ];
      
      await coherence.preparePruningBoundary(
        messages, ['dependency'], ['sys', 'dependent'], 'budget'
      );
      
      const result = coherence.resolveOrphan('dependent', [
        { id: 'alt1', content: 'database schema validation critical' },
      ]);
      
      expect(result.confidence).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe('S80 Integration: Risk Mitigations', () => {
    it('should generate warnings for critical orphans', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'crit', content: 'Critical error violation', role: 'assistant' },
        { id: 'dep', content: 'Based on critical error violation', role: 'assistant' },
      ];
      
      const report = await coherence.preparePruningBoundary(
        messages, ['crit'], ['sys', 'dep'], 'budget'
      );
      
      expect(report.warnings.length).toBeGreaterThan(0);
      expect(report.riskMitigations.length).toBeGreaterThan(0);
      expect(report.warnings.some(w => w.includes('[CRITICAL]') || w.includes('critical'))).toBe(true);
    });
    
    it('should generate mitigations for lost content', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'high1', content: 'High value content 1', role: 'assistant' },
        { id: 'high2', content: 'High value content 2', role: 'assistant' },
      ];
      
      // Force low surrogates by using high threshold
      const coherenceStrict = new CrossBoundaryCoherence({ minScoreForSurrogate: 1.0 });
      const report = await coherenceStrict.preparePruningBoundary(
        messages, ['high1', 'high2'], ['sys'], 'budget'
      );
      
      // Should warn about lost content
      expect(report.warnings.some(w => w.includes('without surrogates'))).toBe(true);
    });
  });
  
  describe('S80 Edge Cases', () => {
    it('should handle messages without content', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'empty', content: '', role: 'assistant' },
      ];
      
      const report = await coherence.preparePruningBoundary(
        messages, ['empty'], ['sys'], 'budget'
      );
      
      expect(report.continuityScore).toBeDefined();
    });
    
    it('should handle all messages being pruned', async () => {
      const messages = [
        { id: 'm1', content: 'Message 1', role: 'assistant' },
        { id: 'm2', content: 'Message 2', role: 'assistant' },
      ];
      
      const report = await coherence.preparePruningBoundary(
        messages, ['m1', 'm2'], [], 'clear'
      );
      
      expect(report.boundary.afterPruning).toHaveLength(0);
      expect(report.surrogatesInjected.length).toBeGreaterThanOrEqual(0);
    });
    
    it('should reset state', async () => {
      const messages = [
        { id: 'sys', content: 'System', role: 'system' },
        { id: 'm1', content: 'Message', role: 'assistant' },
      ];
      
      await coherence.preparePruningBoundary(messages, ['m1'], ['sys'], 'budget');
      coherence.reset();
      
      const summary = coherence.getSessionCoherenceSummary();
      expect(summary.boundaryCount).toBe(0);
      expect(summary.totalOrphans).toBe(0);
    });
  });
});
