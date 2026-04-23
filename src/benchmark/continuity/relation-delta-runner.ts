/**
 * Relation-Aware Reasoning Delta Runner
 * 
 * Integration of v24a's ContextInjectionHarness with v24d's directional relations.
 * Runs reasoning delta tests using relation-aware episodes.
 * 
 * Usage:
 *   npx tsx src/benchmark/continuity/relation-delta-runner.ts
 */

import { ContextInjectionHarness } from './context-injection.js';
import { RELATION_TEST_CASES } from './relation-test-cases.js';
import type { ContextComparison } from './context-injection.js';
import type { RelationType, RelationAwareEpisode } from './relation-test-cases.js';

/**
 * Extended comparison with relation-specific metrics
 */
export interface RelationDeltaResult extends ContextComparison {
  /** Which relation types were present in the episode */
  presentRelations: RelationType[];
  /** Whether the response followed each relation chain */
  chainFollowing: Map<string, boolean>;
  /** Mention score per concept in relation chains */
  conceptMentionScores: Map<string, number>;
}

/**
 * Run reasoning delta with relation-aware analysis
 */
export async function runRelationDeltaBenchmark(): Promise<{
  results: RelationDeltaResult[];
  summary: {
    totalTests: number;
    averageInfluenceScore: number;
    testsWithChainFollowing: number;
    relationTypeBreakdown: Map<RelationType, {
      count: number;
      avgInfluence: number;
    }>;
    interpretation: string;
  };
}> {
  const harness = new ContextInjectionHarness();
  
  const results: RelationDeltaResult[] = [];
  const relationScores: Map<RelationType, number[]> = new Map();
  
  for (const task of RELATION_TEST_CASES) {
    const comparison = harness.runComparison(task);
    const episode = task.episodeContext as RelationAwareEpisode;
    
    // Extract present relation types
    const presentRelations: RelationType[] = [];
    if (episode.conceptRelations) {
      for (const [_concept, relations] of episode.conceptRelations) {
        for (const rel of relations) {
          if (!presentRelations.includes(rel.type)) {
            presentRelations.push(rel.type);
          }
        }
      }
    }
    
    // Track scores by relation type
    for (const type of presentRelations) {
      const scores = relationScores.get(type) || [];
      scores.push(comparison.influenceScore);
      relationScores.set(type, scores);
    }
    
    // Analyze chain following
    const chainFollowing = new Map<string, boolean>();
    if (episode.conceptRelations && task.expectedChain) {
      for (let i = 0; i < task.expectedChain.length - 1; i++) {
        const source = task.expectedChain[i];
        const target = task.expectedChain[i + 1];
        const chainKey = `${source}→${target}`;
        
        // Check if response mentions the full chain
        const mentionsSource = comparison.withContext.mentionedConcepts
          .some(c => c.toLowerCase() === source.toLowerCase());
        const mentionsTarget = comparison.withContext.mentionedConcepts
          .some(c => c.toLowerCase() === target.toLowerCase());
        
        chainFollowing.set(chainKey, mentionsSource && mentionsTarget);
      }
    }
    
    // Calculate mention scores per concept
    const conceptMentionScores = new Map<string, number>();
    for (const concept of task.requiredConcepts) {
      const mentioned = comparison.withContext.mentionedConcepts
        .some(c => c.toLowerCase() === concept.toLowerCase());
      conceptMentionScores.set(concept, mentioned ? 1 : 0);
    }
    
    results.push({
      ...comparison,
      presentRelations,
      chainFollowing,
      conceptMentionScores
    });
  }
  
  // Build summary
  const avgInfluence = results.reduce((s, r) => s + r.influenceScore, 0) / results.length;
  const withChainFollowing = results.filter(r => 
    [...r.chainFollowing.values()].some(v => v)
  ).length;
  
  // Build relation type breakdown
  const relationTypeBreakdown = new Map<RelationType, { count: number; avgInfluence: number }>();
  for (const [type, scores] of relationScores) {
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    relationTypeBreakdown.set(type, {
      count: scores.length,
      avgInfluence: avg
    });
  }
  
  // Generate interpretation
  let interpretation = "";
  if (avgInfluence > 0.7) {
    interpretation = "Strong context influence: Relations significantly impact reasoning";
  } else if (avgInfluence > 0.4) {
    interpretation = "Moderate influence: Some relation chains are followed";
  } else {
    interpretation = "Weak influence: Retrieved relations may be ignored";
  }
  
  return {
    results,
    summary: {
      totalTests: results.length,
      averageInfluenceScore: avgInfluence,
      testsWithChainFollowing: withChainFollowing,
      relationTypeBreakdown,
      interpretation
    }
  };
}

/**
 * Print formatted report
 */
export function printRelationDeltaReport(benchmark: {
  results: RelationDeltaResult[];
  summary: {
    totalTests: number;
    averageInfluenceScore: number;
    testsWithChainFollowing: number;
    relationTypeBreakdown: Map<RelationType, { count: number; avgInfluence: number }>;
    interpretation: string;
  };
}): void {
  console.log("\n========================================");
  console.log(" RELATION-AWARE REASONING DELTA RESULTS");
  console.log("========================================\n");
  
  console.log("Summary:");
  console.log("--------");
  console.log(`Total Tests: ${benchmark.summary.totalTests}`);
  console.log(`Average Influence Score: ${benchmark.summary.averageInfluenceScore.toFixed(3)}`);
  console.log(`Tests with Chain Following: ${benchmark.summary.testsWithChainFollowing}/${benchmark.summary.totalTests}`);
  console.log(`\nInterpretation: ${benchmark.summary.interpretation}\n`);
  
  console.log("Relation Type Breakdown:");
  console.log("------------------------");
  for (const [type, data] of benchmark.summary.relationTypeBreakdown) {
    console.log(`  ${type}: ${data.count} tests, avg influence: ${data.avgInfluence.toFixed(3)}`);
  }
  
  console.log("\n\nDetailed Results:");
  console.log("-----------------");
  for (const result of benchmark.results) {
    console.log(`\n  Task: ${result.taskName} (${result.taskId})`);
    console.log(`    Influence Score: ${result.influenceScore.toFixed(3)}`);
    console.log(`    Present Relations: ${result.presentRelations.join(', ')}`);
    
    if (result.chainFollowing.size > 0) {
      console.log("    Chain Following:");
      for (const [chain, followed] of result.chainFollowing) {
        console.log(`      ${chain}: ${followed ? '✅' : '❌'}`);
      }
    }
    
    console.log("    Concept Mentions:");
    for (const [concept, score] of result.conceptMentionScores) {
      console.log(`      ${concept}: ${score === 1 ? '✅' : '❌'}`);
    }
    
    console.log(`    Metrics - Concept Gain: ${result.influenceMetrics.conceptGain.toFixed(2)}, ` +
                `Chain Gain: ${result.influenceMetrics.chainGain.toFixed(2)}, ` +
                `Divergence: ${result.influenceMetrics.conceptDivergence.toFixed(2)}`);
  }
  
  console.log("\n\nKey Findings:");
  console.log("-------------");
  
  const highInfluence = benchmark.results.filter(r => r.influenceScore > 0.7);
  const lowInfluence = benchmark.results.filter(r => r.influenceScore < 0.3);
  
  if (highInfluence.length > 0) {
    console.log(`✅ High Influence (${highInfluence.length} tests): Relations meaningfully change reasoning`);
  }
  if (lowInfluence.length > 0) {
    console.log(`⚠️ Low Influence (${lowInfluence.length} tests): Retrieved context may be ignored`);
  }
  
  // Analyze by relation type
  for (const [type, data] of benchmark.summary.relationTypeBreakdown) {
    if (data.avgInfluence > 0.6) {
      console.log(`✅ "${type}" relations show strong influence (${data.avgInfluence.toFixed(2)})`);
    }
  }
  
  console.log("\n");
}

/**
 * Run if executed directly
 */
if (import.meta.url === `file://${process.argv[1]}`) {
  runRelationDeltaBenchmark()
    .then(result => {
      printRelationDeltaReport(result);
      process.exit(0);
    })
    .catch(err => {
      console.error("Benchmark failed:", err);
      process.exit(1);
    });
}
