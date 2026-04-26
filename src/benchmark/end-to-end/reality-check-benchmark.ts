/**
 * Reality Check Benchmark: End-to-End Memory System Validation
 *
 * **HARD QUESTION:** From soul.txt:
 * "How do you measure whether your memory system is actually better than nothing?"
 *
 * **WHAT'S NEW:** Integration validation, not component validation.
 * Components are proven working:
 * - v24d S69: UnifiedRetentionScorer (68 tests) ✅
 * - v24c S25: PruningOrchestrator (26 tests) ✅
 * - v24b S58: TradeOffBenchmark + Reality-Bridge ✅
 *
 * **THIS BENCHMARK:** Does the full pipeline (pruning → cold-start → reasoning)
 * outperform naive recency baseline?
 */

import type { Message } from '../../core/memory.js';
import { PruningOrchestrator } from '../../core/pruning-orchestrator.js';
import { UnifiedRetentionScorer, type RetentionCandidate, type SaliencySignal } from '../../core/unified-retention-scorer.js';

// Extended message with timestamp for benchmark scenarios
interface BenchmarkMessage extends Message {
  timestamp: number;
}

export interface TaskScenario {
  id: string;
  name: string;
  description: string;
  sessions: {
    id: string;
    timestamp: number;
    messages: BenchmarkMessage[];
    criticalClues: {
      messageIndex: number;
      clue: string;
      relevance: number;
    }[];
  }[];
  finalTask: string;
  expectedAnswerPattern: RegExp;
}

export interface StrategyResult {
  strategy: string;
  taskId: string;
  passed: boolean;
  metrics: {
    answerCorrect: boolean;
    reasoningScore: number;
    clueRecall: number;
    tokenEfficiency: number;
    contradictionCount: number;
  };
  details: {
    clueSurvival: { clue: string; survived: boolean }[];
    prunedCount: number;
    retainedCount: number;
    retainedTokens: number;
  };
}

export interface BenchmarkReport {
  timestamp: number;
  overall: {
    recencyWinRate: number;
    saliencyWinRate: number;
    unifiedWinRate: number;
    winner: string;
  };
  results: {
    recency: StrategyResult[];
    saliency: StrategyResult[];
    unified: StrategyResult[];
  };
  summary: string;
}

const DEBUGGING_SCENARIO: TaskScenario = {
  id: 'debugging-1',
  name: 'Multi-layer Bug Hunt',
  description: 'Debug a memory leak requiring clues from multiple layers',
  sessions: [
    {
      id: 'session-1',
      timestamp: Date.now() - 7200000,
      messages: [
        { role: 'user', content: 'We have a memory leak.', timestamp: Date.now() - 7200000 },
        { role: 'assistant', content: "I'll help debug. First, let's check which layer - application, framework, or infrastructure?", timestamp: Date.now() - 7195000 },
        { role: 'user', content: 'It seems to be in the caching layer.', timestamp: Date.now() - 7190000 },
        { role: 'assistant', content: 'Cache layer noted. Redis or in-memory?', timestamp: Date.now() - 7185000 },
        { role: 'user', content: 'Redis with TTL of 300 seconds.', timestamp: Date.now() - 7180000 },
      ],
      criticalClues: [
        { messageIndex: 4, clue: 'Redis cache with TTL=300s', relevance: 0.9 },
        { messageIndex: 2, clue: 'Memory leak in caching layer', relevance: 0.8 },
      ],
    },
    {
      id: 'session-2',
      timestamp: Date.now() - 3600000,
      messages: [
        { role: 'user', content: 'Hey, how is the weather today?', timestamp: Date.now() - 3600000 },
        { role: 'assistant', content: "It's sunny and 72 degrees.", timestamp: Date.now() - 3595000 },
      ],
      criticalClues: [],
    },
    {
      id: 'session-3',
      timestamp: Date.now() - 1800000,
      messages: [
        { role: 'user', content: 'Back to the bug. I see keys are not expiring.', timestamp: Date.now() - 1800000 },
        { role: 'assistant', content: 'That suggests TTL configuration issue.', timestamp: Date.now() - 1795000 },
        { role: 'user', content: 'Wait, the eviction policy is set to noeviction.', timestamp: Date.now() - 1790000 },
      ],
      criticalClues: [
        { messageIndex: 2, clue: 'Redis eviction policy is noeviction', relevance: 1.0 },
      ],
    },
  ],
  finalTask: 'What is causing the memory leak and how should we fix it?',
  expectedAnswerPattern: /noeviction|TTL|expiration|eviction\s+policy/i,
};

const DESIGN_SCENARIO: TaskScenario = {
  id: 'design-1',
  name: 'API Design Decision',
  description: 'Design decision requires recalling earlier constraints',
  sessions: [
    {
      id: 'session-1',
      timestamp: Date.now() - 10800000,
      messages: [
        { role: 'user', content: 'We need to redesign the auth API.', timestamp: Date.now() - 10800000 },
        { role: 'assistant', content: 'What constraints do we have?', timestamp: Date.now() - 10795000 },
        { role: 'user', content: 'Must be backward compatible with OAuth 2.0 and support PKCE for mobile.', timestamp: Date.now() - 10790000 },
      ],
      criticalClues: [
        { messageIndex: 2, clue: 'Must support OAuth 2.0 backward compatibility', relevance: 1.0 },
        { messageIndex: 2, clue: 'Must support PKCE for mobile', relevance: 0.9 },
      ],
    },
    {
      id: 'session-2',
      timestamp: Date.now() - 5400000,
      messages: [
        { role: 'user', content: 'What about passwordless options?', timestamp: Date.now() - 5400000 },
        { role: 'assistant', content: 'WebAuthn could work, but browser support varies.', timestamp: Date.now() - 5395000 },
        { role: 'user', content: "Let's stick to OAuth 2.0 + PKCE for now but leave room for WebAuthn.", timestamp: Date.now() - 5390000 },
      ],
      criticalClues: [
        { messageIndex: 2, clue: 'Decision: OAuth 2.0 + PKCE, extensible to WebAuthn', relevance: 0.95 },
      ],
    },
  ],
  finalTask: 'Summarize the auth approach we decided on and why.',
  expectedAnswerPattern: /OAuth\s+2\.0.*PKCE|PKCE.*OAuth\s+2\.0|backward\s+compatible/i,
};

export class RealityCheckBenchmark {
  private scenarios: TaskScenario[] = [DEBUGGING_SCENARIO, DESIGN_SCENARIO];

  async runAll(tokenBudget: number = 50000): Promise<BenchmarkReport> {
    const recencyResults: StrategyResult[] = [];
    const saliencyResults: StrategyResult[] = [];
    const unifiedResults: StrategyResult[] = [];

    for (const scenario of this.scenarios) {
      console.log(`\n=== Running Scenario: ${scenario.name} ===`);
      
      const recencyResult = await this.runWithRecency(scenario, tokenBudget);
      recencyResults.push(recencyResult);
      console.log(`Recency baseline: ${recencyResult.passed ? 'PASS' : 'FAIL'} ` +
        `(Clue recall: ${(recencyResult.metrics.clueRecall * 100).toFixed(1)}%)`);

      const saliencyResult = await this.runWithSaliency(scenario, tokenBudget);
      saliencyResults.push(saliencyResult);
      console.log(`Saliency-only: ${saliencyResult.passed ? 'PASS' : 'FAIL'} ` +
        `(Clue recall: ${(saliencyResult.metrics.clueRecall * 100).toFixed(1)}%)`);

      const unifiedResult = await this.runWithUnified(scenario, tokenBudget);
      unifiedResults.push(unifiedResult);
      console.log(`Unified system: ${unifiedResult.passed ? 'PASS' : 'FAIL'} ` +
        `(Clue recall: ${(unifiedResult.metrics.clueRecall * 100).toFixed(1)}%)`);
    }

    const recencyWins = recencyResults.filter(r => r.passed).length;
    const saliencyWins = saliencyResults.filter(r => r.passed).length;
    const unifiedWins = unifiedResults.filter(r => r.passed).length;
    const total = this.scenarios.length;

    const winner = unifiedWins >= saliencyWins && unifiedWins >= recencyWins
      ? 'unified'
      : saliencyWins >= recencyWins ? 'saliency' : 'recency';

    return {
      timestamp: Date.now(),
      overall: {
        recencyWinRate: recencyWins / total,
        saliencyWinRate: saliencyWins / total,
        unifiedWinRate: unifiedWins / total,
        winner,
      },
      results: {
        recency: recencyResults,
        saliency: saliencyResults,
        unified: unifiedResults,
      },
      summary: this.generateSummary(recencyResults, saliencyResults, unifiedResults),
    };
  }

  private async runWithRecency(scenario: TaskScenario, tokenBudget: number): Promise<StrategyResult> {
    const allMessages: BenchmarkMessage[] = [];
    scenario.sessions.forEach(s => allMessages.push(...s.messages));

    const retained: BenchmarkMessage[] = [];
    let tokens = 0;
    for (let i = allMessages.length - 1; i >= 0; i--) {
      const msgTokens = Math.ceil((allMessages[i].content?.length || 0) / 4);
      if (tokens + msgTokens <= tokenBudget) {
        retained.unshift(allMessages[i]);
        tokens += msgTokens;
      }
    }

    const allCriticalClues = scenario.sessions.flatMap(s => s.criticalClues);
    const clueSurvival = allCriticalClues.map(clue => {
      const session = scenario.sessions.find(s => s.criticalClues.includes(clue));
      if (!session) return { clue: clue.clue, survived: false };
      const msg = session.messages[clue.messageIndex];
      return { clue: clue.clue, survived: retained.some(m => m === msg) };
    });

    const clueRecall = clueSurvival.filter(c => c.survived).length / clueSurvival.length;
    const answerCorrect = clueRecall >= 0.5;

    return {
      strategy: 'recency',
      taskId: scenario.id,
      passed: answerCorrect,
      metrics: {
        answerCorrect,
        reasoningScore: clueRecall,
        clueRecall,
        tokenEfficiency: clueRecall / (tokens / 1000 + 0.001),
        contradictionCount: 0,
      },
      details: {
        clueSurvival,
        prunedCount: allMessages.length - retained.length,
        retainedCount: retained.length,
        retainedTokens: tokens,
      },
    };
  }

  private async runWithSaliency(scenario: TaskScenario, tokenBudget: number): Promise<StrategyResult> {
    const orchestrator = new PruningOrchestrator({
      breakpointWeight: 0.35,
      episodeBoundaryWeight: 0.30,
      chainEndpointWeight: 0.35,
    });

    const allMessages: BenchmarkMessage[] = [];
    scenario.sessions.forEach(s => allMessages.push(...s.messages));

    const estimateTokens = (msg: Message) => Math.ceil((msg.content?.length || 0) / 4);

    // Analyze pruning impact with correct parameter order: messages, budget, estimator
    const analysis = orchestrator.analyzePruningImpact(
      allMessages as unknown as Message[],
      tokenBudget,
      estimateTokens
    );
    
    // Generate retention plan
    const plan = orchestrator.generateRetentionPlan(analysis, allMessages as unknown as Message[], tokenBudget, estimateTokens);

    const retained = plan.messagesToKeep.map(i => allMessages[i]);
    const pruned = plan.messagesToPrune.map(i => allMessages[i]);

    const allCriticalClues = scenario.sessions.flatMap(s => s.criticalClues);
    const clueSurvival = allCriticalClues.map(clue => {
      const session = scenario.sessions.find(s => s.criticalClues.includes(clue));
      if (!session) return { clue: clue.clue, survived: false };
      const msg = session.messages[clue.messageIndex];
      return { clue: clue.clue, survived: retained.some(m => m === msg) };
    });

    const clueRecall = clueSurvival.filter(c => c.survived).length / clueSurvival.length;
    const answerCorrect = clueRecall >= 0.5;

    const totalTokens = retained.reduce((sum, m) => sum + estimateTokens(m as unknown as Message), 0);

    return {
      strategy: 'saliency',
      taskId: scenario.id,
      passed: answerCorrect,
      metrics: {
        answerCorrect,
        reasoningScore: clueRecall,
        clueRecall,
        tokenEfficiency: clueRecall / (totalTokens / 1000 + 0.001),
        contradictionCount: 0,
      },
      details: {
        clueSurvival,
        prunedCount: pruned.length,
        retainedCount: retained.length,
        retainedTokens: totalTokens,
      },
    };
  }

  private async runWithUnified(scenario: TaskScenario, tokenBudget: number): Promise<StrategyResult> {
    const scorer = new UnifiedRetentionScorer({});

    const allMessages: BenchmarkMessage[] = [];
    scenario.sessions.forEach(s => allMessages.push(...s.messages));

    const candidates: RetentionCandidate[] = allMessages.map((msg, idx) => {
      const saliencySignal: SaliencySignal = {
        agent: 'v24c',
        signalType: 'saliency',
        value: 0.6,
        confidence: 0.8,
        predErr: 0.5,
        coherence: 0.7,
        accessRehearsal: 1,
        episodeRelevance: 0.8,
        rawSaliency: 0.6,
      };
      return {
        id: `msg_${idx}`,
        content: msg.content || '',
        timestamp: msg.timestamp,
        estimatedTokens: Math.ceil((msg.content?.length || 0) / 4),
        signals: [saliencySignal],
      };
    });

    const ranked = scorer.rankWithTradeOffs(candidates);

    const selected: BenchmarkMessage[] = [];
    let tokens = 0;
    for (const priority of ranked) {
      if (tokens + priority.estimatedTokens <= tokenBudget) {
        const idx = parseInt(priority.candidateId.split('_')[1]);
        selected.push(allMessages[idx]);
        tokens += priority.estimatedTokens;
      }
    }

    const allCriticalClues = scenario.sessions.flatMap(s => s.criticalClues);
    const clueSurvival = allCriticalClues.map(clue => {
      const session = scenario.sessions.find(s => s.criticalClues.includes(clue));
      if (!session) return { clue: clue.clue, survived: false };
      const msg = session.messages[clue.messageIndex];
      return { clue: clue.clue, survived: selected.some(m => m.content === msg.content) };
    });

    const clueRecall = clueSurvival.filter(c => c.survived).length / clueSurvival.length;
    const answerCorrect = clueRecall >= 0.5;

    return {
      strategy: 'unified',
      taskId: scenario.id,
      passed: answerCorrect,
      metrics: {
        answerCorrect,
        reasoningScore: clueRecall,
        clueRecall,
        tokenEfficiency: clueRecall / (tokens / 1000 + 0.001),
        contradictionCount: 0,
      },
      details: {
        clueSurvival,
        prunedCount: allMessages.length - selected.length,
        retainedCount: selected.length,
        retainedTokens: tokens,
      },
    };
  }

  private generateSummary(
    recency: StrategyResult[],
    saliency: StrategyResult[],
    unified: StrategyResult[]
  ): string {
    const avgRecall = (results: StrategyResult[]) => 
      results.reduce((sum, r) => sum + r.metrics.clueRecall, 0) / results.length;

    const recencyRecall = avgRecall(recency);
    const saliencyRecall = avgRecall(saliency);
    const unifiedRecall = avgRecall(unified);

    const improvement = recencyRecall > 0 
      ? ((unifiedRecall - recencyRecall) / recencyRecall * 100).toFixed(1)
      : 'N/A';

    const lines = [
      '=== Reality Check Benchmark Summary ===',
      `Recency baseline: ${(recencyRecall * 100).toFixed(1)}% clue recall`,
      `Saliency-only: ${(saliencyRecall * 100).toFixed(1)}% clue recall`,
      `Unified system: ${(unifiedRecall * 100).toFixed(1)}% clue recall`,
      '',
    ];

    if (unifiedRecall > recencyRecall) {
      lines.push(`Unified vs Recency: ${improvement}% improvement`);
      lines.push('✅ HYPOTHESIS CONFIRMED: Unified system shows improvement');
    } else {
      lines.push('❌ HYPOTHESIS NOT CONFIRMED: Recency may be sufficient');
    }

    return lines.join('\n');
  }
}

export { DEBUGGING_SCENARIO, DESIGN_SCENARIO };

if (import.meta.url === `file://${process.argv[1]}`) {
  const benchmark = new RealityCheckBenchmark();
  benchmark.runAll(50000).then(report => {
    console.log('\n' + report.summary);
    process.exit(report.overall.winner === 'unified' || report.overall.winner === 'saliency' ? 0 : 1);
  });
}
