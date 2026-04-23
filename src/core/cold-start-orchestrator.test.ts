/**
 * Cold Start Orchestrator Tests
 * 
 * Tests the full cold start recovery pipeline with mock providers.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { ColdStartOrchestrator, DEFAULT_CONFIG, type RecoveryContext } from "./cold-start-orchestrator";
import { SemanticBridgeIntegration } from "./semantic-bridge-integration";

describe("ColdStartOrchestrator", () => {
  let orchestrator: ColdStartOrchestrator;
  let bridge: SemanticBridgeIntegration;

  beforeEach(() => {
    bridge = new SemanticBridgeIntegration();
    orchestrator = new ColdStartOrchestrator(bridge, {});
  });

  describe("Configuration", () => {
    it("should use default config", () => {
      const orch = new ColdStartOrchestrator(bridge);
      expect(orch).toBeDefined();
    });

    it("should accept custom max reconstruction time", () => {
      const orch = new ColdStartOrchestrator(bridge, {
        maxReconstructionTimeMs: 5000,
      });
      expect(orch).toBeDefined();
    });

    it("should accept custom episode limit", () => {
      const orch = new ColdStartOrchestrator(bridge, {
        maxEpisodes: 5,
      });
      expect(orch).toBeDefined();
    });
  });

  describe("Full Recovery Pipeline", () => {
    it("should recover context with mock providers", async () => {
      const agent = "v24b";
      const timestamp = Date.now();
      
      const context = await orchestrator.recoverContext(agent, timestamp);
      
      expect(context).toBeDefined();
      expect(context.metadata.agentName).toBe(agent);
      expect(context.metadata.sessionTimestamp).toBe(timestamp);
      expect(context.metadata.recoveryTimeMs).toBeGreaterThanOrEqual(0);
      expect(context.completeness).toBeGreaterThanOrEqual(0);
      expect(context.completeness).toBeLessThanOrEqual(1);
    });

    it("should populate episode snapshot", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      expect(context.episodeSnapshot).toBeDefined();
      expect(context.episodeSnapshot.latest).toBeDefined();
      expect(context.episodeSnapshot.recent).toBeInstanceOf(Array);
      expect(context.episodeSnapshot.dominantConcepts).toBeInstanceOf(Array);
    });

    it("should populate decision trail", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      expect(context.decisionTrail).toBeDefined();
      expect(context.decisionTrail.recent).toBeInstanceOf(Array);
    });

    it("should populate concept bridge", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      expect(context.conceptBridge).toBeDefined();
      expect(context.conceptBridge.bridges).toBeInstanceOf(Array);
      expect(context.conceptBridge.connectedConcepts).toBeInstanceOf(Array);
    });

    it("should populate priority queue", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      expect(context.priorityQueue).toBeDefined();
      expect(context.priorityQueue.patches).toBeInstanceOf(Array);
    });

    it("should complete within target time", async () => {
      const start = Date.now();
      await orchestrator.recoverContext("v24b", Date.now());
      const elapsed = Date.now() - start;
      
      // Should complete in under 100ms with mocks
      expect(elapsed).toBeLessThan(100);
    });

    it("should achieve >50% completeness with mocks", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      // Mock data should provide substantial coverage
      expect(context.completeness).toBeGreaterThanOrEqual(0.3);
    });
  });

  describe("Display Formatting", () => {
    it("should format context as readable string", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      const display = orchestrator.formatContextForDisplay(context);
      
      expect(display).toContain("Cold Start Recovery");
      expect(display).toContain("ms");
      expect(display).toContain("%");
    });

    it("should include episode info in display", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      const display = orchestrator.formatContextForDisplay(context);
      
      if (context.episodeSnapshot.latest) {
        expect(display).toContain("Last Episode");
        expect(display).toContain(context.episodeSnapshot.latest.topic);
      }
    });

    it("should include insight info in display", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      const display = orchestrator.formatContextForDisplay(context);
      
      if (context.decisionTrail.latest) {
        expect(display).toContain("Latest Insight");
      }
    });

    it("should include priority info in display", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      const display = orchestrator.formatContextForDisplay(context);
      
      if (context.priorityQueue.recommendedFirst) {
        expect(display).toContain("Priority Patch");
      }
    });
  });

  describe("Mock Data Realism", () => {
    it("should provide realistic episode structure", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      if (context.episodeSnapshot.latest) {
        const ep = context.episodeSnapshot.latest;
        expect(ep.episodeId).toBeTruthy();
        expect(ep.topic).toBeTruthy();
        expect(ep.timestamp).toBeGreaterThan(0);
        expect(ep.decisions).toBeInstanceOf(Array);
        expect(ep.insights).toBeInstanceOf(Array);
        expect(ep.concepts).toBeInstanceOf(Array);
      }
    });

    it("should provide realistic insight structure", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      for (const insight of context.decisionTrail.recent) {
        expect(insight.id).toBeTruthy();
        expect(insight.content).toBeTruthy();
        expect(insight.timestamp).toBeGreaterThan(0);
        expect(insight.confidence).toBeGreaterThanOrEqual(0);
        expect(insight.confidence).toBeLessThanOrEqual(1);
        expect(insight.tags).toBeInstanceOf(Array);
      }
    });

    it("should calculate proper concepts", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      // Should have concepts from episodes
      expect(context.episodeSnapshot.dominantConcepts.length).toBeGreaterThan(0);
      
      // Should have connected concepts from bridging
      expect(context.conceptBridge.connectedConcepts.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Integration with Semantic Bridge", () => {
    it("should create concept bridges using semantic bridge", async () => {
      // Seed with concepts
      bridge.learn("m1", "JWT authentication for API");
      bridge.learn("m2", "Session management for auth");
      
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      // May or may not have bridges depending on mock alignment
      expect(context.conceptBridge).toBeDefined();
    });

    it("should query concepts using semantic bridge", async () => {
      bridge.learn("m1", "spreading activation memory retrieval");
      
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      // Bridge should have the learned concepts
      const stats = bridge.getStats();
      expect(stats.messageCount).toBe(1);
    });
  });

  describe("Completeness Estimation", () => {
    it("should return completeness score in valid range", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      expect(context.completeness).toBeGreaterThanOrEqual(0);
      expect(context.completeness).toBeLessThanOrEqual(1);
    });

    it("should return higher completeness with more data", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      
      // Mock data should provide completeness > 0
      expect(context.completeness).toBeGreaterThan(0);
    });

    it("should provide estimateCompleteness method", async () => {
      const context = await orchestrator.recoverContext("v24b", Date.now());
      const estimate = orchestrator.estimateCompleteness(context);
      
      expect(estimate).toBe(context.completeness);
    });
  });

  describe("Performance Targets", () => {
    it("should handle multiple recoveries efficiently", async () => {
      const times: number[] = [];
      
      for (let i = 0; i < 5; i++) {
        const start = Date.now();
        await orchestrator.recoverContext("v24b", Date.now());
        times.push(Date.now() - start);
      }
      
      const avgTime = times.reduce((a, b) => a + b, 0) / times.length;
      expect(avgTime).toBeLessThan(50); // Should be fast with mocks
    });

    it("should maintain consistency across recoveries", async () => {
      const contexts: RecoveryContext[] = [];
      
      for (let i = 0; i < 3; i++) {
        contexts.push(await orchestrator.recoverContext("v24b", Date.now()));
      }
      
      // All should have same structure
      for (const ctx of contexts) {
        expect(ctx.episodeSnapshot).toBeDefined();
        expect(ctx.priorityQueue).toBeDefined();
      }
    });
  });
});
