/**
 * Tests for Variance-Contradiction Validation
 */

import { describe, it, expect } from 'vitest';
import { runVarianceContradictionValidation } from './varianceContradictionValidation';

describe('Variance-Contradiction Validation', () => {
  it('should run validation without errors', () => {
    const results = runVarianceContradictionValidation();
    
    expect(results).toBeDefined();
    expect(results.counts).toBeDefined();
    expect(results.counts.total).toBeGreaterThan(0);
    expect(results.counts.highCoverageFalse).toBe(20);
    expect(results.counts.temporalShift).toBe(20);
    expect(results.counts.tiedCoverage).toBe(20);
  });

  it('should show variance patterns by type', () => {
    const results = runVarianceContradictionValidation();
    
    // Should have all three types
    expect(results.byType['tied-coverage']).toBeDefined();
    expect(results.byType['high-coverage-false']).toBeDefined();
    expect(results.byType['temporal-shift']).toBeDefined();
    
    // Each should have data
    expect(results.byType['high-coverage-false'].length).toBe(20);
    expect(results.byType['temporal-shift'].length).toBe(20);
    expect(results.byType['tied-coverage'].length).toBe(20);
  });

  it('should calculate correlations', () => {
    const results = runVarianceContradictionValidation();
    
    expect(results.correlations).toBeDefined();
    expect(typeof results.correlations.covTruth).toBe('number');
    expect(typeof results.correlations.timeTruth).toBe('number');
    expect(typeof results.correlations.covTime).toBe('number');
  });
  
  it('should identify high-coverage-false as high variance', () => {
    const results = runVarianceContradictionValidation();
    
    const hcData = results.byType['high-coverage-false'];
    const avgVariation = hcData.reduce((a, b) => a + b.coverageVariance, 0) / hcData.length;
    
    // High-coverage-false should have highest variance
    expect(avgVariation).toBeGreaterThan(0.1);
  });
  
  it('should identify temporal-shift with time signal', () => {
    const results = runVarianceContradictionValidation();
    
    // Temporal-shift should have time-recency correlation
    const tsData = results.byType['temporal-shift'];
    const avgTimeGap = tsData.reduce((a, b) => a + b.timeGap, 0) / tsData.length;
    
    // Should be several days
    expect(avgTimeGap).toBeGreaterThan(24 * 60 * 60 * 1000 * 80); // > 80 days
  });
});
