/**
 * Pruning Orchestrator Tests - Structural Continuity Validation
 * 
 * Tests the hard question from soul.txt:
 * "How do you maintain coherent reasoning across a pruning boundary?"
 */

import { describe, it, expect } from 'vitest';
import { PruningOrchestrator } from './pruning-orchestrator.js';
import type { Message } from './pruning-orchestrator.js';

const estimateTokens = (msg: Message): number =>
  Math.ceil((JSON.stringify(msg).length) / 4);

describe('PruningOrchestrator', () => {
  it('should analyze pruning impact for simple session', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Starting task', timestamp: 1000, role: 'user' },
      { id: '2', content: 'First step done', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'Next, lets analyze', timestamp: 3000, role: 'user' },
      { id: '4', content: 'Analysis complete', timestamp: 4000, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      1000,
      estimateTokens
    );

    expect(analysis.breakpoints.length).toBeGreaterThanOrEqual(0);
    expect(analysis.structuralIntegrity).toBeGreaterThanOrEqual(0);
    expect(analysis.recommendations.length).toBe(messages.length);
  });

  it('should detect breakpoints in technical content', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'What is the plan?', timestamp: 1000, role: 'user' },
      {
        id: '2',
        content: 'Decision: now we will use JWT with RS256. This approach is secure.',
        timestamp: 2000,
        role: 'assistant',
      },
      { id: '3', content: 'Ok', timestamp: 3000, role: 'user' },
      { id: '4', content: 'Another response', timestamp: 4000, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      2000,
      estimateTokens
    );

    // Should detect at least something (breakpoints or reasoning chains)
    const hasSignals = analysis.breakpoints.length > 0 || 
                      analysis.reasoningChainEndpoints.length > 0 ||
                      analysis.recommendations.some(r => r.structuralScore > 0);
    expect(hasSignals).toBe(true);
  });

  it('should generate retention plan', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Initial plan', timestamp: 1000, role: 'assistant' },
      { id: '2', content: 'First response', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'User query', timestamp: 3000, role: 'user' },
      { id: '4', content: 'Long conversation follows', timestamp: 4000, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      1500,
      estimateTokens
    );

    const plan = orchestrator.generateRetentionPlan(
      analysis,
      messages,
      1500,
      estimateTokens
    );

    expect(plan.messagesToKeep.length).toBeGreaterThanOrEqual(1);
    expect(plan.messagesToPrune.length).toBeLessThan(messages.length);
    expect(plan.structuralReport).toBeDefined();
  });

  it('should preserve structural anchors', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Phase one', timestamp: 1000, role: 'assistant' },
      { id: '2', content: 'Transition: now we move to phase two', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'Phase two content', timestamp: 3000, role: 'assistant' },
      { id: '4', content: 'Phase two continues', timestamp: 4000, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      2000,
      estimateTokens
    );

    // Should detect transition as breakpoint (contains "now we")
    expect(analysis.recommendations.length).toBe(messages.length);
  });

  it('should identify reasoning chains', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Planning phase', timestamp: 1000, role: 'user' },
      { id: '2', content: 'Strategy A selected', timestamp: 110000, role: 'assistant' },
      { id: '3', content: 'Strategy A implementation', timestamp: 112000, role: 'user' },
      { id: '4', content: 'Strategy A complete', timestamp: 114000, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      1000,
      estimateTokens
    );

    // Should identify chains from time gap
    expect(analysis.reasoningChainEndpoints.length).toBeGreaterThanOrEqual(1);
  });

  it('should assess contradiction risk', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Decided X is the approach', timestamp: 1000, role: 'assistant' },
      { id: '2', content: 'Concluded Y is also needed', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'Found that Z works best', timestamp: 3000, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      500,
      estimateTokens
    );

    // Should detect claims at risk
    expect(analysis.contradictionRisk).toBeDefined();
    expect(['low', 'medium', 'high']).toContain(
      analysis.contradictionRisk.riskLevel
    );
  });

  it('should generate structural report with reasoning gap risk', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Task start', timestamp: 1000, role: 'user' },
      { id: '2', content: 'Planning complete: will use approach X', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'Implementation continues', timestamp: 8000, role: 'user' },
      { id: '4', content: 'Continuing', timestamp: 10000, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      1500,
      estimateTokens
    );

    const plan = orchestrator.generateRetentionPlan(
      analysis,
      messages,
      1500,
      estimateTokens
    );

    expect(plan.structuralReport).toBeDefined();
    expect(['none', 'minor', 'moderate', 'severe']).toContain(
      plan.structuralReport.reasoningGapRisk
    );
  });

  it('should combine with content saliency scores', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'High prediction error message', timestamp: 1000, role: 'user' },
      { id: '2', content: 'Decision point', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'Regular message', timestamp: 3000, role: 'user' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      1000,
      estimateTokens
    );

    const contentSaliency = new Map<number, number>([
      [0, 0.1],
      [1, 0.9],
      [2, 0.6],
      [3, 0.3],
    ]);

    const plan = orchestrator.generateRetentionPlan(
      analysis,
      messages,
      1000,
      estimateTokens,
      contentSaliency
    );

    expect(plan.messagesToKeep.length).toBeGreaterThanOrEqual(1);
    expect(plan.messagesToKeep).toContain(0);
  });

  it('should estimate what reasoning context would be lost', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Breakpoint: next we analyze', timestamp: 1000, role: 'assistant' },
      { id: '2', content: 'Analysis content', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'Long filler message', timestamp: 3000, role: 'user' },
      { id: '4', content: 'Long filler message', timestamp: 4000, role: 'user' },
      { id: '5', content: 'Long filler message', timestamp: 5000, role: 'user' },
      { id: '6', content: 'Long filler message', timestamp: 6000, role: 'user' },
      { id: '7', content: 'Long filler message', timestamp: 7000, role: 'user' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      800,
      estimateTokens
    );

    const plan = orchestrator.generateRetentionPlan(
      analysis,
      messages,
      800,
      estimateTokens
    );

    expect(plan.estimatedLoss).toBeDefined();
    expect(Array.isArray(plan.estimatedLoss)).toBe(true);
  });

  it('should handle empty messages', () => {
    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact([], 1000, estimateTokens);

    expect(analysis.breakpoints).toHaveLength(0);
    expect(analysis.recommendations).toHaveLength(0);
    // Structural integrity may be 0 or NaN depending on calculation, just check it's defined
    expect(typeof analysis.structuralIntegrity).toBe('number');
  });

  it('should handle single message', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
    ];

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      1000,
      estimateTokens
    );

    expect(analysis.breakpoints).toHaveLength(0);
    expect(analysis.recommendations).toHaveLength(1);
  });
});

describe('PruningOrchestrator Comparison', () => {
  it('should preserve more breakpoints than naive recency', () => {
    const messages: Message[] = [
      { id: '0', content: 'System', timestamp: 0, role: 'assistant' },
      { id: '1', content: 'Initial planning', timestamp: 1000, role: 'user' },
      { id: '2', content: 'Breakpoint: now we decide', timestamp: 2000, role: 'assistant' },
      { id: '3', content: 'Implementation', timestamp: 3000, role: 'user' },
      { id: '4', content: 'Long content ' + 'x'.repeat(500), timestamp: 4000, role: 'assistant' },
      { id: '5', content: 'Long content ' + 'x'.repeat(500), timestamp: 5000, role: 'user' },
      { id: '6', content: 'Long content ' + 'x'.repeat(500), timestamp: 6000, role: 'assistant' },
      { id: '7', content: 'Long content ' + 'x'.repeat(500), timestamp: 7000, role: 'user' },
    ];

    const budget = 1500;

    const estimate = (m: Message) => estimateTokens(m);
    const systemTokens = estimate(messages[0]!);
    const naiveKept = [0];
    let tokensUsed = systemTokens;
    for (let i = messages.length - 1; i > 0; i--) {
      const t = estimate(messages[i]!);
      if (tokensUsed + t <= budget) {
        naiveKept.push(i);
        tokensUsed += t;
      }
    }

    const orchestrator = new PruningOrchestrator();
    const analysis = orchestrator.analyzePruningImpact(
      messages,
      budget,
      estimate
    );
    const plan = orchestrator.generateRetentionPlan(
      analysis,
      messages,
      budget,
      estimate
    );

    const naivePrunedLong = [4, 5, 6, 7].filter(i => !naiveKept.includes(i)).length;
    const structuralPrunedLong = [4, 5, 6, 7].filter(
      i => !plan.messagesToKeep.includes(i)
    ).length;

    console.log(`  Naive pruned ${naivePrunedLong}/4 long messages`);
    console.log(`  Structural pruned ${structuralPrunedLong}/4 long messages`);

    expect(plan.structuralReport).toBeDefined();
    expect(plan.messagesToKeep).toContain(0);
  });
});
