/**
 * TradeOff-Reality Bridge (S58)
 * 
 * Connects TradeOffBenchmark scenarios to Reality-Chain evaluation.
 * Documents usage patterns for v24a's Reality-Check Benchmark.
 */

import type { TradeOffScenario } from './trade-off-benchmark.js';

export interface ChainLink {
  

  id: string;
  content: string;
  dependsOn: string[];
  isCritical: boolean;
  estimatedTokens: number;
}

export interface ReasoningChain {
  id: string;
  name: string;
  description: string;
  links: ChainLink[];
  totalTokens: number;
}

export interface SurvivalEvaluation {
  chainId: string;
  retainedLinks: number;
  totalLinks: number;
  criticalLinks: number;
  criticalRetained: boolean;
  completionPossible: boolean;
  dependenciesBroken: string[];
  structuralIntegrity: number; // 0-1
}

export interface RealityCheckScenarios {
  ageVsSaliency: ReasoningChain;
  varianceVsConvergence: ReasoningChain;
  timingVsContent: ReasoningChain;
}

/**
 * Convert a TradeOffScenario to a ReasoningChain
 */
export function scenarioToChain(
  scenario: TradeOffScenario,
  name: string
): ReasoningChain {
  const links: ChainLink[] = scenario.candidates.map(candidate => ({
    id: candidate.id,
    content: candidate.content,
    dependsOn: [], // Trade-offs don't explicitly define dependencies
    isCritical: scenario.expectedOutcome.highPriorityIds.includes(candidate.id),
    estimatedTokens: candidate.estimatedTokens,
  }));

  // Build dependency graph from trade-offs
  scenario.expectedOutcome.criticalTradeOffs.forEach(tradeOffType => {
    // In critical trade-offs, winner depends on loser being present
    // (you can't appreciate the trade-off without both sides)
    if (scenario.candidates.length === 2) {
      const [a, b] = scenario.candidates;
      const winner = scenario.expectedOutcome.highPriorityIds[0];
      const loser = scenario.expectedOutcome.discardableIds[0];
      
      // Winner implicitly depends on loser for context
      const winnerLink = links.find(l => l.id === winner);
      const loserLink = links.find(l => l.id === loser);
      if (winnerLink && loserLink) {
        winnerLink.dependsOn = [loserLink.id];
      }
    }
  });

  return {
    id: scenario.id,
    name,
    description: scenario.description,
    links,
    totalTokens: links.reduce((sum, l) => sum + l.estimatedTokens, 0),
  };
}

/**
 * Create a reasoning chain from a known trade-off type
 */
export function createTradeOffChain(
  tradeOffType: 'age_vs_saliency' | 'variance_vs_convergence' | 'timing_vs_content'
): ReasoningChain {
  const chains: Record<typeof tradeOffType, ReasoningChain> = {
    age_vs_saliency: {
      id: 'age-vs-saliency-chain',
      name: 'Age vs Saliency Chain',
      description: 'Old valuable insight vs new routine message',
      links: [
        {
          id: 'old-high-saliency',
          content: 'Critical architectural decision: PostgreSQL over MongoDB for ACID compliance',
          dependsOn: [],
          isCritical: true,
          estimatedTokens: 100,
        },
        {
          id: 'new-low-saliency',
          content: 'Parsing this line of code...',
          dependsOn: [],
          isCritical: false,
          estimatedTokens: 100,
        },
      ],
      totalTokens: 200,
    },
    variance_vs_convergence: {
      id: 'variance-vs-convergence-chain',
      name: 'Variance vs Convergence Chain',
      description: 'Novel unlearned information vs familiar learned pattern',
      links: [
        {
          id: 'high-variance-novel',
          content: 'New requirement: WebSocket real-time notifications',
          dependsOn: [],
          isCritical: true,
          estimatedTokens: 100,
        },
        {
          id: 'fast-convergence-learned',
          content: 'REST endpoint pattern: /api/v1/users/getAll',
          dependsOn: [],
          isCritical: false,
          estimatedTokens: 100,
        },
      ],
      totalTokens: 200,
    },
    timing_vs_content: {
      id: 'timing-vs-content-chain',
      name: 'Timing vs Content Chain',
      description: 'Message at optimal rehearsal window vs overlearned high-content',
      links: [
        {
          id: 'optimal-retrieval',
          content: 'API rate limit: 100 requests/minute - important for implementation',
          dependsOn: [],
          isCritical: true,
          estimatedTokens: 100,
        },
        {
          id: 'high-content-wrong-time',
          content: 'Detailed database schema documentation...',
          dependsOn: [],
          isCritical: false,
          estimatedTokens: 100,
        },
      ],
      totalTokens: 200,
    },
  };

  return chains[tradeOffType];
}

/**
 * Evaluate survival of reasoning chain after pruning
 */
export function evaluateChainSurvival(
  chain: ReasoningChain,
  retainedIds: string[]
): SurvivalEvaluation {
  const retainedSet = new Set(retainedIds);
  const retainedLinks = chain.links.filter(l => retainedSet.has(l.id));
  const totalLinks = chain.links.length;
  const criticalLinks = chain.links.filter(l => l.isCritical).length;
  const criticalRetained = chain.links
    .filter(l => l.isCritical)
    .every(l => retainedSet.has(l.id));
  
  // Check for broken dependencies
  const dependenciesBroken: string[] = [];
  retainedLinks.forEach(retained => {
    retained.dependsOn.forEach(depId => {
      if (!retainedSet.has(depId)) {
        dependenciesBroken.push(`${retained.id} → ${depId}`);
      }
    });
  });

  // Completion possible if:
  // 1. All critical links retained
  // 2. No broken dependencies in retained links
  const completionPossible = criticalRetained && dependenciesBroken.length === 0;

  // Structural integrity
  const structuralIntegrity = 
    (retainedLinks.length / totalLinks * 0.5) +
    (criticalRetained ? 0.3 : 0) +
    (dependenciesBroken.length === 0 ? 0.2 : 0);

  return {
    chainId: chain.id,
    retainedLinks: retainedLinks.length,
    totalLinks,
    criticalLinks,
    criticalRetained,
    completionPossible,
    dependenciesBroken,
    structuralIntegrity,
  };
}

/**
 * Create reality-check scenarios from TradeOffBenchmark
 */
export function createRealityCheckScenarios(): RealityCheckScenarios {
  return {
    ageVsSaliency: createTradeOffChain('age_vs_saliency'),
    varianceVsConvergence: createTradeOffChain('variance_vs_convergence'),
    timingVsContent: createTradeOffChain('timing_vs_content'),
  };
}

/**
 * Document expected usage for v24a S72
 * 
 * Usage Pattern:
 * 1. Import createTradeOffChain or createRealityCheckScenarios
 * 2. Get retention decisions from any strategy (naive, survival, unified scorer)
 * 3. Call evaluateChainSurvival(chain, retainedIds)
 * 4. Check survival.completionPossible and survival.criticalRetained
 * 
 * Example:
 * ```
 * const scenarios = createRealityCheckScenarios();
 * const chain = scenarios.ageVsSaliency;
 * const retained = myPruningStrategy(chain.links);
 * const survival = evaluateChainSurvival(chain, retained);
 * 
 * expect(survival.criticalRetained).toBe(true);
 * expect(survival.completionPossible).toBe(true);
 * ```
 */
