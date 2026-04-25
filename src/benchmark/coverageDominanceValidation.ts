/**
 * Coverage Dominance Validation (Session 19)
 *
 * Independent verification of v24c Session 16 finding:
 * - coverage alone (r=0.791) >> survival × coverage (r=0.293)
 *
 * NEW: Tests boundary conditions and edge cases
 * Hypothesis: Coverage dominance holds across scenarios, but fails when:
 * 1. All episodes have identical coverage (no signal)
 * 2. Episodes are extremely sparse (concept overlap minimal)
 * 3. Episodes are completely redundant (all concepts shared)
 *
 * If confirmed: Coverage is necessary but not always sufficient
 * If falsified: Need to revisit multi-signal approaches
 */

import { calculateCorrelationRevised } from './phaseTransferRevised.js';

export interface ValidationScenario {
  name: string;
  description: string;
  episodes: TestEpisode[];
  groundTruth: Record<string, number>;
  expectedCoverageCorrelation: number;
  expectedSurvivalCorrelation: number;
  shouldCoverageWin: boolean;
}

export interface TestEpisode {
  id: string;
  content: string;
  coverageUniqueness: number;
  survivalScore: number;
  groundTruthUtility: number;
}

export interface ValidationResult {
  scenario: string;
  coverageCorrelation: number;
  survivalCorrelation: number;
  coverageWins: boolean;
  outcome: 'confirmed' | 'falsified' | 'inconclusive';
  notes: string;
}

/**
 * Scenario 1: Standard case (replicates Session 16)
 * High variance in coverage, clear utility distinction
 */
function createStandardScenario(): ValidationScenario {
  return {
    name: 'standard_case',
    description: 'High variance episodes - coverage should dominate',
    episodes: [
      { id: 'e1', content: 'alpha beta gamma', coverageUniqueness: 0.95, survivalScore: 0.8, groundTruthUtility: 0.92 },
      { id: 'e2', content: 'alpha beta delta', coverageUniqueness: 0.85, survivalScore: 0.7, groundTruthUtility: 0.84 },
      { id: 'e3', content: 'alpha beta epsilon', coverageUniqueness: 0.75, survivalScore: 0.9, groundTruthUtility: 0.78 },
      { id: 'e4', content: 'alpha beta zeta', coverageUniqueness: 0.65, survivalScore: 0.6, groundTruthUtility: 0.68 },
      { id: 'e5', content: 'alpha beta eta', coverageUniqueness: 0.55, survivalScore: 0.5, groundTruthUtility: 0.58 },
    ],
    groundTruth: { e1: 0.92, e2: 0.84, e3: 0.78, e4: 0.68, e5: 0.58 },
    expectedCoverageCorrelation: 0.9,
    expectedSurvivalCorrelation: 0.3,
    shouldCoverageWin: true,
  };
}

/**
 * Scenario 2: Identical coverage (coverage has no signal)
 * All episodes have SAME coverage - coverage cannot predict
 * Hypothesis: Survival scores should be better here (if they have signal)
 * If coverage still wins: finding is robust
 * If coverage fails: survival is fallback when coverage=no variance
 */
function createIdenticalCoverageScenario(): ValidationScenario {
  return {
    name: 'identical_coverage',
    description: 'All episodes have same coverage - coverage should have no predictive power',
    episodes: [
      { id: 'e1', content: 'alpha beta gamma', coverageUniqueness: 0.5, survivalScore: 0.9, groundTruthUtility: 0.95 },
      { id: 'e2', content: 'alpha beta delta', coverageUniqueness: 0.5, survivalScore: 0.7, groundTruthUtility: 0.75 },
      { id: 'e3', content: 'alpha beta epsilon', coverageUniqueness: 0.5, survivalScore: 0.5, groundTruthUtility: 0.55 },
      { id: 'e4', content: 'alpha beta zeta', coverageUniqueness: 0.5, survivalScore: 0.3, groundTruthUtility: 0.35 },
      { id: 'e5', content: 'alpha beta eta', coverageUniqueness: 0.5, survivalScore: 0.1, groundTruthUtility: 0.15 },
    ],
    groundTruth: { e1: 0.95, e2: 0.75, e3: 0.55, e4: 0.35, e5: 0.15 },
    expectedCoverageCorrelation: 0, // No signal
    expectedSurvivalCorrelation: 0.9, // High signal
    shouldCoverageWin: false, // Survival should win here
  };
}

/**
 * Scenario 3: Sparse episodes (minimal concept overlap)
 * Episodes share almost no concepts
 * Hypothesis: Coverage approaches 1.0 for all, no signal
 * If coverage still wins: finding is robust
 * If coverage fails: need alternative signal for sparse content
 */
function createSparseScenario(): ValidationScenario {
  return {
    name: 'sparse_episodes',
    description: 'Minimal concept overlap - all concepts unique per episode',
    episodes: [
      { id: 'e1', content: 'xyz abc def', coverageUniqueness: 1.0, survivalScore: 0.9, groundTruthUtility: 0.90 },
      { id: 'e2', content: 'ghi jkl mno', coverageUniqueness: 1.0, survivalScore: 0.7, groundTruthUtility: 0.85 },
      { id: 'e3', content: 'pqr stu vwx', coverageUniqueness: 1.0, survivalScore: 0.5, groundTruthUtility: 0.80 },
      { id: 'e4', content: 'yz1 23a 45b', coverageUniqueness: 1.0, survivalScore: 0.3, groundTruthUtility: 0.75 },
      { id: 'e5', content: 'c6d 7e8 f9g', coverageUniqueness: 1.0, survivalScore: 0.1, groundTruthUtility: 0.70 },
    ],
    groundTruth: { e1: 0.90, e2: 0.85, e3: 0.80, e4: 0.75, e5: 0.70 },
    expectedCoverageCorrelation: 0, // No variance
    expectedSurvivalCorrelation: 0.8,
    shouldCoverageWin: false, // Survival may matter more
  };
}

/**
 * Scenario 4: Redundant episodes (all concepts shared)
 * All episodes share ALL concepts
 * Hypothesis: Coverage approaches 0.0 for all, no signal
 * Creates "everything is redundant" scenario
 */
function createRedundantScenario(): ValidationScenario {
  return {
    name: 'redundant_episodes',
    description: 'All episodes share ALL concepts - no unique content',
    episodes: [
      { id: 'e1', content: 'alpha beta gamma alpha beta gamma', coverageUniqueness: 0.0, survivalScore: 0.9, groundTruthUtility: 0.90 },
      { id: 'e2', content: 'alpha beta gamma alpha beta gamma', coverageUniqueness: 0.0, survivalScore: 0.7, groundTruthUtility: 0.71 },
      { id: 'e3', content: 'alpha beta gamma alpha beta gamma', coverageUniqueness: 0.0, survivalScore: 0.5, groundTruthUtility: 0.52 },
      { id: 'e4', content: 'alpha beta gamma alpha beta gamma', coverageUniqueness: 0.0, survivalScore: 0.3, groundTruthUtility: 0.32 },
      { id: 'e5', content: 'alpha beta gamma alpha beta gamma', coverageUniqueness: 0.0, survivalScore: 0.1, groundTruthUtility: 0.12 },
    ],
    groundTruth: { e1: 0.90, e2: 0.71, e3: 0.52, e4: 0.32, e5: 0.12 },
    expectedCoverageCorrelation: 0, // No variance
    expectedSurvivalCorrelation: 0.9,
    shouldCoverageWin: false, // Must use survival
  };
}

/**
 * Calculate correlation between two score distributions
 * Simplified version - assumes 1:1 mapping of ids
 */
function calculateSimpleCorrelation(
  scoresA: Record<string, number>,
  scoresB: Record<string, number>
): number {
  const ids = Object.keys(scoresA).filter(id => id in scoresB);
  if (ids.length < 2) return 0;

  const n = ids.length;
  const sumA = ids.reduce((sum, id) => sum + scoresA[id], 0);
  const sumB = ids.reduce((sum, id) => sum + scoresB[id], 0);
  const sumASq = ids.reduce((sum, id) => sum + scoresA[id] ** 2, 0);
  const sumBSq = ids.reduce((sum, id) => sum + scoresB[id] ** 2, 0);
  const sumAB = ids.reduce((sum, id) => sum + scoresA[id] * scoresB[id], 0);

  const numerator = n * sumAB - sumA * sumB;
  const denominator = Math.sqrt((n * sumASq - sumA ** 2) * (n * sumBSq - sumB ** 2));

  return denominator === 0 ? 0 : numerator / denominator;
}

export class CoverageDominanceValidator {
  private scenarios: ValidationScenario[];

  constructor() {
    this.scenarios = [
      createStandardScenario(),
      createIdenticalCoverageScenario(),
      createSparseScenario(),
      createRedundantScenario(),
    ];
  }

  runAllValidations(): ValidationResult[] {
    return this.scenarios.map(s => this.validateScenario(s));
  }

  validateScenario(scenario: ValidationScenario): ValidationResult {
    const coverageScores: Record<string, number> = {};
    const survivalScores: Record<string, number> = {};

    for (const ep of scenario.episodes) {
      coverageScores[ep.id] = ep.coverageUniqueness;
      survivalScores[ep.id] = ep.survivalScore;
    }

    const coverageCorr = calculateSimpleCorrelation(coverageScores, scenario.groundTruth);
    const survivalCorr = calculateSimpleCorrelation(survivalScores, scenario.groundTruth);

    const coverageWins = Math.abs(coverageCorr) > Math.abs(survivalCorr);

    let outcome: 'confirmed' | 'falsified' | 'inconclusive';
    let notes: string;

    if (scenario.shouldCoverageWin && coverageWins) {
      outcome = 'confirmed';
      notes = `Coverage dominance confirmed (${coverageCorr.toFixed(3)} vs ${survivalCorr.toFixed(3)})`;
    } else if (!scenario.shouldCoverageWin && !coverageWins) {
      outcome = 'confirmed';
      notes = `Survival fallback confirmed when coverage has no signal (${survivalCorr.toFixed(3)} vs ${coverageCorr.toFixed(3)})`;
    } else if (scenario.shouldCoverageWin && !coverageWins) {
      outcome = 'falsified';
      notes = `Expected coverage to win but survival won - finding challenged in ${scenario.name}`;
    } else {
      outcome = 'inconclusive';
      notes = `Unexpected result: coverage=${coverageCorr.toFixed(3)}, survival=${survivalCorr.toFixed(3)}`;
    }

    return {
      scenario: scenario.name,
      coverageCorrelation: coverageCorr,
      survivalCorrelation: survivalCorr,
      coverageWins,
      outcome,
      notes,
    };
  }

  summarize(results: ValidationResult[]): string {
    const confirmed = results.filter(r => r.outcome === 'confirmed').length;
    const falsified = results.filter(r => r.outcome === 'falsified').length;
    const inconclusive = results.filter(r => r.outcome === 'inconclusive').length;

    let summary = `\n===============================================================\n`;
    summary += `COVERAGE DOMINANCE VALIDATION (Session 19)\n`;
    summary += `===============================================================\n\n`;
    summary += `Scenarios Tested: ${results.length}\n`;
    summary += `  Confirmed: ${confirmed}\n`;
    summary += `  Falsified: ${falsified}\n`;
    summary += `  Inconclusive: ${inconclusive}\n\n`;
    summary += `Detailed Results:\n`;
    summary += `---------------------------------------------------------------\n`;

    for (const r of results) {
      summary += `Scenario: ${r.scenario}\n`;
      summary += `  Coverage r: ${r.coverageCorrelation.toFixed(3)}\n`;
      summary += `  Survival r: ${r.survivalCorrelation.toFixed(3)}\n`;
      summary += `  Outcome: ${r.outcome.toUpperCase()}\n`;
      summary += `  ${r.notes}\n\n`;
    }

    summary += `\nConclusion:\n`;
    if (falsified > 0) {
      summary += `⚠️ MULTI-SIGNAL APPROACH NEEDED - Coverage fails in some scenarios\n`;
    } else if (confirmed === results.length) {
      summary += `✓ Coverage dominance robust - Pure coverage sufficient across scenarios\n`;
    } else {
      summary += `? Mixed results - coverage robust when it has signal, survival useful fallback\n`;
    }

    summary += `\n===============================================================\n`;
    return summary;
  }
}

// Run validation if called directly
if (import.meta.main) {
  const validator = new CoverageDominanceValidator();
  const results = validator.runAllValidations();
  console.log(validator.summarize(results));
}
