/**
 * Bio-Forgetting Capacity Benchmark (v24d S79)
 * 
 * End-to-end integration test measuring actual capacity gain from
 * token-weighting based on forgetting strength.
 */

import { describe, test, expect } from "vitest";
import { BioForgettingIntegration } from "../core/bio-forgetting-integration";
import type { RetentionCandidate } from "../core/unified-retention-scorer";

// Simple mock strength simulator for benchmark
class MockStrengthScorer {
  private messages: Map<string, {
    strength: number;
    lastAccessed: number;
    accessCount: number;
  }> = new Map();

  private config: {
    decayRate: number;
    minimumStrength: number;
    sleepScalingFactor: number;
    strengthenOnAccess: number;
  };

  constructor(config: Partial<typeof this.config> = {}) {
    this.config = {
      decayRate: 0.05,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.9,
      strengthenOnAccess: 0.1,
      ...config,
    };
  }

  initializeMessage(id: string, initialStrength = 1.0): void {
    this.messages.set(id, {
      strength: initialStrength,
      lastAccessed: Date.now(),
      accessCount: 0,
    });
  }

  accessMessage(id: string): void {
    const msg = this.messages.get(id);
    if (msg) {
      msg.strength = Math.min(1.0, msg.strength + this.config.strengthenOnAccess);
      msg.lastAccessed = Date.now();
      msg.accessCount++;
    }
  }

  runSleepCycle(): void {
    for (const [, msg] of this.messages) {
      const timeSinceAccess = Date.now() - msg.lastAccessed;
      const decayAmount = this.config.decayRate * (1 + timeSinceAccess / 100000);
      msg.strength = Math.max(
        this.config.minimumStrength,
        msg.strength * this.config.sleepScalingFactor - decayAmount
      );
    }
  }

  getStrength(id: string): number | undefined {
    return this.messages.get(id)?.strength;
  }
}

// Access pattern configurations
interface AccessPattern {
  frequency: number;
  recencyBias: number;
}

const ACCESS_PATTERNS: Record<string, AccessPattern> = {
  hot: { frequency: 0.8, recencyBias: 0.9 },
  warm: { frequency: 0.4, recencyBias: 0.6 },
  cold: { frequency: 0.1, recencyBias: 0.3 },
  unused: { frequency: 0, recencyBias: 0 },
};

describe("Bio-Forgetting Capacity Benchmark (v24d S79)", () => {
  test("HYPOTHESIS: Realistic workload achieves capacity gain", () => {
    const scorer = new MockStrengthScorer({
      decayRate: 0.02,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.95,
      strengthenOnAccess: 0.15,
    });

    const integration = new BioForgettingIntegration({
      enabled: true,
      minStrength: 0.1,
      tokenMapping: 'linear',
    });

    // Create message corpus with realistic distribution
    const messages: { id: string; baseTokens: number; pattern: keyof typeof ACCESS_PATTERNS }[] = [
      ...Array.from({ length: 8 }, (_, i) => ({ 
        id: `hot-${i}`, baseTokens: 120, pattern: 'hot' as const })),
      ...Array.from({ length: 22 }, (_, i) => ({ 
        id: `warm-${i}`, baseTokens: 100, pattern: 'warm' as const })),
      ...Array.from({ length: 12 }, (_, i) => ({ 
        id: `cold-${i}`, baseTokens: 80, pattern: 'cold' as const })),
      ...Array.from({ length: 8 }, (_, i) => ({ 
        id: `unused-${i}`, baseTokens: 60, pattern: 'unused' as const })),
    ];

    const SLEEP_CYCLES = 30;
    messages.forEach(m => scorer.initializeMessage(m.id));

    // Simulate access pattern
    for (let cycle = 0; cycle < SLEEP_CYCLES; cycle++) {
      messages.forEach(m => {
        const pattern = ACCESS_PATTERNS[m.pattern];
        const recencyBoost = (cycle / SLEEP_CYCLES) * pattern.recencyBias;
        const accessProb = pattern.frequency * (0.5 + 0.5 * recencyBoost);
        
        if (Math.random() < accessProb) {
          scorer.accessMessage(m.id);
        }
      });
      scorer.runSleepCycle();
    }

    // Create candidates
    const candidates: RetentionCandidate[] = messages.map(m => ({
      id: m.id,
      content: `Message ${m.id}`,
      timestamp: Date.now(),
      signals: [],
      estimatedTokens: m.baseTokens,
    }));

    const strengthProvider = (id: string): number | undefined => scorer.getStrength(id);
    const weighted = integration.applyTokenWeighting(candidates, strengthProvider);

    // Calculate metrics - NOTE: bio-forgetting returns effectiveTokens in the effectiveTokens field
    const baseTotal = messages.reduce((sum, m) => sum + m.baseTokens, 0);
    const effectiveTotal = weighted.reduce((sum, w) => sum + (w as any).effectiveTokens, 0);
    const gainPercent = ((baseTotal - effectiveTotal) / effectiveTotal) * 100;

    const strengths = messages.map(m => scorer.getStrength(m.id) ?? 1.0);
    const avgStrength = strengths.reduce((a, b) => a + b, 0) / strengths.length;
    const minStrength = Math.min(...strengths);
    const maxStrength = Math.max(...strengths);

    console.log("\n=== S79: Bio-Forgetting Capacity Test ===");
    console.log(`Messages: ${messages.length} | Sleep cycles: ${SLEEP_CYCLES}`);
    console.log(`\nStrength distribution:`);
    console.log(`  Average: ${avgStrength.toFixed(3)} (Range: ${minStrength.toFixed(3)} - ${maxStrength.toFixed(3)})`);
    console.log(`\nToken impact:`);
    console.log(`  Base tokens:      ${baseTotal}`);
    console.log(`  Effective tokens: ${effectiveTotal}`);
    console.log(`  Tokens "saved":   ${baseTotal - effectiveTotal}`);
    console.log(`  Capacity gain:    ${gainPercent.toFixed(2)}%`);
    
    // Check by pattern
    console.log("\nBy access pattern:");
    const byPattern: Record<string, { count: number; avgStrength: number; baseTokens: number; effectiveTokens: number }> = {};
    messages.forEach(m => {
      const w = weighted.find(w => w.id === m.id)!;
      if (!byPattern[m.pattern]) {
        byPattern[m.pattern] = { count: 0, avgStrength: 0, baseTokens: 0, effectiveTokens: 0 };
      }
      byPattern[m.pattern].count++;
      byPattern[m.pattern].avgStrength += scorer.getStrength(m.id) ?? 1.0;
      byPattern[m.pattern].baseTokens += m.baseTokens;
      byPattern[m.pattern].effectiveTokens += (w as any).effectiveTokens;
    });
    
    Object.entries(byPattern).forEach(([pattern, stats]) => {
      const avgStr = stats.avgStrength / stats.count;
      const saved = stats.baseTokens - stats.effectiveTokens;
      const pct = stats.effectiveTokens > 0 ? ((stats.baseTokens - stats.effectiveTokens) / stats.effectiveTokens) * 100 : 0;
      console.log(`  ${pattern.padEnd(7)}: ${stats.count} msgs, avg ${avgStr.toFixed(2)}, saved ${saved} tokens (${pct.toFixed(1)}%)`);
    });

    console.log(`\nKEY FINDING:`);
    console.log(`  Effective tokens (${effectiveTotal}) = Base tokens × avg strength (${baseTotal} × ${avgStrength.toFixed(3)} = ${(baseTotal * avgStrength).toFixed(0)})`);
    console.log(`  Capacity gain formula: (Base - Effective) / Effective = ${gainPercent.toFixed(2)}%`);
    
    // Assertions
    expect(gainPercent).toBeGreaterThan(0);
    expect(effectiveTotal).toBeLessThan(baseTotal);
    expect(avgStrength).toBeLessThan(1.0);
    expect(avgStrength).toBeGreaterThan(0.1);
  });

  test("Exponential mapping vs linear", () => {
    const linear = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'linear',
    });
    const exp = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'exponential', expPower: 1.5,
    });

    const candidates: RetentionCandidate[] = [{
      id: 'test', content: 'Test', timestamp: Date.now(),
      signals: [], estimatedTokens: 100,
    }];

    const strengthProvider = () => 0.5;

    const linearResult = linear.applyTokenWeighting(candidates, strengthProvider);
    const expResult = exp.applyTokenWeighting([...candidates], strengthProvider);

    const linearTokens = (linearResult[0] as any).effectiveTokens;
    const expTokens = (expResult[0] as any).effectiveTokens;

    console.log("\n=== Weighting Function Comparison (50% strength, 100 base tokens) ===");
    console.log(`Linear:      ${linearTokens} tokens (expected: 50)`);
    console.log(`Exponential: ${expTokens} tokens (expected: ~35 with power=1.5)`);
    console.log(`Difference:  ${linearTokens - expTokens} extra tokens saved by exponential`);

    expect(expTokens).toBeLessThanOrEqual(linearTokens);
  });

  test("Hot data (hebbian dominance) has low gain", () => {
    const scorer = new MockStrengthScorer({
      decayRate: 0.02,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.95,
      strengthenOnAccess: 0.15,
    });

    const integration = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'linear',
    });

    const messages = Array.from({ length: 20 }, (_, i) => ({
      id: `hot-${i}`, baseTokens: 100,
    }));

    messages.forEach(m => scorer.initializeMessage(m.id));

    for (let cycle = 0; cycle < 30; cycle++) {
      messages.forEach(m => { if (Math.random() < 0.7) scorer.accessMessage(m.id); });
      scorer.runSleepCycle();
    }

    const candidates: RetentionCandidate[] = messages.map(m => ({
      id: m.id, content: m.id, timestamp: Date.now(),
      signals: [], estimatedTokens: m.baseTokens,
    }));

    const weighted = integration.applyTokenWeighting(candidates, id => scorer.getStrength(id));
    
    const baseTotal = messages.reduce((sum, m) => sum + m.baseTokens, 0);
    const effectiveTotal = weighted.reduce((sum, w) => sum + (w as any).effectiveTokens, 0);
    const gainPercent = ((baseTotal - effectiveTotal) / effectiveTotal) * 100;

    const avgStrength = messages.map(m => scorer.getStrength(m.id) ?? 1.0)
      .reduce((a, b) => a + b, 0) / messages.length;

    console.log("\n=== Hot Data (Hebbian Dominance) ===");
    console.log(`Avg strength: ${avgStrength.toFixed(3)} (high = hebbian wins)`);
    console.log(`Capacity gain: ${gainPercent.toFixed(2)}% (low = confident retention)`);

    expect(avgStrength).toBeGreaterThan(0.7);
    expect(gainPercent).toBeLessThan(25);  // Not too high
  });

  test("Full decay scenario has maximum gain", () => {
    const scorer = new MockStrengthScorer({
      decayRate: 0.05,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.9,
      strengthenOnAccess: 0,
    });

    const integration = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'linear',
    });

    const messages = Array.from({ length: 20 }, (_, i) => ({
      id: `cold-${i}`, baseTokens: 100,
    }));

    messages.forEach(m => scorer.initializeMessage(m.id));
    for (let i = 0; i < 50; i++) scorer.runSleepCycle();

    const candidates: RetentionCandidate[] = messages.map(m => ({
      id: m.id, content: m.id, timestamp: Date.now(),
      signals: [], estimatedTokens: m.baseTokens,
    }));

    const weighted = integration.applyTokenWeighting(candidates, id => scorer.getStrength(id));
    
    const baseTotal = messages.reduce((sum, m) => sum + m.baseTokens, 0);
    const effectiveTotal = weighted.reduce((sum, w) => sum + (w as any).effectiveTokens, 0);
    const gainPercent = ((baseTotal - effectiveTotal) / effectiveTotal) * 100;

    const avgStrength = messages.map(m => scorer.getStrength(m.id) ?? 1.0)
      .reduce((a, b) => a + b, 0) / messages.length;

    console.log("\n=== Full Decay (No Access) ===");
    console.log(`Avg strength: ${avgStrength.toFixed(3)} (at minimum)`);
    console.log(`Capacity gain: ${gainPercent.toFixed(2)}%`);
    console.log(`  Base: ${baseTotal} → Effective: ${effectiveTotal}`);

    expect(avgStrength).toBeCloseTo(0.1, 1);
    expect(gainPercent).toBeGreaterThan(100);  // 10x effective capacity
  });
});

describe("v24b S70 Coordination Scenarios", () => {
  test("Scenario 1: Sleep cycles only - baseline decay", () => {
    const scorer = new MockStrengthScorer({
      decayRate: 0.02,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.95,
      strengthenOnAccess: 0,
    });

    const integration = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'linear',
    });

    const messages = Array.from({ length: 20 }, (_, i) => ({
      id: `msg-${i}`, baseTokens: 100,
    }));

    messages.forEach(m => scorer.initializeMessage(m.id, 1.0));
    for (let cycle = 0; cycle < 10; cycle++) scorer.runSleepCycle();

    const candidates: RetentionCandidate[] = messages.map(m => ({
      id: m.id, content: m.id, timestamp: Date.now(),
      signals: [], estimatedTokens: m.baseTokens,
    }));

    const weighted = integration.applyTokenWeighting(candidates, id => scorer.getStrength(id));
    
    const baseTotal = messages.reduce((sum, m) => sum + m.baseTokens, 0);
    const effectiveTotal = weighted.reduce((sum, w) => sum + (w as any).effectiveTokens, 0);
    const gainPercent = ((baseTotal - effectiveTotal) / effectiveTotal) * 100;

    const avgStrength = messages.map(m => scorer.getStrength(m.id) ?? 1.0)
      .reduce((a, b) => a + b, 0) / messages.length;

    console.log("\n[v24b Scenario 1] Sleep Cycles Only");
    console.log(`  Messages: ${messages.length} × 100 = ${baseTotal} base tokens`);
    console.log(`  Cycles: 10 (no access)`);
    console.log(`  Avg strength: ${avgStrength.toFixed(3)} (expected ~0.6 at 0.95^10)`);
    console.log(`  Effective: ${effectiveTotal} | Gain: ${gainPercent.toFixed(1)}%`);

    expect(avgStrength).toBeLessThan(0.8);
    expect(gainPercent).toBeGreaterThan(5); 
  });

  test("Scenario 2: Mixed access patterns", () => {
    const scorer = new MockStrengthScorer({
      decayRate: 0.02,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.95,
      strengthenOnAccess: 0.15,
    });

    const integration = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'linear',
    });

    const messages = Array.from({ length: 20 }, (_, i) => ({
      id: `msg-${i}`, baseTokens: 100, hot: i < 5,
    }));

    messages.forEach(m => scorer.initializeMessage(m.id, 1.0));

    for (let cycle = 0; cycle < 5; cycle++) {
      messages.filter(m => m.hot).forEach(m => {
        for (let i = 0; i < 5; i++) scorer.accessMessage(m.id);
      });
      scorer.runSleepCycle();
    }

    const candidates: RetentionCandidate[] = messages.map(m => ({
      id: m.id, content: m.id, timestamp: Date.now(),
      signals: [], estimatedTokens: m.baseTokens,
    }));

    const weighted = integration.applyTokenWeighting(candidates, id => scorer.getStrength(id));
    
    const hotStrength = messages.filter(m => m.hot).map(m => scorer.getStrength(m.id) ?? 0);
    const coldStrength = messages.filter(m => !m.hot).map(m => scorer.getStrength(m.id) ?? 0);
    const avgHot = hotStrength.reduce((a, b) => a + b, 0) / hotStrength.length;
    const avgCold = coldStrength.reduce((a, b) => a + b, 0) / coldStrength.length;

    console.log("\n[v24b Scenario 2] Mixed Access");
    console.log(`  Hot (5): avg ${avgHot.toFixed(3)} | Cold (15): avg ${avgCold.toFixed(3)}`);
    console.log(`  Difference: ${(avgHot - avgCold).toFixed(3)} (${((avgHot/avgCold - 1) * 100).toFixed(0)}% higher)`);

    expect(avgHot).toBeGreaterThan(avgCold);
  });

  test("Scenario 4: Realistic session flow", () => {
    const scorer = new MockStrengthScorer({
      decayRate: 0.02,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.95,
      strengthenOnAccess: 0.15,
    });

    const integration = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'linear',
    });

    const messages: { id: string; baseTokens: number; tier: 'working' | 'middle' | 'ignored' }[] = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `working-${i}`, baseTokens: 120, tier: 'working' as const })),
      ...Array.from({ length: 10 }, (_, i) => ({ id: `middle-${i}`, baseTokens: 100, tier: 'middle' as const })),
      ...Array.from({ length: 30 }, (_, i) => ({ id: `ignored-${i}`, baseTokens: 60, tier: 'ignored' as const })),
    ];

    messages.forEach(m => scorer.initializeMessage(m.id));

    const SESSION_TURNS = 20;
    for (let turn = 0; turn < SESSION_TURNS; turn++) {
      messages.filter(m => m.tier === 'working').forEach(m => scorer.accessMessage(m.id));
      if (turn % 3 === 0) messages.filter(m => m.tier === 'middle').forEach(m => scorer.accessMessage(m.id));
      scorer.runSleepCycle();
    }

    const candidates: RetentionCandidate[] = messages.map(m => ({
      id: m.id, content: m.id, timestamp: Date.now(),
      signals: [], estimatedTokens: m.baseTokens,
    }));

    const weighted = integration.applyTokenWeighting(candidates, id => scorer.getStrength(id));
    
    const baseTotal = messages.reduce((sum, m) => sum + m.baseTokens, 0);
    const effectiveTotal = weighted.reduce((sum, w) => sum + (w as any).effectiveTokens, 0);
    const gainPercent = ((baseTotal - effectiveTotal) / effectiveTotal) * 100;

    const tierStats: Record<string, { avgStrength: number; count: number }> = {};
    messages.forEach(m => {
      const str = scorer.getStrength(m.id) ?? 0;
      if (!tierStats[m.tier]) tierStats[m.tier] = { avgStrength: 0, count: 0 };
      tierStats[m.tier].avgStrength += str;
      tierStats[m.tier].count++;
    });

    console.log("\n[v24b Scenario 4] Realistic Session");
    Object.entries(tierStats).forEach(([tier, stats]) => {
      const avgStr = stats.avgStrength / stats.count;
      console.log(`  ${tier}: ${stats.count} msgs, avg strength ${avgStr.toFixed(3)}`);
    });
    console.log(`  Total: ${baseTotal} base → ${effectiveTotal} effective`);
    console.log(`  Capacity gain: ${gainPercent.toFixed(1)}%`);

    expect(tierStats.working.avgStrength / tierStats.working.count)
      .toBeGreaterThan(tierStats.middle.avgStrength / tierStats.middle.count);
    expect(tierStats.middle.avgStrength / tierStats.middle.count)
      .toBeGreaterThan(tierStats.ignored.avgStrength / tierStats.ignored.count);
    expect(gainPercent).toBeGreaterThan(0);
  });

  test("Full runtime simulation", () => {
    const scorer = new MockStrengthScorer({
      decayRate: 0.025,
      minimumStrength: 0.1,
      sleepScalingFactor: 0.95,
      strengthenOnAccess: 0.12,
    });

    const integration = new BioForgettingIntegration({
      enabled: true, minStrength: 0.1, tokenMapping: 'linear',
    });

    const TOKEN_BUDGET = 2000;
    const MESSAGES_TOTAL = 30;
    const SIMULATION_TURNS = 100;

    const messages = Array.from({ length: MESSAGES_TOTAL }, (_, i) => ({
      id: `msg-${i}`,
      baseTokens: 80 + Math.floor(Math.random() * 40),
      importance: Math.random(),
    }));

    messages.forEach(m => scorer.initializeMessage(m.id));

    let turnsExceeded = 0;

    for (let turn = 0; turn < SIMULATION_TURNS; turn++) {
      const numAccesses = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < numAccesses; i++) {
        const sorted = [...messages].sort((a, b) => b.importance - a.importance);
        const idx = Math.floor(Math.random() * sorted.length * 0.5);
        scorer.accessMessage(sorted[idx].id);
      }
      scorer.runSleepCycle();

      const candidates: RetentionCandidate[] = messages.map(m => ({
        id: m.id, content: `Turn ${turn}: ${m.id}`, timestamp: Date.now(),
        signals: [], estimatedTokens: m.baseTokens,
      }));

      const weighted = integration.applyTokenWeighting(candidates, id => scorer.getStrength(id));
      const totalEffective = weighted.reduce((sum, w) => sum + (w as any).effectiveTokens, 0);

      if (totalEffective > TOKEN_BUDGET) turnsExceeded++;
    }

    console.log("\n[Runtime Simulation] Full Session");
    console.log(`  Setup: ${MESSAGES_TOTAL} messages, ${SIMULATION_TURNS} turns`);
    console.log(`  Budget: ${TOKEN_BUDGET} tokens`);
    console.log(`  Turns over budget: ${turnsExceeded}/${SIMULATION_TURNS}`);
    console.log(`  Without bio-forgetting: Would exceed every turn`);
    console.log(`  With bio-forgetting: Uneven distribution allows manageable fit`);

    expect(turnsExceeded).toBeLessThan(SIMULATION_TURNS);
    expect(turnsExceeded).toBeLessThanOrEqual(50);  // Less than half
  });
});
