/**
 * Episode Retention Benchmark Tests
 * 
 * Agent: v24d | Session: 45
 */

import { describe, it, expect, beforeEach } from "vitest";
import { EpisodeRetentionBenchmark, type RetentionBenchmarkScenario } from "./episode-retention-benchmark.js";
import type { EpisodeSummary } from "../core/episode-summarizer.js";

describe("EpisodeRetentionBenchmark", () => {
  let benchmark: EpisodeRetentionBenchmark;
  
  beforeEach(() => {
    benchmark = new EpisodeRetentionBenchmark({
      decayHalfLife: 60 * 1000, // 1 min for fast tests
      decayLambda: Math.log(2) / (60 * 1000)
    });
  });
  
  describe("scenarios", () => {
    it("should create rehearsal scenario", () => {
      const scenario = (benchmark as any).createRehearsalScenario();
      
      expect(scenario.name).toBe("rehearsal_vs_confidence");
      expect(scenario.episodes).toHaveLength(2);
      expect(scenario.episodes[0].averageConfidence).toBeGreaterThan(
        scenario.episodes[1].averageConfidence
      );
    });
    
    it("should create connectivity scenario", () => {
      const scenario = (benchmark as any).createConnectivityScenario();
      
      expect(scenario.name).toBe("connectivity_protection");
      expect(scenario.episodes).toHaveLength(2);
      
      const isolated = scenario.episodes.find((e: EpisodeSummary) => e.episodeId.includes("isolated"));
      const networked = scenario.episodes.find((e: EpisodeSummary) => e.episodeId.includes("networked"));
      
      expect(isolated?.conceptRelations.size).toBe(0);
      expect(networked?.conceptRelations.size).toBeGreaterThan(1);
    });
    
    it("should create prediction error scenario", () => {
      const scenario = (benchmark as any).createPredictionErrorScenario();
      
      expect(scenario.name).toBe("prediction_error_priority");
      expect(scenario.episodes).toHaveLength(2);
    });
    
    it("should create time decay scenario", () => {
      const scenario = (benchmark as any).createTimeDecayScenario();
      
      expect(scenario.name).toBe("time_decay_cascade");
      expect(scenario.episodes).toHaveLength(3);
      
      // Check timestamps are ordered
      const timestamps = scenario.episodes.map((e: EpisodeSummary) => e.timestamp);
      expect(timestamps[0]).toBeGreaterThan(timestamps[1]);
      expect(timestamps[1]).toBeGreaterThan(timestamps[2]);
    });
  });
  
  describe("benchmark execution", () => {
    it("should run rehearsal scenario", () => {
      const scenario = (benchmark as any).createRehearsalScenario();
      const result = (benchmark as any).runScenario(scenario);
      
      expect(result.scenario).toBe("rehearsal_vs_confidence");
      expect(result.confidenceStrategy).toBeDefined();
      expect(result.retentionStrategy).toBeDefined();
      expect(["confidence", "retention", "tie"]).toContain(result.winner);
      expect(result.improvement).toBeGreaterThan(0);
    });
    
    it("should run connectivity scenario", () => {
      const scenario = (benchmark as any).createConnectivityScenario();
      const result = (benchmark as any).runScenario(scenario);
      
      expect(result.scenario).toBe("connectivity_protection");
    });
    
    it("should run prediction error scenario", () => {
      const scenario = (benchmark as any).createPredictionErrorScenario();
      const result = (benchmark as any).runScenario(scenario);
      
      expect(result.scenario).toBe("prediction_error_priority");
    });
  });
  
  describe("reporting", () => {
    it("should generate falsification report", () => {
      // Run all to populate results
      (benchmark as any).results = [
        { 
          scenario: "test1", 
          winner: "retention", 
          improvement: 1.2,
          confidenceStrategy: { selected: [], score: 0.5, precision: 0.8 },
          retentionStrategy: { selected: [], score: 0.6, precision: 0.9 }
        },
        { 
          scenario: "test2", 
          winner: "retention", 
          improvement: 1.1,
          confidenceStrategy: { selected: [], score: 0.4, precision: 0.7 },
          retentionStrategy: { selected: [], score: 0.5, precision: 0.8 }
        }
      ];
      
      const report = (benchmark as any).generateReport();
      
      expect(report.summary.retentionWins).toBe(2);
      expect(report.summary.confidenceWins).toBe(0);
      expect(report.summary.avgImprovement).toBeGreaterThan(1.0);
      expect(report.falsification.falsified).toBe(false);
    });
    
    it("should detect falsification conditions", () => {
      const falsifiedResult = (benchmark as any).isFalsified(
        { retention: 0, confidence: 2, tie: 0 },
        0.9
      );
      
      expect(falsifiedResult.falsified).toBe(true);
      expect(falsifiedResult.reason).toContain("HYPOTHESIS FALSIFIED");
    });
    
    it("should pass when retention wins", () => {
      const passResult = (benchmark as any).isFalsified(
        { retention: 3, confidence: 1, tie: 0 },
        1.2
      );
      
      expect(passResult.falsified).toBe(false);
      expect(passResult.reason).toContain("SUPPORTED");
    });
  });
  
  describe("full benchmark run", () => {
    it("should run all scenarios", () => {
      const report = benchmark.runAll();
      
      expect(report.results).toHaveLength(4);
      expect(report.summary.totalScenarios).toBe(4);
      expect(report.falsification).toBeDefined();
      
      // Log results for visibility
      console.log("\nEpisode Retention Benchmark Results:");
      console.log(`Retention Wins: ${report.summary.retentionWins}/${report.summary.totalScenarios}`);
      console.log(`Avg Improvement: ${report.summary.avgImprovement.toFixed(2)}x`);
      console.log(`Falsified: ${report.falsification.falsified ? "YES" : "NO"}`);
    });
  });
});
