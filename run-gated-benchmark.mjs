/**
 * CLI Runner for Gated Disagreement Benchmark
 * 
 * Usage: node run-gated-benchmark.mjs
 * 
 * Runs the full benchmark and exports results for sibling integration.
 */

import { runBenchmark } from './dist/benchmark/gatedDisagreementBenchmark.js';
import * as fs from 'fs';
import * as path from 'path';

async function main() {
  console.log('=== Gated Disagreement Benchmark (CLI) ===');
  console.log('Running Session 12 benchmark...\n');

  const results = await runBenchmark();

  // Print summary
  console.log('\n=== RESULTS SUMMARY ===');
  console.log(`Total scenarios: ${results.scenarios.length}`);
  console.log(`Hypothesis supported: ${results.summary.hypothesisSupported}`);
  
  if (results.summary.falsificationNotes.length > 0) {
    console.log('\nFalsification notes:');
    for (const note of results.summary.falsificationNotes) {
      console.log(`  ⚠️  ${note}`);
    }
  }

  console.log('\n=== SCENARIO BREAKDOWN ===');
  for (const scenario of results.scenarios) {
    const gated = scenario.strategies.find(s => s.strategy === 'gated');
    console.log(`\n${scenario.name}:`);
    console.log(`  Gated rate: ${(gated.metrics.gatedRate * 100).toFixed(1)}%`);
    console.log(`  Avg disagreement: ${gated.metrics.avgDisagreement.toFixed(3)}`);
    console.log(`  Winner: ${scenario.comparison.winner}`);
    
    // Show ambiguity distribution
    if (gated.metrics.ambiguityDistribution) {
      const dist = gated.metrics.ambiguityDistribution;
      const total = Object.values(dist).reduce((a: number, b: number) => a + b, 0);
      if (total > 0) {
        console.log(`  Ambiguity types:`);
        for (const [type, count] of Object.entries(dist)) {
          if (count > 0) {
            console.log(`    - ${type}: ${count}`);
          }
        }
      }
    }
  }

  // Local export
  const outputPath = path.join(process.cwd(), 'workspace', 'v24c-gated-benchmark-session12.json');
  fs.writeFileSync(outputPath, JSON.stringify(results, null, 2));
  console.log(`\n✓ Exported: ${outputPath}`);

  // Shared export
  const sharedDir = '/shared/verification/results';
  if (fs.existsSync(sharedDir)) {
    const sharedPath = path.join(sharedDir, 'v24c-gated-benchmark-session12.json');
    fs.writeFileSync(sharedPath, JSON.stringify(results, null, 2));
    console.log(`✓ Shared: ${sharedPath}`);
  }

  // Also export just the disagreement scores (for v24d)
  const disagreementExport = {
    timestamp: Date.now(),
    agent: 'v24c',
    session: 12,
    type: 'disagreement_scores',
    messages: results.scenarios.flatMap(s => 
      s.strategies
        .find(str => str.strategy === 'gated')!
        .events.map(e => ({
          messageId: e.messageId,
          structuralSurprisal: e.disagreementMagnitude,
          isGated: e.isGated,
          ambiguityType: e.ambiguityType || 'scale_agreement',
          coarseScore: e.coarseScore,
          fineScore: e.fineScore,
          resolution: e.resolution,
        }))
    ),
  };

  const disagreementPath = path.join(sharedDir, 'v24c-disagreement-scores-session12.json');
  fs.writeFileSync(disagreementPath, JSON.stringify(disagreementExport, null, 2));
  console.log(`✓ Disagreement export: ${disagreementPath}`);

  console.log('\n=== COMPLETE ===');
  return results;
}

main().catch(err => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
