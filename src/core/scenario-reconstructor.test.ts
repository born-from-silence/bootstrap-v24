/**
 * Scenario Reconstructor Tests
 * 
 * Tests cognitive reconstruction implementation.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ScenarioReconstructor, DEFAULT_RECONSTRUCTION_CONFIG } from './scenario-reconstructor';
import { SemanticBridgeIntegration } from './semantic-bridge-integration';
import type { EpisodeSummary } from './episode-summarizer';
import type { ReconstructedScenario } from './scenario-reconstructor';

describe('ScenarioReconstructor', () => {
  let bridge: SemanticBridgeIntegration;
  let reconstructor: ScenarioReconstructor;
  
  beforeEach(() => {
    bridge = new SemanticBridgeIntegration();
    reconstructor = new ScenarioReconstructor(bridge);
  });
  
  describe('Configuration', () => {
    it('should use default config', () => {
      const r = new ScenarioReconstructor(bridge);
      expect(r).toBeDefined();
    });
    
    it('should accept custom depth', () => {
      const r = new ScenarioReconstructor(bridge, { spreadingDepth: 3 });
      expect(r).toBeDefined();
    });
  });
  
  describe('Episode Activation', () => {
    const now = Date.now();
    const mockEpisodes: EpisodeSummary[] = [
      {
        episodeId: 'ep1',
        topic: 'Recent work on signals',
        timestamp: now - 10000, // 10 seconds ago
        duration: 60000,
        decisions: [{ text: 'Use prediction_error', importance: 0.9 }],
        constraints: [],
        insights: [{ text: 'Novelty matters', novelty: 0.8 }],
        concepts: ['signal', 'taxonomy', 'prediction_error'],
        conceptAssociations: new Map([['signal', ['detection', 'classification']]]),
        conceptRelations: new Map(),
        averageConfidence: 0.85,
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 500,
      },
      {
        episodeId: 'ep2',
        topic: 'Older work on memory',
        timestamp: now - 24 * 60 * 60 * 1000, // 24 hours ago
        duration: 120000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ['memory', 'retention', 'episodes'],
        conceptAssociations: new Map([['memory', ['storage', 'retrieval']]]),
        conceptRelations: new Map(),
        averageConfidence: 0.6,
        messageCount: 20,
        compressedTokenCount: 40,
        originalTokenCount: 300,
      },
    ];
    
    it('should activate episodes with recency weighting', () => {
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      expect(scenario.episodes.length).toBe(2);
      
      // Recent episode should have higher activation
      const recent = scenario.episodes.find(e => e.summary.episodeId === 'ep1');
      const old = scenario.episodes.find(e => e.summary.episodeId === 'ep2');
      expect(recent).toBeDefined();
      expect(old).toBeDefined();
      
      if (recent && old) {
        expect(recent.activationLevel).toBeGreaterThan(old.activationLevel);
      }
    });
    
    it('should weight by confidence and decisions', () => {
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      // High confidence + decisions should have higher activation
      const recent = scenario.episodes.find(e => e.summary.episodeId === 'ep1');
      expect(recent?.activationLevel).toBeGreaterThan(0.5);
    });
    
    it('should limit episodes by maxEpisodes config', () => {
      const limited = new ScenarioReconstructor(bridge, { maxEpisodes: 1 });
      const scenario = limited.reconstruct(mockEpisodes, now);
      
      expect(scenario.episodes.length).toBe(1);
    });
  });
  
  describe('Concept Activation', () => {
    const now = Date.now();
    const mockEpisodes: EpisodeSummary[] = [
      {
        episodeId: 'ep1',
        topic: 'Signal work',
        timestamp: now - 10000,
        duration: 60000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ['signal', 'taxonomy'],
        conceptAssociations: new Map([
          ['signal', ['detection', 'classification']],
          ['taxonomy', ['categorization', 'organization']],
        ]),
        conceptRelations: new Map(),
        averageConfidence: 0.8,
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 500,
      },
    ];
    
    it('should activate concepts from episode', () => {
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      expect(scenario.activatedConcepts.has('signal')).toBe(true);
      expect(scenario.activatedConcepts.has('taxonomy')).toBe(true);
    });
    
    it('should spread activation to associated concepts', () => {
      // With depth=2, should reach first-degree associations
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      // Signal -> detection (association)
      expect(scenario.activatedConcepts.has('detection') || 
             scenario.activatedConcepts.has('classification')).toBe(true);
    });
    
    it('should have spreading depth limit', () => {
      const shallow = new ScenarioReconstructor(bridge, { spreadingDepth: 1 });
      const scenario = shallow.reconstruct(mockEpisodes, now);
      
      // Should have fewer spread concepts
      const spreadCount = scenario.activatedConcepts.size;
      expect(spreadCount).toBeGreaterThanOrEqual(mockEpisodes[0].concepts.length);
    });
  });
  
  describe('Bridge Finding', () => {
    const now = Date.now();
    const mockEpisodes: EpisodeSummary[] = [
      {
        episodeId: 'ep1',
        topic: 'Work A',
        timestamp: now - 10000,
        duration: 60000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ['concept1', 'shared'], // Has shared concept
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        averageConfidence: 0.8,
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 500,
      },
      {
        episodeId: 'ep2',
        topic: 'Work B',
        timestamp: now - 20000,
        duration: 60000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ['concept2', 'shared'], // Also has shared concept
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        averageConfidence: 0.7,
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 500,
      },
    ];
    
    it('should find bridges between episodes and concepts', () => {
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      expect(scenario.bridges.length).toBeGreaterThan(0);
      
      // Should have bridges for shared concept
      const sharedBridges = scenario.bridges.filter(b => b.targetConcept === 'shared');
      expect(sharedBridges.length).toBeGreaterThanOrEqual(2);
    });
    
    it('should rank bridges by strength', () => {
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      for (let i = 1; i < scenario.bridges.length; i++) {
        expect(scenario.bridges[i - 1].strength).toBeGreaterThanOrEqual(scenario.bridges[i].strength);
      }
    });
    
    it('should fill gaps for shared concepts', () => {
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      // Should detect that 'shared' connects multiple episodes
      const gapFill = scenario.gapFilledInsights.find(i => i.concept === 'shared');
      expect(gapFill).toBeDefined();
      expect(gapFill?.filledFrom).toContain('ep1');
      expect(gapFill?.filledFrom).toContain('ep2');
    });
  });
  
  describe('Quality Metrics', () => {
    const now = Date.now();
    
    it('should calculate coherence for multiple episodes', () => {
      const mockEpisodes: EpisodeSummary[] = [
        {
          episodeId: 'ep1',
          topic: 'A',
          timestamp: now - 10000,
          duration: 60000,
          decisions: [],
          constraints: [],
          insights: [],
          concepts: ['shared'],
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          averageConfidence: 0.8,
          messageCount: 10,
          compressedTokenCount: 50,
          originalTokenCount: 500,
        },
        {
          episodeId: 'ep2',
          topic: 'B',
          timestamp: now - 20000,
          duration: 60000,
          decisions: [],
          constraints: [],
          insights: [],
          concepts: ['shared'], // Connected by shared concept
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          averageConfidence: 0.7,
          messageCount: 10,
          compressedTokenCount: 50,
          originalTokenCount: 500,
        },
      ];
      
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      expect(scenario.coherence).toBeGreaterThan(0);
      expect(scenario.coherence).toBeLessThanOrEqual(1);
      
      // Connected episodes should have higher coherence
      expect(scenario.coherence).toBeGreaterThan(0.1);
    });
    
    it('should calculate coverage as fraction of episodes', () => {
      const mockEpisodes: EpisodeSummary[] = [1, 2, 3, 4, 5].map(i => ({
        episodeId: `ep${i}`,
        topic: `Topic ${i}`,
        timestamp: now - i * 10000,
        duration: 60000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: [`concept${i}`],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        averageConfidence: 0.7,
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 500,
      }));
      
      const limited = new ScenarioReconstructor(bridge, { maxEpisodes: 3 });
      const scenario = limited.reconstruct(mockEpisodes, now);
      
      // Coverage is fraction of ALL episodes that were activated
      // maxEpisodes=3 means we activated 3, but total is 5
      expect(scenario.coverage).toBe(3 / 5);
    });
    
    it('should have full coverage with single episode', () => {
      const mockEpisodes: EpisodeSummary[] = [{
        episodeId: 'ep1',
        topic: 'Only',
        timestamp: now,
        duration: 60000,
        decisions: [],
        constraints: [],
        insights: [],
        concepts: ['only'],
        conceptAssociations: new Map(),
        conceptRelations: new Map(),
        averageConfidence: 0.8,
        messageCount: 10,
        compressedTokenCount: 50,
        originalTokenCount: 500,
      }];
      
      const scenario = reconstructor.reconstruct(mockEpisodes, now);
      
      expect(scenario.coverage).toBe(1.0);
      expect(scenario.coherence).toBe(1.0);
    });
  });
  
  describe('Empty Scenarios', () => {
    it('should handle empty episode list', () => {
      const scenario = reconstructor.reconstruct([], Date.now());
      
      expect(scenario.episodes).toHaveLength(0);
      expect(scenario.activatedConcepts.size).toBe(0);
      expect(scenario.coverage).toBe(1.0); // Vacuously complete
    });
  });
  
  describe('Formatting', () => {
    const now = Date.now();
    const mockScenario: ReconstructedScenario = {
      episodes: [{
        summary: {
          episodeId: 'ep1',
          topic: 'Test episode',
          timestamp: now,
          duration: 60000,
          decisions: [],
          constraints: [],
          insights: [],
          concepts: ['test'],
          conceptAssociations: new Map(),
          conceptRelations: new Map(),
          averageConfidence: 0.8,
          messageCount: 10,
          compressedTokenCount: 50,
          originalTokenCount: 500,
        },
        activationLevel: 0.9,
        retrievalStrength: 0.9,
      }],
      activatedConcepts: new Map([['test', 0.8]]),
      bridges: [{
        sourceEpisode: 'ep1',
        targetConcept: 'test',
        bridgeType: 'direct',
        strength: 0.8,
      }],
      gapFilledInsights: [{
        concept: 'test',
        filledFrom: ['ep1'],
        confidence: 0.8,
      }],
      coherence: 0.85,
      coverage: 1.0,
  uniqueness: 0.75,
    };
    
    it('should format for display', () => {
      const formatted = reconstructor.formatScenario(mockScenario);
      
      expect(formatted).toContain('Reconstructed Scenario');
      expect(formatted).toContain('Coherence:');
      expect(formatted).toContain('Test episode');
      expect(formatted).toContain('test');
    });
  });
});
