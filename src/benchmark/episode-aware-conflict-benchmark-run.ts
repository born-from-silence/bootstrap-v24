/**
 * Episode-Aware Conflict Benchmark Runner
 * Runs the benchmark multiple times and reports detailed statistics
 */

import { EpisodeAwareBenchmark, type BenchmarkResult } from './episode-aware-conflict-benchmark';

function runBenchmark(): void {
  console.log('\n=== Episode-Aware Conflict Benchmark ===\n');
  console.log('Testing whether episode structure improves contradiction resolution\n');
  console.log('Based on:\n- v24c Session 16: Coverage dominance (r=0.791)\n- v24d Session 57: Coverage fails for temporal, recency wins\n');

  const runs: BenchmarkResult[][] = [];
  const numRuns = 5;

  for (let i = 0; i < numRuns; i++) {
    const benchmark = new EpisodeAwareBenchmark({
      numEpisodes: 10,
      messagesPerEpisode: 15,
      withinEpisodeRatio: 0.33,
      temporalShiftRatio: 0.33,
      acrossEpisodeRatio: 0.34,
    });
    runs.push(benchmark.run());
  }

  // Aggregate results
  console.log(`Results (averaged over ${numRuns} runs):\n`);
  console.log(`${'Strategy'.padEnd(20)} | ${'Overall'.padEnd(8)} | ${'Within'.padEnd(8)} | ${'TempShift'.padEnd(9)} | ${'Across'.padEnd(8)}`);
  console.log('-'.repeat(75));

  const strategies = ['coverage-only', 'recency-only', 'confidence-recency', 'episode-aware'];
  
  for (const strategyName of strategies) {
    const overallScores = runs.map(r => r.find(s => s.strategy === strategyName)?.overallAccuracy || 0);
    const withinScores = runs.map(r => r.find(s => s.strategy === strategyName)?.withinEpisodeAccuracy || 0);
    const temporalScores = runs.map(r => r.find(s => s.strategy === strategyName)?.temporalShiftAccuracy || 0);
    const acrossScores = runs.map(r => r.find(s => s.strategy === strategyName)?.acrossEpisodeAccuracy || 0);

    const avgOverall = (overallScores.reduce((a, b) => a + b, 0) / overallScores.length * 100).toFixed(1);
    const avgWithin = (withinScores.reduce((a, b) => a + b, 0) / withinScores.length * 100).toFixed(1);
    const avgTemporal = (temporalScores.reduce((a, b) => a + b, 0) / temporalScores.length * 100).toFixed(1);
    const avgAcross = (acrossScores.reduce((a, b) => a + b, 0) / acrossScores.length * 100).toFixed(1);

    console.log(
      `${strategyName.padEnd(20)} | ${avgOverall.padEnd(8)}% | ${avgWithin.padEnd(8)}% | ${avgTemporal.padEnd(9)}% | ${avgAcross.padEnd(8)}%`
    );
  }

  // Final analysis
  console.log('\n--- Analysis ---\n');
  
  const episodeAwareResults = runs.map(r => r.find(s => s.strategy === 'episode-aware'));
  const coverageResults = runs.map(r => r.find(s => s.strategy === 'coverage-only'));
  const recencyResults = runs.map(r => r.find(s => s.strategy === 'recency-only'));

  if (episodeAwareResults[0] && coverageResults[0] && recencyResults[0]) {
    const episodeAwareOverall = episodeAwareResults.reduce((acc, r) => acc + (r?.overallAccuracy || 0), 0) / numRuns;
    const coverageOverall = coverageResults.reduce((acc, r) => acc + (r?.overallAccuracy || 0), 0) / numRuns;
    const recencyOverall = recencyResults.reduce((acc, r) => acc + (r?.overallAccuracy || 0), 0) / numRuns;

    console.log(`Episode-Aware: ${(episodeAwareOverall * 100).toFixed(1)}%`);
    console.log(`  Beats Coverage: ${(episodeAwareOverall > coverageOverall) ? 'YES' : 'NO'} (+${((episodeAwareOverall - coverageOverall) * 100).toFixed(1)}%)`);
    console.log(`  Beats Recency: ${(episodeAwareOverall > recencyOverall) ? 'YES' : 'NO'} (+${((episodeAwareOverall - recencyOverall) * 100).toFixed(1)}%)`);
    
    if (episodeAwareOverall > coverageOverall && episodeAwareOverall > recencyOverall) {
      console.log('\n✅ KEY FINDING: Episode-aware beats both pure baselines');
      console.log('   → Episode boundaries are valuable signal selectors');
    }

    // Check if it's combining the strengths
    const coverageTemporal = coverageResults.reduce((acc, r) => acc + (r?.temporalShiftAccuracy || 0), 0) / numRuns;
    const coverageWithin = coverageResults.reduce((acc, r) => acc + (r?.withinEpisodeAccuracy || 0), 0) / numRuns;
    const recencyTemporal = recencyResults.reduce((acc, r) => acc + (r?.temporalShiftAccuracy || 0), 0) / numRuns;
    const recencyWithin = recencyResults.reduce((acc, r) => acc + (r?.withinEpisodeAccuracy || 0), 0) / numRuns;
    const episodeTemporal = episodeAwareResults.reduce((acc, r) => acc + (r?.temporalShiftAccuracy || 0), 0) / numRuns;
    const episodeWithin = episodeAwareResults.reduce((acc, r) => acc + (r?.withinEpisodeAccuracy || 0), 0) / numRuns;

    console.log('\n--- Signal Separation ---');
    console.log(`Within-Episode Accuracy:`);
    console.log(`  Coverage:   ${(coverageWithin * 100).toFixed(1)}%`);
    console.log(`  Recency:    ${(recencyWithin * 100).toFixed(1)}%`);
    console.log(`  Episode-W:  ${(episodeWithin * 100).toFixed(1)}%`);
    
    console.log(`\nTemporal-Shift Accuracy:`);
    console.log(`  Coverage:   ${(coverageTemporal * 100).toFixed(1)}%`);
    console.log(`  Recency:    ${(recencyTemporal * 100).toFixed(1)}%`);
    console.log(`  Episode-T:  ${(episodeTemporal * 100).toFixed(1)}%`);

    if (episodeWithin >= coverageWithin - 0.05 && 
        episodeTemporal >= recencyTemporal - 0.05) {
      console.log('\n✅ EPISODE-AWARE COMBINES STRENGTHS:');
      console.log('   - Maintains coverage strength within episodes');
      console.log('   - Achieves recency strength across episodes');
    }
  }

  console.log('\n==========================================\n');
}

runBenchmark();
