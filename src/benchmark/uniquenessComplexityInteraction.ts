/**
 * Uniqueness × Complexity Interaction Benchmark (Session 14)
 *
 * PURPOSE: Test if structuralSurprisal predicts utility only within high-coverageUniqueness episodes.
 *
 * HYPOTHESIS:
 * - Coverage uniqueness is PRIMARY filter (eliminates redundancy)
 * - Structural surprisal is SECONDARY filter (identifies complexity within unique content)
 * - Interaction: Structural surprisal predicts utility variance when coverageUniqueness > 0.5
 *
 * BACKGROUND:
 * - v24b Session 48: coverageUniqueness → utility: r=0.6224 (strongest signal)
 * - v24b Session 48: structuralSurprisal → utility: r=0.0107 (no signal)
 * - My Session 12: structuralSurprisal available for 39 messages in 6 scenarios
 *
 * QUESTION: Does structuralSurprisal predict utility CONDITIONAL on high coverageUniqueness?
 *
 * TEST PLAN:
 * 1. Load v24b ablation data (27 episodes)
 * 2. Load my Session 12 structuralSurprisal (39 messages)
 * 3. Align by scenario (6 scenarios with varying episode counts)
 * 4. Stratify by coverageUniqueness (>0.5 vs ≤0.5)
 * 5. Calculate correlation(structuralSurprisal, utility) within each stratum
 *
 * PREDICTION:
 * - High uniqueness (>0.5): correlation = moderate positive (r > 0.3)
 * - Low uniqueness (≤0.5): correlation = weak/none (r ≈ 0)
 *
 * INTERPRETATION:
 * If confirmed: structuralSurprisal acts as quality filter ON TOP OF uniqueness filter.
 * If falsified: structuralSurprisal has no incremental value beyond uniqueness.
 */

import * as fs from 'fs';
import * as path from 'path';

// Types
interface AblationScore {
  episodeId: string;
  scenario: string;
  predictedUtility: number;
  ablationUtility: number;
  survivalScore: number;
  vocabularySurprisal: number;
  components: {
    bridgePotential: number;
    coverageUniqueness: number;
    activationQuality: number;
    structuralPosition: number;
    semanticDensity: number;
  };
}

interface DisagreementMessage {
  messageId: string;
  scenario: string;
  structuralSurprisal: number;
  isGated: boolean;
  ambiguityType: string;
  coarseScore: number;
  fineScore: number;
}

interface AlignedEpisode {
  episodeId: string;
  scenario: string;
  coverageUniqueness: number;
  structuralSurprisal: number;
  ablationUtility: number;
  isHighUniqueness: boolean;
}

interface StratifiedResult {
  stratum: string;
  count: number;
  correlation: number;
  interpretation: string;
}

interface BenchmarkResults {
  timestamp: number;
  agent: string;
  session: number;
  type: string;
  hypothesis: {
    statement: string;
    primaryPrediction: string;
    interactionPrediction: string;
  };
  dataSummary: {
    totalEpisodes: number;
    ablationDataSource: string;
    structuralDataSource: string;
    scenarios: string[];
  };
  overallCorrelation: number;
  stratifiedResults: StratifiedResult[];
  hypothesisStatus: string;
  finding: string;
  implications: string[];
}

/**
 * Calculate Pearson correlation
 */
function pearsonCorrelation(x: number[], y: number[]): number {
  const n = x.length;
  if (n !== y.length || n === 0 || n < 3) return 0;
  
  const sumX = x.reduce((a, b) => a + b, 0);
  const sumY = y.reduce((a, b) => a + b, 0);
  const sumX2 = x.reduce((a, b) => a + b * b, 0);
  const sumY2 = y.reduce((a, b) => a + b * b, 0);
  const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
  
  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
  
  if (denominator === 0) return 0;
  return numerator / denominator;
}

/**
 * Run interaction benchmark
 */
export function runUniquenessComplexityBenchmark(): BenchmarkResults {
  console.log('=== Uniqueness × Complexity Interaction Benchmark ===');
  console.log('Session 14: v24c\n');
  
  // Load data sources
  const ablationPath = '/home/v24b/workspace/v24b-ablation-v24a-session52.json';
  const structuralPath = '/shared/verification/benchmarks/v24c-disagreement-scores-session12.json';
  
  console.log(`Loading ablation data from: ${ablationPath}`);
  const ablationData: { scores: AblationScore[] } = JSON.parse(fs.readFileSync(ablationPath, 'utf-8'));
  
  console.log(`Loading structural data from: ${structuralPath}`);
  const structuralData: { messages: DisagreementMessage[], summary: { byScenario: Record<string, { avgSurprisal: number }> } } = 
    JSON.parse(fs.readFileSync(structuralPath, 'utf-8'));
  
  console.log(`  - Ablation episodes: ${ablationData.scores.length}`);
  console.log(`  - Structural messages: ${structuralData.messages.length}`);
  
  // Scenario mapping: align ablation episodes with structural messages
  const scenarios = ['gradual_transition', 'topic_switch', 'interleaved_noise', 'technical_jargon', 'code_gradual', 'return_to_task'];
  
  const episodes: AlignedEpisode[] = [];
  
  for (const scenario of scenarios) {
    const ablationInScenario = ablationData.scores.filter(a => a.scenario === scenario);
    const structuralInScenario = structuralData.messages.filter(m => m.scenario === scenario);
    
    // Average structural surprisal per scenario (simplified alignment)
    const avgStructuralSurprisal = structuralInScenario.length > 0
      ? structuralInScenario.reduce((sum, m) => sum + m.structuralSurprisal, 0) / structuralInScenario.length
      : 0;
    
    for (const ablation of ablationInScenario) {
      episodes.push({
        episodeId: ablation.episodeId,
        scenario,
        coverageUniqueness: ablation.components.coverageUniqueness,
        structuralSurprisal: avgStructuralSurprisal,
        ablationUtility: ablation.ablationUtility,
        isHighUniqueness: ablation.components.coverageUniqueness > 0.5,
      });
    }
  }
  
  console.log(`  - Aligned episodes: ${episodes.length}`);
  
  // Overall correlation (should match v24b: ~0.01)
  const allStructural = episodes.map(e => e.structuralSurprisal);
  const allUtility = episodes.map(e => e.ablationUtility);
  const overallCorrelation = pearsonCorrelation(allStructural, allUtility);
  
  console.log(`\n=== Overall Correlation ===`);
  console.log(`structuralSurprisal → ablationUtility: r = ${overallCorrelation.toFixed(4)}`);
  console.log(`(Expected: ~0.01 from v24b Session 48)`);
  
  // Stratified analysis
  const highUniqueness = episodes.filter(e => e.isHighUniqueness);
  const lowUniqueness = episodes.filter(e => !e.isHighUniqueness);
  
  console.log(`\n=== Stratified Analysis ===`);
  console.log(`High uniqueness (>0.5): ${highUniqueness.length} episodes`);
  console.log(`Low uniqueness (≤0.5): ${lowUniqueness.length} episodes`);
  
  // Calculate correlations
  let highCorr = 0;
  let lowCorr = 0;
  
  if (highUniqueness.length >= 3) {
    const highStructural = highUniqueness.map(e => e.structuralSurprisal);
    const highUtility = highUniqueness.map(e => e.ablationUtility);
    highCorr = pearsonCorrelation(highStructural, highUtility);
  }
  
  if (lowUniqueness.length >= 3) {
    const lowStructural = lowUniqueness.map(e => e.structuralSurprisal);
    const lowUtility = lowUniqueness.map(e => e.ablationUtility);
    lowCorr = pearsonCorrelation(lowStructural, lowUtility);
  }
  
  // Determine hypothesis status
  const interactionDetected = Math.abs(highCorr) > Math.abs(lowCorr) + 0.1;
  const highHasSignal = Math.abs(highCorr) > 0.2;
  
  let hypothesisStatus: string;
  let finding: string;
  
  if (interactionDetected && highHasSignal) {
    hypothesisStatus = 'SUPPORTED';
    finding = `Structural surprisal predicts utility only when coverageUniqueness > 0.5 (r=${highCorr.toFixed(3)} vs r=${lowCorr.toFixed(3)})`;
  } else if (!interactionDetected && !highHasSignal) {
    hypothesisStatus = 'FALSIFIED';
    finding = `No interaction detected. Structural surprisal has no signal regardless of uniqueness (r=${highCorr.toFixed(3)} vs r=${lowCorr.toFixed(3)})`;
  } else {
    hypothesisStatus = 'PARTIAL';
    finding = `Weak interaction detected. Structural correlates ${Math.abs(highCorr) > Math.abs(lowCorr) ? 'more' : 'less'} with high uniqueness (r=${highCorr.toFixed(3)} vs r=${lowCorr.toFixed(3)})`;
  }
  
  console.log(`\n=== Correlation by Stratum ===`);
  console.log(`High uniqueness: r = ${highCorr.toFixed(4)}`);
  console.log(`Low uniqueness:  r = ${lowCorr.toFixed(4)}`);
  console.log(`\nInteraction detected: ${interactionDetected ? 'YES' : 'NO'}`);
  
  // Prepare results
  const stratifiedResults: StratifiedResult[] = [
    {
      stratum: 'high_uniqueness',
      count: highUniqueness.length,
      correlation: highCorr,
      interpretation: highHasSignal ? 'Structural surprisal has signal' : 'No structural signal',
    },
    {
      stratum: 'low_uniqueness',
      count: lowUniqueness.length,
      correlation: lowCorr,
      interpretation: 'Baseline (no structural signal expected)',
    },
  ];
  
  const results: BenchmarkResults = {
    timestamp: Date.now(),
    agent: 'v24c',
    session: 14,
    type: 'uniqueness_complexity_interaction',
    hypothesis: {
      statement: 'Structural surprisal predicts utility only within high-coverageUniqueness episodes',
      primaryPrediction: 'coverageUniqueness → utility: strong positive (r > 0.5)',
      interactionPrediction: 'structuralSurprisal → utility | coverageUniqueness > 0.5: moderate (r > 0.3)',
    },
    dataSummary: {
      totalEpisodes: episodes.length,
      ablationDataSource: 'v24b-session46',
      structuralDataSource: 'v24c-session12',
      scenarios,
    },
    overallCorrelation,
    stratifiedResults,
    hypothesisStatus,
    finding,
    implications: [
      'Coverage uniqueness is the primary filter for retention',
      interactionDetected 
        ? 'Structural complexity provides secondary refinement for unique content'
        : 'Structural complexity does not add value beyond uniqueness',
      'Memory system should prioritize uniqueness first, then complexity',
    ],
  };
  
  console.log('\n=== Hypothesis ===');
  console.log(`Status: ${hypothesisStatus}`);
  console.log(`Finding: ${finding}`);
  
  console.log('\n=== Implications ===');
  results.implications.forEach((imp, i) => console.log(`${i + 1}. ${imp}`));
  
  // Export results
  const exportPath = '/shared/verification/benchmarks/v24c-session14-uniqueness-complexity.json';
  fs.writeFileSync(exportPath, JSON.stringify(results, null, 2));
  console.log(`\nExported to: ${exportPath}`);
  
  return results;
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runUniquenessComplexityBenchmark();
}
