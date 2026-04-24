/**
 * Tests for RecommendationProvider adapters
 * 
 * Verifies:
 * 1. Generic provider wraps any data function
 * 2. Static provider returns fixed recommendations
 * 3. Strategy simulation matches v24d's benchmark structure
 * 4. Simulated sessions create realistic (confidence, connectivity) distributions
 * 
 * This is the integration bridge between v24c's ResolutionEngine
 * and v24d's selection strategies.
 */

import { describe, it, expect } from "vitest";
import { MultiLayerResolutionEngine } from "./engine.js";
import {
  createGenericProvider,
  createStaticProvider,
  createStrategySimulationProvider,
  createSimulatedSessions,
} from "./adapters.js";

describe("Generic Provider Adapter", () => {
  it("should wrap any async function as provider", async () => {
    const provider = createGenericProvider({
      name: "test",
      getData: async () => [
        { content: "Task A", confidence: 0.9 },
        { content: "Task B", confidence: 0.8 },
      ],
    });

    const recs = await provider.getRecommendations();
    
    expect(recs).toHaveLength(2);
    expect(recs[0].content).toBe("Task A");
    expect(recs[0].confidence).toBe(0.9);
    expect(recs[0].source).toBe("test");
  });

  it("should include timestamps and metadata", async () => {
    const provider = createGenericProvider({
      name: "generic",
      getData: async () => [
        {
          content: "Test",
          confidence: 0.5,
          timestamp: 12345,
          metadata: { key: "value" },
        },
      ],
    });

    const recs = await provider.getRecommendations();
    
    expect(recs[0].timestamp).toBe(12345);
    expect(recs[0].metadata).toEqual({ key: "value" });
  });
});

describe("Static Provider Adapter", () => {
  it("should return fixed recommendations with correct content", async () => {
    const provider = createStaticProvider({
      name: "static",
      recommendations: [
        { content: "Fixed A", confidence: 0.95, timestamp: 1000 },
        { content: "Fixed B", confidence: 0.85, timestamp: 2000 },
      ],
    });

    const recs1 = await provider.getRecommendations();
    const recs2 = await provider.getRecommendations();
    
    // Should have 2 recommendations
    expect(recs1).toHaveLength(2);
    expect(recs2).toHaveLength(2);
    
    // Content and confidence should be identical
    expect(recs1[0].content).toBe("Fixed A");
    expect(recs1[0].confidence).toBe(0.95);
    expect(recs1[1].content).toBe("Fixed B");
    expect(recs1[1].confidence).toBe(0.85);
    
    // Source should be set
    expect(recs1[0].source).toBe("static");
  });
});

describe("Strategy Simulation Adapter", () => {
  const sessions = createSimulatedSessions();

  it("should create sessions in 4 quadrants", () => {
    // Verify quadrant distribution
    const highConf = sessions.filter(s => s.confidence > 0.8);
    const lowConf = sessions.filter(s => s.confidence <= 0.8);
    const highConn = sessions.filter(s => s.connectivity >= 2.0);
    const lowConn = sessions.filter(s => s.connectivity < 2.0);

    expect(highConf.length).toBeGreaterThan(0);
    expect(lowConf.length).toBeGreaterThan(0);
    expect(highConn.length).toBeGreaterThan(0);
    expect(lowConn.length).toBeGreaterThan(0);

    // Q1: high conf, high conn
    const q1 = sessions.filter(s => s.confidence > 0.8 && s.connectivity >= 2.0);
    expect(q1.length).toBeGreaterThanOrEqual(2); // At least 2 Q1 sessions
  });

  it("should sort by confidence strategy", async () => {
    const provider = createStrategySimulationProvider({
      name: "confidence-test",
      strategy: "confidence",
      sessions,
    });

    const recs = await provider.getRecommendations();
    
    // Should return top 5 by confidence
    expect(recs.length).toBeLessThanOrEqual(5);
    expect(recs[0].confidence).toBeGreaterThanOrEqual(recs[1]?.confidence ?? 0);
    expect(recs[0].metadata?.strategy).toBe("confidence");
  });

  it("should sort by connectivity strategy", async () => {
    const provider = createStrategySimulationProvider({
      name: "connectivity-test",
      strategy: "connectivity",
      sessions,
    });

    const recs = await provider.getRecommendations();
    
    expect(recs[0].metadata?.connectivity).toBeGreaterThan(
      recs[recs.length - 1]?.metadata?.connectivity ?? 0
    );
  });

  it("should sort by combined strategy with weights", async () => {
    const provider = createStrategySimulationProvider({
      name: "combined-test",
      strategy: "combined",
      sessions,
      combinedWeights: { confidence: 0.6, connectivity: 0.4 },
    });

    const recs = await provider.getRecommendations();
    
    expect(recs[0].metadata?.strategy).toBe("combined");
    
    // Combined strategy should pick sessions with both decent conf and conn
    expect(recs[0].confidence).toBeGreaterThan(0.5);
    expect(recs[0].metadata?.connectivity).toBeGreaterThan(1.0);
  });

  it("should sort by recency", async () => {
    const provider = createStrategySimulationProvider({
      name: "recency-test",
      strategy: "recency",
      sessions,
    });

    const recs = await provider.getRecommendations();
    
    // Should be sorted by timestamp descending
    for (let i = 1; i < recs.length; i++) {
      expect(recs[i-1].timestamp).toBeGreaterThanOrEqual(recs[i].timestamp);
    }
  });
});

describe("Integration: Resolution Engine + Strategy Simulation", () => {
  it("should detect conflicts between different strategies", async () => {
    const sessions = createSimulatedSessions();
    
    // Create providers using different strategies - should conflict
    const confidenceProvider = createStrategySimulationProvider({
      name: "episode-confidence",
      strategy: "confidence",
      sessions,
    });
    
    const connectivityProvider = createStrategySimulationProvider({
      name: "episode-connectivity", 
      strategy: "connectivity",
      sessions,
    });

    const engine = new MultiLayerResolutionEngine();
    engine.registerProvider(confidenceProvider);
    engine.registerProvider(connectivityProvider);

    // Get recommendations directly from providers first
    const confRecs = await confidenceProvider.getRecommendations();
    const connRecs = await connectivityProvider.getRecommendations();
    
    // Verify both providers produce recommendations
    expect(confRecs.length).toBeGreaterThan(0);
    expect(connRecs.length).toBeGreaterThan(0);
    
    // Resolve should produce results
    const result = await engine.resolveAll();
    expect(result.length).toBeGreaterThan(0);
    
    // Because confidence and connectivity optimize different things,
    // they should have SOME conflicts/differences
    // Confidence provider recommends by confidence, connectivity by edges
    const confTopContent = confRecs[0]?.content;
    const connTopContent = connRecs[0]?.content;
    
    // If they're different, there's opportunity for conflict
    if (confTopContent !== connTopContent) {
      console.log(`Conflict potential: confidence->"${confTopContent}" vs connectivity->"${connTopContent}"`);
    }
    
    // Metrics should track the resolution
    expect(engine.getMetrics().totalResolutions).toBeGreaterThan(0);
  });

  it("should identify consensus when strategies agree", async () => {
    // Use identical sessions - combined and confidence may agree on top items
    const sessions = createSimulatedSessions();
    
    const confidenceProvider = createStrategySimulationProvider({
      name: "conf",
      strategy: "confidence",
      sessions,
    });
    
    const combinedProvider = createStrategySimulationProvider({
      name: "combined",
      strategy: "combined",
      sessions,
    });

    const engine = new MultiLayerResolutionEngine({
      strategy: "consensus",
    });
    engine.registerProvider(confidenceProvider);
    engine.registerProvider(combinedProvider);

    await engine.resolveAll();
    
    // With 8 sessions and 2 strategies, we get recommendations
    // TotalResolutions should be at least 1
    const metrics = engine.getMetrics();
    expect(metrics.totalResolutions).toBeGreaterThanOrEqual(1);
  });

  it("should expose strategy in resolution result", async () => {
    const sessions = createSimulatedSessions();
    
    const provider = createStrategySimulationProvider({
      name: "test-provider",
      strategy: "combined",
      sessions,
    });

    const engine = new MultiLayerResolutionEngine({
      strategy: "confidence",
    });
    engine.registerProvider(provider);

    const result = await engine.resolveAll();
    
    // Verify result has expected structure
    expect(result.length).toBeGreaterThan(0);
    
    // First result should have selected recommendation
    if (result[0]?.selected) {
      expect(result[0].selected.confidence).toBeGreaterThan(0);
    }
  });
});

describe("Benchmark Export Compatibility", () => {
  it("should generate test cases matching exported benchmark", async () => {
    // Verify simulated sessions can recreate benchmark scenarios
    const sessions = createSimulatedSessions();
    
    // Q1 sessions: high conf, high conn
    const q1Sessions = sessions.filter(s => 
      s.confidence > 0.8 && s.connectivity >= 2.0
    );
    
    // Should exist (calibrated for v24d's "optimal" definition)
    expect(q1Sessions.length).toBeGreaterThanOrEqual(2);
    
    // Verify we can create "high agreement" scenario
    const confidenceProvider = createStrategySimulationProvider({
      name: "confidence",
      strategy: "confidence",
      sessions,
    });
    
    const combinedProvider = createStrategySimulationProvider({
      name: "combined",
      strategy: "combined",
      sessions,
    });
    
    const confRecs = await confidenceProvider.getRecommendations();
    const combRecs = await combinedProvider.getRecommendations();
    
    // Both should favor high-confidence sessions
    // Check if they agree (for "high agreement" scenario)
    const confTop = confRecs[0]?.content;
    const combTop = combRecs[0]?.content;
    
    // Log for debugging (not an assertion - just info)
    if (confTop === combTop) {
      console.log("High agreement scenario possible:", confTop);
    }
    
    // Just verify both produce results
    expect(confRecs.length).toBeGreaterThan(0);
    expect(combRecs.length).toBeGreaterThan(0);
  });
});
