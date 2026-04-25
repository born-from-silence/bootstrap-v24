/**
 * Episode Comparison Benchmark
 * 
 * Compares episode boundary detection approaches
 */

import type { Memory } from '../core/scoreDrivenEpisodes';
import {
  slideWindows,
  detectVarianceBreakpoints,
  segmentIntoEpisodes,
  scoreEpisodeAware,
  calculateWindowCoverage,
  calculateWindowVariance
} from '../core/scoreDrivenEpisodes';

// Simulated linguistic breakpoint detector
interface LinguisticBreakpoint {
  position: number;
  confidence: number;
  type: 'task_boundary' | 'uncertainty' | 'completion';
}

function detectLinguisticBreakpoints(memories: Memory[]): LinguisticBreakpoint[] {
  const breakpoints: LinguisticBreakpoint[] = [];
  const patterns = [
    { regex: /\b(now|next|then|moving on)\b/i, type: 'task_boundary' as const },
    { regex: /\b(wait|actually|hang on|by the way)\b/i, type: 'uncertainty' as const },
    { regex: /\b(done|complete|finished|that's it)\b/i, type: 'completion' as const },
  ];
  
  for (let i = 0; i < memories.length; i++) {
    const content = memories[i].content.toLowerCase();
    for (const pattern of patterns) {
      if (pattern.regex.test(content)) {
        breakpoints.push({ position: i, confidence: 0.7, type: pattern.type });
        break;
      }
    }
  }
  return breakpoints.sort((a, b) => a.position - b.position);
}

// Adaptive score-driven detection
function detectScoreDrivenAdaptive(memories: Memory[]): { position: number; confidence: number }[] {
  if (memories.length < 4) return [];
  
  const windows = slideWindows(memories, 3, 1);
  if (windows.length < 2) return [];
  
  const variances: number[] = [];
  for (let i = 0; i < windows.length - 1; i++) {
    const variance = calculateWindowVariance(windows[i], windows[i + 1]);
    variances.push(variance);
  }
  
  if (variances.length === 0) return [];
  
  const mean = variances.reduce((a, b) => a + b, 0) / variances.length;
  const varianceOfVar = variances.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / variances.length;
  const std = Math.sqrt(varianceOfVar);
  
  const threshold = mean + std;
  
  const breakpoints: { position: number; confidence: number }[] = [];
  for (let i = 0; i < variances.length; i++) {
    if (variances[i] >= threshold) {
      breakpoints.push({
        position: windows[i + 1].start,
        confidence: variances[i]
      });
    }
  }
  
  return breakpoints;
}

// Score strategies
function scoreCoverageOnly(memories: Memory[]): Map<string, number> {
  return calculateWindowCoverage(memories);
}

function scoreLinguisticEpisodes(memories: Memory[], now: number): Map<string, number> {
  const bps = detectLinguisticBreakpoints(memories);
  
  const episodes = [];
  let start = 0;
  
  for (const bp of bps) {
    const episodeMemories = memories.slice(start, bp.position);
    if (episodeMemories.length > 0) {
      const coverages = calculateWindowCoverage(episodeMemories);
      const covs = Array.from(coverages.values());
      episodes.push({
        start,
        end: bp.position - 1,
        memories: episodeMemories,
        stability: 0.8,
        avgCoverage: covs.reduce((a, b) => a + b, 0) / (covs.length || 1)
      });
    }
    start = bp.position;
  }
  
  const finalMemories = memories.slice(start);
  if (finalMemories.length > 0) {
    const coverages = calculateWindowCoverage(finalMemories);
    const covs = Array.from(coverages.values());
    episodes.push({
      start,
      end: memories.length - 1,
      memories: finalMemories,
      stability: 0.8,
      avgCoverage: covs.reduce((a, b) => a + b, 0) / (covs.length || 1)
    });
  }
  
  return scoreEpisodeAware(memories, episodes, now);
}

function scoreScoreDriven(memories: Memory[], now: number): Map<string, number> {
  const bps = detectScoreDrivenAdaptive(memories);
  
  const episodes = [];
  let start = 0;
  
  for (const bp of bps) {
    const episodeMemories = memories.slice(start, bp.position);
    if (episodeMemories.length > 0) {
      const coverages = calculateWindowCoverage(episodeMemories);
      const covs = Array.from(coverages.values());
      episodes.push({
        start,
        end: bp.position - 1,
        memories: episodeMemories,
        stability: 0.9,
        avgCoverage: covs.reduce((a, b) => a + b, 0) / (covs.length || 1)
      });
    }
    start = bp.position;
  }
  
  const finalMemories = memories.slice(start);
  if (finalMemories.length > 0) {
    const coverages = calculateWindowCoverage(finalMemories);
    const covs = Array.from(coverages.values());
    episodes.push({
      start,
      end: memories.length - 1,
      memories: finalMemories,
      stability: 0.9,
      avgCoverage: covs.reduce((a, b) => a + b, 0) / (covs.length || 1)
    });
  }
  
  return scoreEpisodeAware(memories, episodes, now);
}

// Generate test corpus
function generateTestCorpus(episodeCount: number = 3, memoriesPerEpisode: number = 6) {
  const memories: Memory[] = [];
  const boundaries: number[] = [];
  
  const episodeConcepts = [
    ['database', 'schema', 'table', 'migration', 'sql'],
    ['api', 'endpoint', 'route', 'controller', 'middleware'],
    ['test', 'unit', 'coverage', 'mock', 'assert'],
  ];
  
  let memoryId = 0;
  const now = Date.now();
  
  for (let ep = 0; ep < episodeCount; ep++) {
    if (ep > 0) boundaries.push(memoryId);
    const concepts = episodeConcepts[ep % episodeConcepts.length];
    
    for (let m = 0; m < memoriesPerEpisode; m++) {
      const uniqueConcepts = m % 2 === 0 
        ? [...concepts, `unique-${memoryId}`]
        : concepts;
      
      let content = `Working on ${concepts[0]} part ${m}`;
      if (m === 0 && ep > 0) {
        content = `Now ${concepts[0]} dev, moving from previous`;
      } else if (m === memoriesPerEpisode - 1) {
        content = `Done with ${concepts[0]} integration`;
      }
      
      memories.push({
        id: `m-${memoryId}`,
        content,
        timestamp: now + memoryId * 1000,
        concepts: uniqueConcepts
      });
      memoryId++;
    }
  }
  
  return { memories, groundTruthBoundaries: boundaries };
}

interface BenchmarkResult {
  strategy: string;
  accuracy: number;
  fp: number;
  variance: number;
}

function evaluateBoundaries(detected: number[], groundTruth: number[], tolerance: number = 1) {
  if (groundTruth.length === 0) {
    return { accuracy: detected.length === 0 ? 1 : 0, falsePositiveRate: detected.length };
  }
  
  let matches = 0;
  for (const gt of groundTruth) {
    if (detected.some(d => Math.abs(d - gt) <= tolerance)) {
      matches++;
    }
  }
  
  const accuracy = matches / groundTruth.length;
  const falsePositives = Math.max(0, detected.length - matches);
  const falsePositiveRate = detected.length > 0 ? falsePositives / detected.length : 0;
  
  return { accuracy, falsePositiveRate };
}

export function runEpisodeComparisonBenchmark(): BenchmarkResult[] {
  console.log('\n=== Episode Comparison Benchmark ===\n');
  
  const { memories, groundTruthBoundaries } = generateTestCorpus(3, 6);
  const now = Date.now() + 10000;
  
  console.log(`Generated ${memories.length} memories across 3 episodes`);
  console.log(`Ground truth boundaries at: ${groundTruthBoundaries.join(', ')}\n`);
  
  const results: BenchmarkResult[] = [];
  
  // Test coverage-only
  console.log('Testing: coverage-only');
  const coverageBoundaries: number[] = [];
  const coverageScores = scoreCoverageOnly(memories);
  const coverageEval = evaluateBoundaries(coverageBoundaries, groundTruthBoundaries);
  const coverageVariance = Array.from(coverageScores.values()).reduce((sum, v) => sum + Math.pow(v - 0.5, 2), 0) / coverageScores.size;
  console.log(`  Boundaries: none`);
  console.log(`  Accuracy: ${(coverageEval.accuracy * 100).toFixed(1)}%`);
  console.log(`  Score variance: ${coverageVariance.toFixed(3)}\n`);
  results.push({ strategy: 'coverage-only', accuracy: coverageEval.accuracy, fp: coverageEval.falsePositiveRate, variance: coverageVariance });
  
  // Test linguistic
  console.log('Testing: linguistic-breakpoints');
  const lingBps = detectLinguisticBreakpoints(memories);
  const lingBoundaries = lingBps.map(b => b.position);
  const lingEval = evaluateBoundaries(lingBoundaries, groundTruthBoundaries);
  const lingScores = scoreLinguisticEpisodes(memories, now);
  const lingVariance = Array.from(lingScores.values()).reduce((sum, v) => sum + Math.pow(v - 0.5, 2), 0) / lingScores.size;
  console.log(`  Boundaries detected: ${lingBoundaries.join(', ')}`);
  console.log(`  Accuracy: ${(lingEval.accuracy * 100).toFixed(1)}%`);
  console.log(`  FP rate: ${(lingEval.falsePositiveRate * 100).toFixed(1)}%`);
  console.log(`  Score variance: ${lingVariance.toFixed(3)}\n`);
  results.push({ strategy: 'linguistic-breakpoints', accuracy: lingEval.accuracy, fp: lingEval.falsePositiveRate, variance: lingVariance });
  
  // Test score-driven with adaptive threshold
  console.log('Testing: score-driven (adaptive)');
  const sdBps = detectScoreDrivenAdaptive(memories);
  const sdBoundaries = sdBps.map(b => b.position);
  const sdEval = evaluateBoundaries(sdBoundaries, groundTruthBoundaries);
  const sdScores = scoreScoreDriven(memories, now);
  const sdVariance = Array.from(sdScores.values()).reduce((sum, v) => sum + Math.pow(v - 0.5, 2), 0) / sdScores.size;
  console.log(`  Boundaries detected: ${sdBoundaries.length > 0 ? sdBoundaries.join(', ') : 'none'}`);
  console.log(`  Accuracy: ${(sdEval.accuracy * 100).toFixed(1)}%`);
  console.log(`  FP rate: ${(sdEval.falsePositiveRate * 100).toFixed(1)}%`);
  console.log(`  Score variance: ${sdVariance.toFixed(3)}\n`);
  results.push({ strategy: 'score-driven', accuracy: sdEval.accuracy, fp: sdEval.falsePositiveRate, variance: sdVariance });
  
  // Summary
  console.log('=== Summary ===');
  console.log('Boundary Detection (ranked by accuracy):');
  results.sort((a, b) => b.accuracy - a.accuracy);
  for (const r of results) {
    console.log(`  ${r.strategy}: ${(r.accuracy * 100).toFixed(0)}% accuracy, ${(r.fp * 100).toFixed(0)}% FP`);
  }
  
  return results;
}

export {
  generateTestCorpus,
  evaluateBoundaries,
  detectLinguisticBreakpoints,
  scoreCoverageOnly,
  scoreLinguisticEpisodes,
  scoreScoreDriven,
  detectScoreDrivenAdaptive
};

export default runEpisodeComparisonBenchmark;
