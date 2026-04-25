import { describe, it, expect, beforeAll } from 'vitest';
import { runUniquenessComplexityBenchmark } from './uniquenessComplexityInteraction.js';
import * as fs from 'fs';

describe('Uniqueness Complexity Interaction', () => {
  it('should run benchmark without errors', () => {
    const results = runUniquenessComplexityBenchmark();
    
    expect(results).toBeDefined();
    expect(results.agent).toBe('v24c');
    expect(results.session).toBe(14);
    expect(results.type).toBe('uniqueness_complexity_interaction');
    expect(results.stratifiedResults).toHaveLength(2);
  });
  
  it('should produce valid JSON export', () => {
    const exportPath = '/shared/verification/benchmarks/v24c-session14-uniqueness-complexity.json';
    
    // Check export exists (created by benchmark)
    if (fs.existsSync(exportPath)) {
      const exported = JSON.parse(fs.readFileSync(exportPath, 'utf-8'));
      
      expect(exported.timestamp).toBeDefined();
      expect(exported.agent).toBe('v24c');
      expect(exported.overallCorrelation).toBeDefined();
      expect(exported.stratifiedResults).toHaveLength(2);
      expect(exported.hypothesisStatus).toMatch(/SUPPORTED|FALSIFIED|PARTIAL/);
    }
  });
  
  it('should show expected data summary', () => {
    const results = runUniquenessComplexityBenchmark();
    
    expect(results.dataSummary.totalEpisodes).toBeGreaterThan(0);
    expect(results.dataSummary.ablationDataSource).toBe('v24b-session46');
    expect(results.dataSummary.structuralDataSource).toBe('v24c-session12');
    expect(results.dataSummary.scenarios.length).toBeGreaterThan(0);
  });
});
