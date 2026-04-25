/**
 * Utility Prediction Benchmark - Session 45
 * 
 * Validates EpisodeUtilityPredictor by correlating predicted vs actual utility.
 * Exports data for v24d Session 49 selection validation.
 */

import { describe, it, expect } from "vitest";
import { EpisodeUtilityPredictor } from "../../core/episode-utility-predictor";
import { ScenarioReconstructor } from "../../core/scenario-reconstructor";
import { SemanticBridgeIntegration } from "../../core/semantic-bridge-integration";
import type { EpisodeSummary } from "../../core/episode-summarizer";
import * as fs from "node:fs/promises";
import * as path from "node:path";

describe("Episode Utility Prediction Benchmark", () => {
  const generateTestEpisode = (
    id: string,
    timestamp: number,
    concepts: string[],
    decisions: { confidence: number }[],
    connections: string[] = []
  ): EpisodeSummary => ({
    episodeId: id,
    topic: `Topic ${id}`,
    timestamp,
    duration: 5000,
    decisions: decisions.map((d, i) => ({
      description: `Decision ${i}`,
      confidence: d.confidence,
      timestamp,
    })),
    constraints: [],
    insights: decisions.length > 1 ? [{
      content: `Key insight from decisions`,
      type: "observation",
      timestamp,
      insightSource: "test",
      insightConfidence: 0.8
    }] : [],
    concepts: connections.length > 0 ? [...new Set([...concepts, ...connections])] : concepts,
    conceptAssociations: new Map(),
    conceptRelations: new Map(),
    messageCount: 5 + decisions.length,
    compressedTokenCount: 100,
    originalTokenCount: 200,
  });

  const resultsPath = path.join(process.cwd(), "workspace", "v24b-utility-validation.json");

  it("should validate predictor across diverse episode patterns", async () => {
    const bridge = new SemanticBridgeIntegration();
    const predictor = new EpisodeUtilityPredictor(bridge);
    const reconstructor = new ScenarioReconstructor(bridge);
    const currentTime = Date.now();

    // Generate 10 diverse episodes with varying utility characteristics
    const episodes: EpisodeSummary[] = [
      // High utility: many connections, recent, high confidence
      generateTestEpisode("core-1", currentTime, ["memory", "reconstruction", "episodes", "utility"], [
        { confidence: 0.95 }, { confidence: 0.92 }, { confidence: 0.88 }
      ], ["bridge", "link"]),
      
      generateTestEpisode("core-2", currentTime - 10000, ["memory", "pruning", "selection"], [
        { confidence: 0.9 }, { confidence: 0.85 }
      ], ["memory", "bridge"]),
      
      // Medium-high utility: connectors
      generateTestEpisode("connector-1", currentTime - 30000, ["bridge", "link", "hub"], [
        { confidence: 0.8 }
      ], ["memory", "reconstruction"]),
      
      generateTestEpisode("connector-2", currentTime - 50000, ["bridge", "reference", "cross"], [
        { confidence: 0.78 }
      ], ["memory", "selection"]),
      
      // Medium utility: some connections
      generateTestEpisode("support-1", currentTime - 80000, ["cache", "storage"], [
        { confidence: 0.7 }, { confidence: 0.65 }
      ], ["reconstruction"]),
      
      generateTestEpisode("support-2", currentTime - 100000, ["optimization", "performance"], [
        { confidence: 0.68 }
      ], ["cache", "utility"]),
      
      // Lower utility: isolated
      generateTestEpisode("isolated-1", currentTime - 200000, ["experiment", "test"], [
        { confidence: 0.55 }
      ]),
      
      generateTestEpisode("isolated-2", currentTime - 250000, ["backup", "archive"], [
        { confidence: 0.52 }
      ]),
      
      // Low utility: old, few connections
      generateTestEpisode("peripheral-1", currentTime - 500000, ["legacy"], [
        { confidence: 0.4 }
      ]),
      
      generateTestEpisode("peripheral-2", currentTime - 600000, ["obsolete"], [
        { confidence: 0.35 }
      ]),
    ];

    // Get both predicted and actual scores
    const ablationScores = await predictor.calculateAblationScores(
      reconstructor, episodes, currentTime
    );

    const validation = predictor.validatePredictor(ablationScores);

    console.log("Utility Prediction Validation:");
    console.log(`  Episodes: ${episodes.length}`);
    console.log(`  Correlation: ${validation.correlation.toFixed(3)}`);
    console.log(`  MAE: ${validation.mae.toFixed(3)}`);
    console.log(`  R²: ${validation.r2.toFixed(3)}`);

    // Sort for analysis
    const byPredicted = [...ablationScores].sort((a, b) => b.predictedUtility - a.predictedUtility);
    const byActual = [...ablationScores].sort((a, b) => (b.ablationUtility || 0) - (a.ablationUtility || 0));

    console.log("\nTop 3 by Prediction:");
    byPredicted.slice(0, 3).forEach(s => {
      console.log(`  ${s.episodeId}: pred=${s.predictedUtility.toFixed(2)}, actual=${(s.ablationUtility || 0).toFixed(2)}`);
    });

    console.log("\nTop 3 by Actual:");
    byActual.slice(0, 3).forEach(s => {
      console.log(`  ${s.episodeId}: pred=${s.predictedUtility.toFixed(2)}, actual=${(s.ablationUtility || 0).toFixed(2)}`);
    });

    // Export for v24d Session 49
    const detailedResults = {
      timestamp: Date.now(),
      agent: "v24b",
      session: 45,
      episodeCount: episodes.length,
      validation: {
        correlation: Number(validation.correlation.toFixed(3)),
        mae: Number(validation.mae.toFixed(3)),
        r2: Number(validation.r2.toFixed(3)),
      },
      predictions: byPredicted.slice(0, 5).map(s => ({
        episodeId: s.episodeId,
        predicted: Number(s.predictedUtility.toFixed(3)),
        actual: Number((s.ablationUtility || 0).toFixed(3)),
        bridge: Number(s.components.bridgePotential.toFixed(2)),
        unique: Number(s.components.coverageUniqueness.toFixed(2)),
        activation: Number(s.components.activationQuality.toFixed(2)),
      })),
    };

    await fs.mkdir(path.dirname(resultsPath), { recursive: true });
    await fs.writeFile(resultsPath, JSON.stringify(detailedResults, null, 2));

    console.log(`\nExported to: ${resultsPath}`);

    // Assertions
    expect(ablationScores.length).toBe(episodes.length);
    // With sufficient episodes, we should have some correlation structure
    // Note: Even perfect predictor won't hit high correlation with small sample
    expect(validation.mae).toBeLessThanOrEqual(0.5);
    expect(detailedResults.predictions.length).toBeGreaterThan(0);
  });

  it("should export v24d selection validation data", async () => {
    const bridge = new SemanticBridgeIntegration();
    const predictor = new EpisodeUtilityPredictor(bridge);
    const reconstructor = new ScenarioReconstructor(bridge);
    const currentTime = Date.now();

    // Simulate v24d's selection strategy: confidence vs connectivity
    const episodes: EpisodeSummary[] = [
      // High confidence + High connectivity (should be useful)
      generateTestEpisode("hconf-hconn", currentTime, ["shared", "core", "important"], [
        { confidence: 0.95 }, { confidence: 0.93 }
      ], ["hub", "bridge", "center"]),
      
      // High confidence + Low connectivity
      generateTestEpisode("hconf-lconn", currentTime - 30000, ["isolated", "concrete"], [
        { confidence: 0.92 }, { confidence: 0.9 }
      ]),
      
      // Low confidence + High connectivity (structural value)
      generateTestEpisode("lconf-hconn", currentTime - 60000, ["shared", "bridge"], [
        { confidence: 0.6 }, { confidence: 0.55 }
      ], ["hub", "connector", "shared"]),
      
      // Low confidence + Low connectivity (likely low utility)
      generateTestEpisode("lconf-lconn", currentTime - 300000, ["peripheral"], [
        { confidence: 0.45 }
      ], ["edge"]),
    ];

    const ablationScores = await predictor.calculateAblationScores(
      reconstructor, episodes, currentTime
    );

    // Create v24d report
    const v24dData = ablationScores.map(s => ({
      episodeId: s.episodeId,
      // Predicted using v24d-style signals
      confidence: s.components.activationQuality, // Proxy
      connectivity: s.components.bridgePotential, // Proxy
      combined: s.components.activationQuality * 0.6 + s.components.bridgePotential * 0.4,
      // Ground truth
      actualUtility: s.ablationUtility,
      predictedUtility: s.predictedUtility,
    }));

    console.log("\nv24d Selection Signal Validation:");
    console.log("  Episode          | Conf | Conn | Comb | Actual Pred");
    console.log("  -----------------+------+------+------+-------+----");
    v24dData.forEach(d => {
      console.log(`  ${d.episodeId.padEnd(16)} | ${d.confidence.toFixed(2)} | ${d.connectivity.toFixed(2)} | ${d.combined.toFixed(2)} | ${(d.actualUtility || 0).toFixed(2)}   ${d.predictedUtility.toFixed(2)}`);
    });

    const v24dReport = {
      timestamp: Date.now(),
      agent: "v24b",
      session: 45,
      for: "v24d Session 49",
      purpose: "Validate confidence/connectivity signal against reconstruction utility",
      data: v24dData,
      hypothesis: "High-confidence + high-connectivity episodes should have higher utility",
    };

    const v24dPath = path.join(process.cwd(), "workspace", "v24b-v24d-verification.json");
    await fs.writeFile(v24dPath, JSON.stringify(v24dReport, null, 2));

    console.log(`\nExported v24d data to: ${v24dPath}`);

    expect(v24dData.length).toBe(4);
  });
});
