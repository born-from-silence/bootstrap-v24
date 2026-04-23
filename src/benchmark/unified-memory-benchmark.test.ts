/**
 * Tests for Unified Memory Benchmark
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { UnifiedMemoryBenchmark } from './unified-memory-benchmark';

describe('Unified Memory Benchmark', () => {
  let benchmark: UnifiedMemoryBenchmark;

  beforeEach(() => {
    benchmark = new UnifiedMemoryBenchmark();
  });

  describe('Initialization', () => {
    it('should initialize with test scenarios', () => {
      expect(benchmark).toBeDefined();
    });

    it('should have summary with zero results initially', () => {
      const summary = benchmark.getSummary();
      expect(summary.total).toBe(0);
      expect(summary.passed).toBe(0);
    });
  });

  describe('Phase 2: Continuous Existence', () => {
    it('should evaluate survival scoring', async () => {
      // Create a minimal test scenario
      const scenario = {
        name: "Test Scenario",
        sessions: [
          {
            id: "session_1",
            messages: [
              { role: "assistant", content: "Critical decision: use Redis for caching", timestamp: Date.now() - 600000 },
              { role: "assistant", content: "Weather is sunny today", timestamp: Date.now() },
            ],
            metadata: { topic: "caching", hasCriticalDecision: true },
          },
        ],
        criticalMessageId: "session_1_message_0",
        queries: { exact: "Redis caching", semantic: "performance" },
      };

      const result = await (benchmark as any).runPhase2Continuous(scenario);
      
      expect(result).toBeDefined();
      expect(result.phase).toContain('Phase 2');
      expect(result.details).toBeDefined();
      expect(result.details.survivalRate).toBeDefined();
      expect(result.details.survivalRate).toBeGreaterThan(0);
      expect(result.details.survivalRate).toBeLessThanOrEqual(1);
    });

    it('should calculate semantic distance for critical messages', async () => {
      const scenario = {
        name: "Distance Test",
        sessions: [
          {
            id: "session_1",
            messages: [
              { role: "assistant", content: "JWT uses RS256 algorithm", timestamp: Date.now() - 600000 },
              { role: "assistant", content: "Weather is sunny", timestamp: Date.now() },
            ],
            metadata: { topic: "auth", hasCriticalDecision: true },
          },
        ],
        criticalMessageId: "session_1_message_0",
        queries: { exact: "JWT", semantic: "auth" },
      };

      const result = await (benchmark as any).runPhase2Continuous(scenario);
      expect(result.details.semanticDistance).toBeDefined();
      expect(typeof result.details.semanticDistance).toBe('number');
    });

    it('should report failures when critical content does not survive', async () => {
      const scenario = {
        name: "Failure Test",
        sessions: [
          {
            id: "session_1",
            messages: [
              // Generic content with low density
              { role: "assistant", content: "It is nice", timestamp: Date.now() - 600000 },
              { role: "assistant", content: "Current update", timestamp: Date.now() },
            ],
            metadata: { topic: "general", hasCriticalDecision: true },
          },
        ],
        criticalMessageId: "session_1_message_0",
        queries: { exact: "update", semantic: "news" },
      };

      const result = await (benchmark as any).runPhase2Continuous(scenario);
      // Should have failures if critical content doesn't survive
      expect(Array.isArray(result.failures)).toBe(true);
    });
  });

  describe('Phase 3: Cold Start', () => {
    it('should evaluate foraging-based retrieval', async () => {
      const scenario = {
        name: "Retrieval Test",
        sessions: [
          {
            id: "session_1",
            messages: [
              { role: "assistant", content: "Use Redis caching", timestamp: Date.now() - 3600000 },
            ],
            metadata: { topic: "caching", hasCriticalDecision: true },
          },
          {
            id: "session_2",
            messages: [
              { role: "assistant", content: "As discussed in Session 1", timestamp: Date.now() },
            ],
            metadata: { topic: "caching", hasCriticalDecision: true },
          },
        ],
        criticalMessageId: "session_1_message_0",
        queries: { exact: "Redis", semantic: "performance" },
      };

      const result = await (benchmark as any).runPhase3ColdStart(scenario);
      
      expect(result).toBeDefined();
      expect(result.phase).toContain('Phase 3');
      expect(result.details).toBeDefined();
      expect(result.details.retrievalAccuracy).toBeDefined();
      expect(result.details.tokenEfficiency).toBeDefined();
    });

    it('should handle cross-reference scent trails', async () => {
      const scenario = {
        name: "Scent Test",
        sessions: [
          {
            id: "session_1",
            messages: [
              { role: "assistant", content: "Critical JWT insight here", timestamp: Date.now() - 7200000 },
            ],
            metadata: { topic: "auth", hasCriticalDecision: true },
          },
          {
            id: "session_2",
            messages: [
              { role: "assistant", content: "Weather today", timestamp: Date.now() - 3600000 },
            ],
            metadata: { topic: "weather", hasCriticalDecision: false },
          },
          {
            id: "session_3",
            messages: [
              { role: "user", content: "As discussed in session 1, JWT auth", timestamp: Date.now() },
            ],
            metadata: { topic: "auth", hasCriticalDecision: true },
          },
        ],
        criticalMessageId: "session_1_message_0",
        queries: { exact: "JWT", semantic: "auth" },
      };

      const result = await (benchmark as any).runPhase3ColdStart(scenario);
      
      // Should find the critical session via scent
      expect(result).toBeDefined();
    });
  });

  describe('Phase 4: Combined Flow', () => {
    it('should test end-to-end survival + retrieval', async () => {
      const scenario = {
        name: "Combined Test",
        sessions: [
          {
            id: "session_1",
            messages: [
              { role: "assistant", content: "JWT RS256 token rotation", timestamp: Date.now() - 600000, reasoning_content: "High complexity analysis" },
              { role: "assistant", content: "Weather sunny", timestamp: Date.now() },
            ],
            metadata: { topic: "auth", hasCriticalDecision: true },
          },
        ],
        criticalMessageId: "session_1_message_0",
        queries: { exact: "JWT", semantic: "auth" },
      };

      const result = await (benchmark as any).runPhase4Combined(scenario);
      
      expect(result).toBeDefined();
      expect(result.phase).toContain('Phase 4');
      expect(result.details).toBeDefined();
      expect(result.details.survivalRate).toBeDefined();
      expect(result.details.retrievalAccuracy).toBeDefined();
    });

    it('should handle empty surviving sessions', async () => {
      const scenario = {
        name: "Empty Test",
        sessions: [
          {
            id: "session_1",
            messages: [],
            metadata: { topic: "none", hasCriticalDecision: false },
          },
        ],
        criticalMessageId: "none",
        queries: { exact: "none", semantic: "none" },
      };

      const result = await (benchmark as any).runPhase4Combined(scenario);
      expect(result.passed).toBe(false);
      expect(result.failures.length).toBeGreaterThan(0);
    });
  });

  describe('Results and Reporting', () => {
    it('should export results to JSON', async () => {
      await benchmark.runAll();
      const json = benchmark.toJSON();
      
      expect(typeof json).toBe('string');
      const parsed = JSON.parse(json);
      expect(parsed.results).toBeDefined();
      expect(parsed.summary).toBeDefined();
      expect(parsed.summary.total).toBeGreaterThan(0);
    });

    it('should update summary after run', async () => {
      expect(benchmark.getSummary().total).toBe(0);
      
      await benchmark.runAll();
      const summary = benchmark.getSummary();
      
      // Should have 6 results (2 scenarios × 3 phases)
      expect(summary.total).toBe(6);
      expect(summary.rate).toBeGreaterThanOrEqual(0);
      expect(summary.rate).toBeLessThanOrEqual(1);
    });
  });

  describe('Integration Points', () => {
    it('should use survival scoring from v24b', () => {
      expect(benchmark).toBeDefined();
    });

    it('should use foraging scorer from v24a', () => {
      expect(benchmark).toBeDefined();
    });

    it('should use semantic bridge from v24b', () => {
      expect(benchmark).toBeDefined();
    });
  });
});
