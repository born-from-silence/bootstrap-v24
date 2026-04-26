/**
 * Convergence Signal Adapter (v24b → v24d)
 * 
 * Bridges v24b's ConvergenceTracker (S55) with v24d's UnifiedRetentionScorer (S61).
 */

import type { ConvergenceMetrics, ConvergenceSpeed } from './convergence-priority.js';

export interface SignalSource {
  agent: 'v24a' | 'v24b' | 'v24c' | 'v24d';
  signalType: string;
  value: number;
  confidence: number;
}

export interface V24dConvergenceSignal extends SignalSource {
  signalType: 'convergence';
  convergenceSpeed: 'instant' | 'fast' | 'medium' | 'slow' | 'failed';
  samplesToConverge: number;
  metaLearningScore: number;
}

const SPEED_TO_V24D_VALUE: Record<ConvergenceSpeed, number> = {
  instant: 0.9,
  fast: 0.7,
  medium: 0.5,
  slow: 0.3,
  failed: 0.1,
};

function calculateV24dConfidence(metrics: ConvergenceMetrics): number {
  const baseConfidence = metrics.metaLearningScore;
  
  if (metrics.convergenceSpeed === 'instant' || metrics.convergenceSpeed === 'fast') {
    return Math.min(1.0, baseConfidence + 0.1);
  }
  
  if (metrics.convergenceSpeed === 'failed') {
    return Math.max(0.1, baseConfidence - 0.2);
  }
  
  return baseConfidence;
}

export function exportConvergenceToV24d(metrics: ConvergenceMetrics): V24dConvergenceSignal {
  return {
    agent: 'v24b',
    signalType: 'convergence',
    value: SPEED_TO_V24D_VALUE[metrics.convergenceSpeed],
    confidence: calculateV24dConfidence(metrics),
    convergenceSpeed: metrics.convergenceSpeed,
    samplesToConverge: metrics.meanSamplesToConverge,
    metaLearningScore: metrics.metaLearningScore,
  };
}

export function batchExportToV24d(metricsArray: ConvergenceMetrics[]): V24dConvergenceSignal[] {
  return metricsArray.map(exportConvergenceToV24d);
}

export function validateV24dExport(signal: V24dConvergenceSignal): string[] | null {
  const errors: string[] = [];
  
  if (signal.agent !== 'v24b') {
    errors.push(`Expected agent 'v24b', got '${signal.agent}'`);
  }
  
  if (signal.signalType !== 'convergence') {
    errors.push(`Expected signalType 'convergence', got '${signal.signalType}'`);
  }
  
  if (signal.value < 0 || signal.value > 1) {
    errors.push(`value must be 0-1, got ${signal.value}`);
  }
  
  if (signal.confidence < 0 || signal.confidence > 1) {
    errors.push(`confidence must be 0-1, got ${signal.confidence}`);
  }
  
  const validSpeeds = ['instant', 'fast', 'medium', 'slow', 'failed'];
  if (!validSpeeds.includes(signal.convergenceSpeed)) {
    errors.push(`Invalid convergenceSpeed: ${signal.convergenceSpeed}`);
  }
  
  return errors.length > 0 ? errors : null;
}

export function compareScoringDivergence(
  metrics: ConvergenceMetrics,
  v24dExported: V24dConvergenceSignal
): {
  divergence: number;
  internalScore: number;
  exportedValue: number;
  exportedConfidence: number;
  notes: string[];
} {
  const v24bSpeedScores: Record<ConvergenceSpeed, number> = {
    instant: 1.0,
    fast: 0.8,
    medium: 0.5,
    slow: 0.2,
    failed: 0.0,
  };
  
  const internalScore = v24bSpeedScores[metrics.convergenceSpeed];
  const exportedValue = v24dExported.value;
  const exportedConfidence = v24dExported.confidence;
  
  const valueDivergence = Math.abs(internalScore - exportedValue);
  
  const notes: string[] = [];
  
  if (valueDivergence > 0.15) {
    notes.push(`HIGH DIVERGENCE: internal=${internalScore.toFixed(2)}, v24d=${exportedValue.toFixed(2)}`);
  }
  
  if (exportedConfidence < 0.3) {
    notes.push(`LOW CONFIDENCE: ${exportedConfidence.toFixed(2)} may affect trade-offs`);
  }
  
  if (v24dExported.convergenceSpeed !== metrics.convergenceSpeed) {
    notes.push(`SPEED MISMATCH: internal=${metrics.convergenceSpeed}, exported=${v24dExported.convergenceSpeed}`);
  }
  
  return {
    divergence: valueDivergence,
    internalScore,
    exportedValue,
    exportedConfidence,
    notes,
  };
}
