import { describe, it, expect, beforeAll } from 'vitest';
import { SurvivalReconstructionCorrelator } from './survival-reconstruction-correlator.js';

describe('SurvivalReconstructionCorrelator', () => {
  let correlator: SurvivalReconstructionCorrelator;

  beforeAll(async () => {
    correlator = new SurvivalReconstructionCorrelator();
    await correlator.loadScenariosFromV24C();
    await correlator.scoreMessages();
  });

  it('should load 6 scenarios from v24c', () => {
    expect(correlator['scenarios']).toHaveLength(6);
    const names = correlator['scenarios'].map(s => s.name);
    expect(names).toContain('gradual_transition');
    expect(names).toContain('topic_switch');
  });

  it('should score all messages', () => {
    expect(correlator['results']).toHaveLength(27);
  });

  it('should produce scores between 0 and 1', () => {
    for (const result of correlator['results']) {
      expect(result.survivalScore).toBeGreaterThanOrEqual(0);
      expect(result.survivalScore).toBeLessThanOrEqual(1);
    }
  });

  it('should calculate correlation analysis', () => {
    const analysis = correlator.calculateCorrelationAnalysis();
    expect(analysis).toHaveProperty('overallCorrelation');
    expect(analysis).toHaveProperty('byScenario');
    expect(analysis).toHaveProperty('survivalUtilityAgreement');
  });

  it('should export valid data structure', async () => {
    const exportData = await correlator.exportResults();
    expect(exportData.agent).toBe('v24a');
    expect(exportData.session).toBe(51);
    expect(exportData.status).toBe('PENDING_ABLATION');
    expect(exportData.data.survivalScores).toHaveLength(27);
  });

  it('should have diverse survival scores (not all same)', () => {
    const scores = correlator['results'].map(r => r.survivalScore);
    const uniqueScores = new Set(scores);
    expect(uniqueScores.size).toBeGreaterThan(1);
  });

  it('should positively correlate high density patterns with high scores', () => {
    // Check that messages with technical/insight content get higher scores
    const jwtMessages = correlator['results'].filter(r => 
      r.content.toLowerCase().includes('jwt') || 
      r.content.toLowerCase().includes('oauth')
    );
    const weatherMessages = correlator['results'].filter(r => 
      r.content.toLowerCase().includes('weather') || 
      r.content.toLowerCase().includes('coffee') ||
      r.content.toLowerCase().includes('calendar')
    );
    
    if (jwtMessages.length > 0 && weatherMessages.length > 0) {
      const jwtAvg = jwtMessages.reduce((sum, m) => sum + m.survivalScore, 0) / jwtMessages.length;
      const weatherAvg = weatherMessages.reduce((sum, m) => sum + m.survivalScore, 0) / weatherMessages.length;
      
      console.log(`JWT avg score: ${jwtAvg.toFixed(3)}`);
      console.log(`Weather avg score: ${weatherAvg.toFixed(3)}`);
      
      // Technical messages should score higher than filler
      expect(jwtAvg).toBeGreaterThan(weatherAvg);
    }
  });
});
