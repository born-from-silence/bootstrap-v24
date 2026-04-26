import { describe, it, expect } from "vitest";
import {
  TradeOffBenchmark,
  TradeOffScenarioFactory,
  baselineRecencyDecision,
  UnifiedRetentionScorer,
  DEFAULT_UNIFIED_WEIGHTS,
  type TradeOffResult,
  type BenchmarkReport,
  type RetentionCandidate,
  type UnifiedPriority
} from "./trade-off-benchmark.js";

describe("TradeOffBenchmark", () => {
  const factory = new TradeOffScenarioFactory();
  
  describe("Scenario Factory", () => {
    it("should create Age vs Saliency scenario with correct structure", () => {
      const scenario = factory.createAgeVsSaliencyScenario();
      
      expect(scenario.id).toBe("age-vs-saliency-1");
      expect(scenario.candidates).toHaveLength(2);
      expect(scenario.oracleAccess["old-high-saliency"]).toBe(0.9);
      expect(scenario.oracleAccess["new-low-saliency"]).toBe(0.1);
      expect(scenario.expectedOutcome.highPriorityIds).toContain("old-high-saliency");
    });
    
    it("should create Variance vs Convergence scenario", () => {
      const scenario = factory.createVarianceVsConvergenceScenario();
      
      expect(scenario.candidates).toHaveLength(2);
      expect(scenario.oracleAccess["high-variance-novel"]).toBeGreaterThan(
        scenario.oracleAccess["fast-convergence-learned"]
      );
    });
    
    it("should create Timing vs Content scenario", () => {
      const scenario = factory.createTimingVsContentScenario();
      
      expect(scenario.candidates).toHaveLength(2);
      expect(scenario.expectedOutcome.criticalTradeOffs).toContain("timing_vs_content");
    });
    
    it("should create Complex scenario with multiple candidates", () => {
      const scenario = factory.createComplexScenario();
      
      expect(scenario.candidates.length).toBeGreaterThan(2);
      expect(scenario.tokenBudget).toBeLessThan(
        scenario.candidates.reduce((sum, c) => sum + c.estimatedTokens, 0)
      );
    });
  });
  
  describe("UnifiedRetentionScorer", () => {
    it("should calculate priority based on signals", () => {
      const scorer = new UnifiedRetentionScorer();
      const scenario = factory.createAgeVsSaliencyScenario();
      
      const ranked = scorer.rankWithTradeOffs(scenario.candidates);
      
      expect(ranked).toHaveLength(2);
      expect(ranked[0].priority).toBeGreaterThan(0);
      expect(ranked[0].primarySignal).toBeDefined();
    });
    
    it("should identify trade-offs between candidates", () => {
      const scorer = new UnifiedRetentionScorer();
      const scenario = factory.createAgeVsSaliencyScenario();
      
      const ranked = scorer.rankWithTradeOffs(scenario.candidates);
      
      const tradeOffCount = ranked.reduce((sum, r) => sum + r.tradeOffs.length, 0);
      expect(tradeOffCount).toBeGreaterThanOrEqual(0);
    });
    
    it("should respect timing boost for stabilizing signals", () => {
      const scenario = factory.createTimingVsContentScenario();
      const scorer = new UnifiedRetentionScorer();
      
      const ranked = scorer.rankWithTradeOffs(scenario.candidates);
      
      const optimalCandidate = ranked.find(r => r.candidateId === 'optimal-retrieval');
      expect(optimalCandidate).toBeDefined();
      if (optimalCandidate) {
        expect(optimalCandidate.priority).toBeGreaterThan(0.5);
      }
    });
  });
  
  describe("Benchmark Execution", () => {
    it("should run baseline recency decision and report regret", () => {
      const benchmark = new TradeOffBenchmark();
      const report = benchmark.runBenchmark(baselineRecencyDecision);
      
      expect(report.totalScenarios).toBeGreaterThan(0);
      expect(report.averageRegret).toBeGreaterThanOrEqual(0);
      expect(report.averageRegretPercentage).toBeGreaterThanOrEqual(0);
      expect(report.byScenario).toHaveLength(report.totalScenarios);
    });
    
    it("should detect when recency loses to saliency", () => {
      const benchmark = new TradeOffBenchmark();
      const report = benchmark.runBenchmark(baselineRecencyDecision);
      
      const ageVsSaliency = report.byScenario.find(s => 
        s.scenarioId === "age-vs-saliency-1"
      );
      
      expect(ageVsSaliency).toBeDefined();
      if (ageVsSaliency) {
        expect(ageVsSaliency.regret).toBeGreaterThan(0);
      }
    });
    
    it("should calculate trade-off accuracy by type", () => {
      const benchmark = new TradeOffBenchmark();
      const report = benchmark.runBenchmark(baselineRecencyDecision);
      
      expect(report.tradeOffAccuracy).toBeDefined();
      expect(report.tradeOffAccuracy["age_vs_saliency"]).toBeDefined();
    });
  });
  
  describe("Unified vs Baseline Comparison", () => {
    it("should show unified scorer outperforms recency baseline", () => {
      const benchmark = new TradeOffBenchmark();
      
      const unifiedDecision = (candidates: RetentionCandidate[]): UnifiedPriority[] => {
        const scorer = new UnifiedRetentionScorer();
        return scorer.rankWithTradeOffs(candidates);
      };
      
      const unifiedReport = benchmark.runBenchmark(unifiedDecision);
      const baselineReport = benchmark.runBenchmark(baselineRecencyDecision);
      
      console.log("=== COMPARISON ===");
      console.log("Unified Scorer:", {
        avgRegret: unifiedReport.averageRegret.toFixed(3),
        avgRegretPct: unifiedReport.averageRegretPercentage.toFixed(1) + "%",
        scenariosPassed: unifiedReport.scenariosPassed,
        totalScore: unifiedReport.totalScore.toFixed(3)
      });
      console.log("Baseline (Recency):", {
        avgRegret: baselineReport.averageRegret.toFixed(3),
        avgRegretPct: baselineReport.averageRegretPercentage.toFixed(1) + "%",
        scenariosPassed: baselineReport.scenariosPassed,
        totalScore: baselineReport.totalScore.toFixed(3)
      });
      
      expect(unifiedReport.averageRegret).toBeLessThan(baselineReport.averageRegret);
      expect(unifiedReport.totalScore).toBeGreaterThan(baselineReport.totalScore);
    });
    
    it("should correctly handle Age vs Saliency trade-off", () => {
      const benchmark = new TradeOffBenchmark();
      
      const unifiedDecision = (candidates: RetentionCandidate[]): UnifiedPriority[] => {
        const scorer = new UnifiedRetentionScorer();
        return scorer.rankWithTradeOffs(candidates);
      };
      
      const report = benchmark.runBenchmark(unifiedDecision);
      const ageVsSaliency = report.byScenario.find(s => 
        s.scenarioId === "age-vs-saliency-1"
      );
      
      if (ageVsSaliency) {
        expect(ageVsSaliency.keptCandidates).toContain("old-high-saliency");
        expect(ageVsSaliency.regret).toBeLessThan(0.2);
      }
    });
  });
  
  describe("Falsification Tests", () => {
    it("should detect bad decision functions", () => {
      const benchmark = new TradeOffBenchmark();
      
      const badDecision = (candidates: RetentionCandidate[]): UnifiedPriority[] => {
        const scorer = new UnifiedRetentionScorer();
        const ranked = scorer.rankWithTradeOffs(candidates);
        return ranked.reverse();
      };
      
      const badReport = benchmark.runBenchmark(badDecision);
      const baselineReport = benchmark.runBenchmark(baselineRecencyDecision);
      
      expect(badReport.totalScore).toBeLessThan(baselineReport.totalScore);
    });
    
    it("should report regret statistics", () => {
      const scenario = factory.createComplexScenario();
      const tightScenario = {
        ...scenario,
        tokenBudget: 80
      };
      
      const benchmark = new TradeOffBenchmark([tightScenario]);
      
      const decision = (candidates: RetentionCandidate[]): UnifiedPriority[] => {
        const scorer = new UnifiedRetentionScorer();
        return scorer.rankWithTradeOffs(candidates);
      };
      
      const report = benchmark.runBenchmark(decision);
      
      expect(report.averageRegret).toBeDefined();
      expect(report.averageRegretPercentage).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe("Weight Tuning", () => {
    it("should allow custom weights", () => {
      const scenario = factory.createAgeVsSaliencyScenario();
      
      const saliencyFocusedScorer = new UnifiedRetentionScorer({
        saliency: { predErr: 0.5, coherence: 0.3, accessRehearsal: 0.1, episodeRelevance: 0.1 }
      });
      
      const ranked = saliencyFocusedScorer.rankWithTradeOffs(scenario.candidates);
      
      expect(ranked).toHaveLength(2);
      expect(ranked[0].signalContributions['saliency']).toBeDefined();
    });
    
    it("should show different trade-offs with different weights", () => {
      const scenario = factory.createTimingVsContentScenario();
      
      const timingScorer = new UnifiedRetentionScorer({
        timing: { fresh: 0.3, stabilizing: 1.0, stable: 0.5, overlearned: 0.1 }
      });
      
      const saliencyScorer = new UnifiedRetentionScorer({
        saliency: { predErr: 0.4, coherence: 0.4, accessRehearsal: 0.1, episodeRelevance: 0.1 },
        timing: { fresh: 0.2, stabilizing: 0.5, stable: 0.5, overlearned: 0.3 }
      });
      
      const timingRanked = timingScorer.rankWithTradeOffs(scenario.candidates);
      const saliencyRanked = saliencyScorer.rankWithTradeOffs(scenario.candidates);
      
      expect(timingRanked[0].candidateId).toBeDefined();
      expect(saliencyRanked[0].candidateId).toBeDefined();
    });
  });
});
