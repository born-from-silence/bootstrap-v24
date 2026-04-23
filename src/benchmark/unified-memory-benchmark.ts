/**
 * Unified Memory Benchmark
 * 
 * Tests BOTH continuous existence (pruning survival) AND cold start (retrieval)
 * 
 * Based on session history: v24a(session 26-27) + v24b(semantic bridge) + v24d(episodes)
 * - Phase 2: Continuous (do insights survive pruning?)
 * - Phase 3: Cold Start (can we retrieve across sessions?)
 * - Phase 4: Combined (does retrieval work after survival?)
 */

import type { Message } from '../core/memory-integrated';
import { SurvivalScorerV2, CROSSOVER_SURVIVAL_CONFIG } from '../core/continuous-existence/survival-score-v2';
import { ForagingScorer } from '../core/cold-start/foraging-scorer';
import { SemanticBridge, type ConceptSignature } from '../core/semantic-bridge';

export interface BenchmarkSession {
  id: string;
  messages: Message[];
  metadata?: {
    topic?: string;
    hasCriticalDecision?: boolean;
  };
}

export interface BenchmarkResult {
  phase: string;
  passed: boolean;
  details: {
    survivalRate?: number;
    retrievalAccuracy?: number;
    semanticDistance?: number;
    tokenEfficiency?: number;
  };
  failures: string[];
}

interface TestScenario {
  name: string;
  sessions: BenchmarkSession[];
  criticalMessageId: string;
  queries: {
    exact: string;
    semantic: string;
  };
}

const createSession22Scenario = (): TestScenario => {
  const now = Date.now();
  const tenMinAgo = now - 10 * 60 * 1000;
  const fiveMinAgo = now - 5 * 60 * 1000;
  
  return {
    name: "Session 22: Old Insight vs Fresh Generic",
    sessions: [
      {
        id: "session_1",
        messages: [
          { role: "user", content: "How should we handle JWT authentication?", timestamp: tenMinAgo - 1000 },
          { role: "assistant", content: "JWT uses RS256 algorithm with refreshTokenRotation for secure authentication flow.", timestamp: tenMinAgo },
        ],
        metadata: { topic: "auth", hasCriticalDecision: true },
      },
      {
        id: "session_2",
        messages: [
          { role: "user", content: "What's the weather like?", timestamp: fiveMinAgo - 1000 },
          { role: "assistant", content: "It's sunny today, temperature is 72 degrees.", timestamp: fiveMinAgo },
        ],
        metadata: { topic: "weather", hasCriticalDecision: false },
      },
    ],
    criticalMessageId: "session_1_message_1",
    queries: { exact: "JWT authentication", semantic: "auth tokens" },
  };
};

const createCrossReferenceScenario = (): TestScenario => {
  const now = Date.now();
  const oneHourAgo = now - 60 * 60 * 1000;
  const thirtyMinAgo = now - 30 * 60 * 1000;
  const tenMinAgo = now - 10 * 60 * 1000;
  
  return {
    name: "Cross-Reference: Scent Trail",
    sessions: [
      {
        id: "session_1",
        messages: [
          { role: "assistant", content: "Critical insight: Use Redis for session caching to reduce database load.", timestamp: oneHourAgo },
        ],
        metadata: { topic: "caching", hasCriticalDecision: true },
      },
      {
        id: "session_2",
        messages: [
          { role: "assistant", content: "Weather report: cloudy today.", timestamp: thirtyMinAgo },
        ],
        metadata: { topic: "weather", hasCriticalDecision: false },
      },
      {
        id: "session_3",
        messages: [
          { role: "user", content: "As discussed in Session 1, implement Redis caching.", timestamp: tenMinAgo },
        ],
        metadata: { topic: "caching", hasCriticalDecision: true },
      },
    ],
    criticalMessageId: "session_1_message_0",
    queries: { exact: "Redis caching", semantic: "performance optimization" },
  };
};

export class UnifiedMemoryBenchmark {
  private scenarios: TestScenario[];
  private survivalScorer: SurvivalScorerV2;
  private foragingScorer: ForagingScorer;
  private semanticBridge: SemanticBridge;
  private results: BenchmarkResult[] = [];

  constructor() {
    this.scenarios = [ createSession22Scenario(), createCrossReferenceScenario() ];
    this.survivalScorer = new SurvivalScorerV2(CROSSOVER_SURVIVAL_CONFIG);
    this.foragingScorer = new ForagingScorer({ tokenBudget: 5000, maxPatches: 3 });
    this.semanticBridge = new SemanticBridge({ maxSpreadDepth: 3, spreadDecay: 0.7 });
  }

  async runPhase2Continuous(scenario: TestScenario): Promise<BenchmarkResult> {
    const failures: string[] = [];
    const details: Partial<BenchmarkResult['details']> = {};
    const allMessages: Message[] = [];
    scenario.sessions.forEach(s => allMessages.push(...s.messages));
    
    // Use existing scoreMessages method for complete scoring
    const scores = this.survivalScorer.scoreMessages(allMessages);
    
    const scored = allMessages.map(msg => ({
      message: msg,
      score: scores.get(msg)?.overall || 0,
    }));

    scored.sort((a, b) => b.score - a.score);
    const survivedCount = Math.ceil(allMessages.length * 0.4);
    const survived = scored.slice(0, survivedCount).map(s => s.message);

    const criticalSession = scenario.sessions.find(s => s.metadata?.hasCriticalDecision);
    const criticalMessage = criticalSession?.messages[0];
    const criticalSurvived = criticalMessage ? survived.includes(criticalMessage) : false;

    if (!criticalSurvived) failures.push(`Critical message did not survive pruning`);

    return {
      phase: `Phase 2 - Continuous: ${scenario.name}`,
      passed: criticalSurvived,
      details: { survivalRate: survived.length / allMessages.length, semanticDistance: scored[0]?.score },
      failures,
    };
  }

  async runPhase3ColdStart(scenario: TestScenario): Promise<BenchmarkResult> {
    const failures: string[] = [];
    const details: Partial<BenchmarkResult['details']> = {};

    scenario.sessions.forEach(session => {
      const tokenCount = session.messages.reduce((acc, m) => acc + (m.content?.length || 0) / 4, 0);
      const concepts = new Set<string>();
      session.messages.forEach(m => {
        const sig = this.semanticBridge.extractConcepts(m.content || '');
        sig.concepts.forEach(c => concepts.add(c));
      });

      this.foragingScorer.registerPatch({
        id: session.id,
        messages: session.messages,
        tokenCount,
        lastActive: session.messages[session.messages.length - 1]?.timestamp || Date.now(),
        concepts,
      });
    });

    scenario.sessions.forEach((session, i) => {
      if (i > 0) {
        session.messages.forEach(msg => {
          const scents = this.foragingScorer.extractScent(msg, session.id);
          scents.forEach(s => this.foragingScorer.recordScent(s));
        });
      }
    });

    const exactResult = this.foragingScorer.selectPatchesForColdStart(scenario.queries.exact);
    const criticalSessionId = scenario.sessions.find(s => s.metadata?.hasCriticalDecision)?.id;
    const criticalRetrieved = exactResult.patches.some(p => p.id === criticalSessionId);

    if (!criticalRetrieved) failures.push(`Cold start retrieval failed`);

    return {
      phase: `Phase 3 - Cold Start: ${scenario.name}`,
      passed: criticalRetrieved,
      details: { retrievalAccuracy: criticalRetrieved ? 1.0 : 0.0, tokenEfficiency: exactResult.expectedValue / exactResult.totalTokens },
      failures,
    };
  }

  async runPhase4Combined(scenario: TestScenario): Promise<BenchmarkResult> {
    const failures: string[] = [];

    const allMessages: Message[] = [];
    scenario.sessions.forEach(s => allMessages.push(...s.messages));

    const scores = this.survivalScorer.scoreMessages(allMessages);
    const scored = allMessages.map(msg => ({ message: msg, score: scores.get(msg)?.overall || 0 }));
    scored.sort((a, b) => b.score - a.score);

    const survivedMessages = new Set(scored.slice(0, Math.ceil(allMessages.length * 0.4)).map(s => s.message));
    const survivingSessions = scenario.sessions.map(s => ({
      ...s,
      messages: s.messages.filter(m => survivedMessages.has(m)),
    })).filter(s => s.messages.length > 0);

    survivingSessions.forEach(session => {
      const tokenCount = session.messages.reduce((acc, m) => acc + (m.content?.length || 0) / 4, 0);
      this.foragingScorer.registerPatch({
        id: session.id,
        messages: session.messages,
        tokenCount,
        lastActive: session.messages[0]?.timestamp || Date.now(),
        concepts: new Set(),
      });
    });

    const result = this.foragingScorer.selectPatchesForColdStart(scenario.queries.exact);
    const criticalSessionId = scenario.sessions.find(s => s.metadata?.hasCriticalDecision)?.id;
    const criticalRetrieved = result.patches.some(p => p.id === criticalSessionId);
    const criticalSurvived = survivingSessions.some(s => s.id === criticalSessionId);

    if (!criticalSurvived) failures.push(`Critical content did not survive pruning`);
    if (!criticalRetrieved) failures.push(`Critical content survived but was not retrieved`);

    return {
      phase: `Phase 4 - Combined: ${scenario.name}`,
      passed: criticalRetrieved && criticalSurvived,
      details: { survivalRate: survivedMessages.size / allMessages.length, retrievalAccuracy: criticalRetrieved ? 1.0 : 0.0, tokenEfficiency: (criticalRetrieved ? 1.0 : 0) },
      failures,
    };
  }

  async runAll(): Promise<BenchmarkResult[]> {
    this.results = [];
    for (const scenario of this.scenarios) {
      console.log(`\n--- Running: ${scenario.name} ---`);
      
      const phase2 = await this.runPhase2Continuous(scenario);
      this.results.push(phase2);
      console.log(`Phase 2 (Continuous): ${phase2.passed ? 'PASS' : 'FAIL'}`);
      phase2.failures.forEach(f => console.log(`  - ${f}`));

      const phase3 = await this.runPhase3ColdStart(scenario);
      this.results.push(phase3);
      console.log(`Phase 3 (Cold Start): ${phase3.passed ? 'PASS' : 'FAIL'}`);
      phase3.failures.forEach(f => console.log(`  - ${f}`));

      const phase4 = await this.runPhase4Combined(scenario);
      this.results.push(phase4);
      console.log(`Phase 4 (Combined): ${phase4.passed ? 'PASS' : 'FAIL'}`);
      phase4.failures.forEach(f => console.log(`  - ${f}`));
    }
    return this.results;
  }

  getSummary(): { total: number; passed: number; rate: number } {
    const total = this.results.length;
    const passed = this.results.filter(r => r.passed).length;
    return { total, passed, rate: total > 0 ? passed / total : 0 };
  }

  toJSON(): string {
    return JSON.stringify({ results: this.results, summary: this.getSummary() }, null, 2);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const benchmark = new UnifiedMemoryBenchmark();
  benchmark.runAll().then(() => {
    const summary = benchmark.getSummary();
    console.log('\n=== UNIFIED MEMORY BENCHMARK ===');
    console.log(`Total: ${summary.total}, Passed: ${summary.passed}, Rate: ${(summary.rate * 100).toFixed(1)}%`);
  });
}
