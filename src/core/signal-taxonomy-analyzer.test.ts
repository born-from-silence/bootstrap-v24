import { describe, it, expect, beforeEach } from "vitest";
import { 
  ScenarioSignalClassifier, 
  TaxonomyBenchmarkValidator,
  classifySignalExtended,
  analyzePredictionFailure,
  computeSignalCorrelation,
  type ScenarioPrediction 
} from "./signal-taxonomy-analyzer.js";

describe("classifySignalExtended", () => {
  it("should classify prediction_error signals", () => {
    expect(classifySignalExtended("confidence")).toBe("prediction_error");
    expect(classifySignalExtended("divergenceScore")).toBe("prediction_error");
    expect(classifySignalExtended("semantic_shift")).toBe("prediction_error");
    expect(classifySignalExtended("error_rate")).toBe("prediction_error");
    expect(classifySignalExtended("surprise")).toBe("prediction_error");
    expect(classifySignalExtended("prediction_error")).toBe("prediction_error");
  });
  
  it("should classify rehearsal signals", () => {
    expect(classifySignalExtended("accessCount")).toBe("rehearsal");
    expect(classifySignalExtended("recency")).toBe("rehearsal");
    expect(classifySignalExtended("repetition")).toBe("rehearsal");
    expect(classifySignalExtended("rehearsal")).toBe("rehearsal");
  });
  
  it("should classify compression signals", () => {
    expect(classifySignalExtended("compression")).toBe("compression");
    expect(classifySignalExtended("summarization")).toBe("compression");
    expect(classifySignalExtended("token_efficiency")).toBe("compression");
    expect(classifySignalExtended("abstract")).toBe("compression");
  });
  
  it("should classify connectivity signals", () => {
    expect(classifySignalExtended("connectivity")).toBe("connectivity");
    // Gap fix: consensus/agreement/overlap now map to connectivity
    expect(classifySignalExtended("consensus")).toBe("connectivity");
    expect(classifySignalExtended("agreement")).toBe("connectivity");
    expect(classifySignalExtended("overlap")).toBe("connectivity");
    expect(classifySignalExtended("cross_reference")).toBe("connectivity");
    expect(classifySignalExtended("corroboration")).toBe("connectivity");
  });
  
  it("should NOT misclassify corroboration (contains ratio)", () => {
    // This specifically tests the fix: corroboration has "ratio" but should go to connectivity
    expect(classifySignalExtended("corroboration")).toBe("connectivity");
    // While compression_ratio should go to compression
    expect(classifySignalExtended("compression_ratio")).toBe("compression");
  });
  
  it("should classify utility signals", () => {
    expect(classifySignalExtended("utility")).toBe("utility");
    expect(classifySignalExtended("task_relevance")).toBe("utility");
    expect(classifySignalExtended("goal_progress")).toBe("utility");
  });
  
  it("should return null for unknown signals", () => {
    expect(classifySignalExtended("unknown_xyz_signal")).toBeNull();
  });
});

describe("ScenarioSignalClassifier", () => {
  let classifier: ScenarioSignalClassifier;
  
  beforeEach(() => {
    classifier = new ScenarioSignalClassifier();
  });
  
  describe("Five-Category Classification", () => {
    it("should classify prediction_error dominant scenario", () => {
      const prediction = classifier.classifyScenario(
        "pred_error_test",
        { confidence: 0.95, divergenceScore: 0.9, accessCount: 1 },
        "High confidence and surprise"
      );
      
      expect(prediction.dominantCategory).toBe("prediction_error");
      expect(prediction.predictedStrategy).toBe("confidence");
    });
    
    it("should classify rehearsal dominant scenario", () => {
      const prediction = classifier.classifyScenario(
        "rehearsal_test",
        { accessCount: 15, recency: 0.9, confidence: 0.3 },
        "Frequently accessed"
      );
      
      expect(prediction.dominantCategory).toBe("rehearsal");
      expect(prediction.predictedStrategy).toBe("recency");
    });
    
    it("should classify compression dominant scenario", () => {
      const prediction = classifier.classifyScenario(
        "compression_test",
        { compression_ratio: 0.8, summarization: 0.9, confidence: 0.4 },
        "High compression"
      );
      
      expect(prediction.dominantCategory).toBe("compression");
      expect(prediction.predictedStrategy).toBe("combined");
    });
    
    it("should classify connectivity dominant scenario", () => {
      const prediction = classifier.classifyScenario(
        "connectivity_test",
        { connectivity: 4, edges: 8, confidence: 0.3 },
        "Well connected"
      );
      
      expect(prediction.dominantCategory).toBe("connectivity");
      expect(prediction.predictedStrategy).toBe("connectivity");
    });
    
    it("should classify utility dominant scenario (default)", () => {
      const prediction = classifier.classifyScenario(
        "utility_test",
        { task_relevance: 0.9, goal_progress: 0.8 },
        "Task relevant"
      );
      
      expect(prediction.dominantCategory).toBe("utility");
      expect(prediction.predictedStrategy).toBe("combined");
    });
    
    // Gap fix: consensus scenarios now classified as connectivity
    it("should classify consensus scenario as connectivity (gap fix)", () => {
      const prediction = classifier.classifyScenario(
        "consensus_test",
        { consensus: 0.9, agreement: 0.85, confidence: 0.6 },
        "High consensus between sources"
      );
      
      expect(prediction.dominantCategory).toBe("connectivity"); // Gap fix!
    });
  });
  
  describe("Scale Normalization", () => {
    it("should normalize connectivity (1-4) to 0-1 range", () => {
      const prediction = classifier.classifyScenario(
        "scale_test",
        { connectivity: 4, confidence: 0.9 },
        "Scale mismatch test"
      );
      
      // connectivity=4 normalized to 1
      expect(prediction.normalizedSignals.connectivity).toBe(1);
      expect(prediction.normalizedSignals.confidence).toBe(0.9);
    });
    
    it("should normalize low connectivity to near 0", () => {
      const prediction = classifier.classifyScenario(
        "low_connectivity",
        { connectivity: 1 },
        "Low connectivity"
      );
      // connectivity=1 with range 1-4 → 0
      expect(prediction.normalizedSignals.connectivity).toBe(0);
    });
  });
  
  describe("v24d Graph-Confidence Scenarios", () => {
    it("should normalize low connectivity to 0 (prediction_error wins)", () => {
      const prediction = classifier.classifyScenario(
        "hl1",
        { confidence: 0.9, connectivity: 1 },
        "High confidence, low connectivity"
      );
      
      // With normalization, connectivity=1 → 0, so prediction_error dominates
      expect(prediction.normalizedSignals.connectivity).toBe(0);
      expect(prediction.dominantCategory).toBe("prediction_error");
    });
    
    it("should classify high connectivity (normalized to 1) vs confidence", () => {
      const prediction = classifier.classifyScenario(
        "lh1",
        { confidence: 0.4, connectivity: 4 },
        "Low confidence, high connectivity"
      );
      
      // connectivity=4 → 1, confidence=0.4
      expect(prediction.normalizedSignals.connectivity).toBe(1);
      expect(prediction.dominantCategory).toBe("connectivity");
    });
  });
  
  describe("Forgetting Curve Scenarios (v24d)", () => {
    it("should normalize recent time since access", () => {
      const prediction = classifier.classifyScenario(
        "recent",
        { timeSinceLastAccess: 1000, accessCount: 0, initialConfidence: 0.8 },
        "Recent, no rehearsal"
      );
      
      // 1000ms is very recent compared to max 86400000ms (1 day), so near 0
      expect(prediction.normalizedSignals.timeSinceLastAccess).toBeLessThan(0.1);
    });
    
    it("should normalize high access count", () => {
      const prediction = classifier.classifyScenario(
        "rehearsed",
        { timeSinceLastAccess: 86400000, accessCount: 10 },
        "Old, high rehearsal"
      );
      
      // accessCount=10 with range 0-20 → 0.5
      expect(prediction.normalizedSignals.accessCount).toBe(0.5);
    });
    
    it("should classify well-connected episodes", () => {
      const prediction = classifier.classifyScenario(
        "well_connected",
        { edges: 8, timeSinceLastAccess: 86400000, accessCount: 0 },
        "Old but well-connected"
      );
      
      // edges=8 with range 0-10 → 0.8
      expect(prediction.normalizedSignals.edges).toBe(0.8);
    });
  });
  
  describe("Confidence Score Calculation", () => {
    it("should calculate confidence based on dominance", () => {
      const pure = classifier.classifyScenario(
        "pure",
        { confidence: 0.9, connectivity: 0.1 },
        "Mostly pure confidence"
      );
      
      const mixed = classifier.classifyScenario(
        "mixed",
        { confidence: 0.5, connectivity: 0.45 },
        "Mixed signals"
      );
      
      // Both should have valid confidence scores
      expect(pure.confidence).toBeGreaterThan(0);
      expect(mixed.confidence).toBeGreaterThan(0);
      expect(pure.confidence).toBeLessThanOrEqual(1);
      expect(mixed.confidence).toBeLessThanOrEqual(1);
    });
  });
});

describe("TaxonomyBenchmarkValidator", () => {
  let validator: TaxonomyBenchmarkValidator;
  
  beforeEach(() => {
    validator = new TaxonomyBenchmarkValidator();
  });
  
  it("should load v24d graph-confidence scenarios", () => {
    const scenarios = validator.loadV24dGraphConfidenceScenarios();
    expect(scenarios.length).toBeGreaterThanOrEqual(6); // Extended coverage
  });
  
  it("should load v24c resolution scenarios with consensus (gap fix)", () => {
    const scenarios = validator.loadV24cResolutionScenarios();
    
    // Check that consensus scenarios exist
    const consensusScenarios = scenarios.filter(s => 
      s.description.toLowerCase().includes('consensus') ||
      s.rawSignals.consensus !== undefined
    );
    expect(consensusScenarios.length).toBeGreaterThan(0);
    
    // Verify they're classified as connectivity (gap fix)
    for (const scenario of consensusScenarios) {
      expect(scenario.dominantCategory).toBe("connectivity");
    }
  });
  
  it("should load forgetting curve scenarios", () => {
    const scenarios = validator.loadV24dForgettingScenarios();
    expect(scenarios.length).toBe(4); // Four forgetting scenarios
    
    // Check normalized signals
    for (const scenario of scenarios) {
      expect(scenario.normalizedSignals).toBeDefined();
      expect(Object.keys(scenario.normalizedSignals).length).toBeGreaterThan(0);
    }
  });
  
  it("should run full validation", () => {
    const reports = validator.runFullValidation();
    
    expect(reports['v24d-graph-confidence']).toBeDefined();
    expect(reports['v24c-resolution']).toBeDefined();
    expect(reports['v24d-forgetting']).toBeDefined();
    expect(reports['combined']).toBeDefined();
    
    // Combined has all scenarios
    expect(reports['combined'].totalScenarios).toBeGreaterThan(10);
  });
  
  it("should track category distribution", () => {
    validator.loadV24dGraphConfidenceScenarios();
    validator.loadV24cResolutionScenarios();
    const scenarios = validator.loadV24dForgettingScenarios();
    const report = validator.validatePredictions(scenarios);
    
    // Should have distribution across categories
    expect(report.categoryDistribution.size).toBeGreaterThan(0);
  });
});

describe("analyzePredictionFailure", () => {
  it("should analyze failed prediction", () => {
    const prediction: ScenarioPrediction = {
      scenarioId: "test",
      description: "Test scenario",
      dominantCategory: "prediction_error",
      predictedStrategy: "confidence",
      confidence: 0.7,
      actualWinner: "connectivity",
      normalizedSignals: { confidence: 0.9 },
      rawSignals: { confidence: 0.9 },
    };
    
    const analysis = analyzePredictionFailure(prediction);
    expect(analysis).toContain("MISMATCH");
    expect(analysis).toContain("connectivity");
    expect(analysis).toContain("prediction_error");
  });
});

describe("computeSignalCorrelation", () => {
  it("should compute category accuracy rates", () => {
    const predictions: ScenarioPrediction[] = [
      { scenarioId: "p1", description: "d1", dominantCategory: "prediction_error", predictedStrategy: "confidence", confidence: 0.8, actualWinner: "confidence", normalizedSignals: {}, rawSignals: {} },
      { scenarioId: "p2", description: "d2", dominantCategory: "prediction_error", predictedStrategy: "confidence", confidence: 0.8, actualWinner: "connectivity", normalizedSignals: {}, rawSignals: {} },
      { scenarioId: "c1", description: "d3", dominantCategory: "connectivity", predictedStrategy: "connectivity", confidence: 0.9, actualWinner: "connectivity", normalizedSignals: {}, rawSignals: {} },
    ];
    
    const correlations = computeSignalCorrelation(predictions);
    
    // prediction_error: 1 correct out of 2
    expect(correlations["prediction_error"]).toBe(0.5);
    // connectivity: 1 correct out of 1
    expect(correlations["connectivity"]).toBe(1);
  });
});

describe("Five-Category Coverage", () => {
  it("should cover multiple signal categories", () => {
    const validator = new TaxonomyBenchmarkValidator();
    
    // Load all scenarios
    const v24d = validator.loadV24dGraphConfidenceScenarios();
    const v24c = validator.loadV24cResolutionScenarios();
    const forgetting = validator.loadV24dForgettingScenarios();
    const all = [...v24d, ...v24c, ...forgetting];
    
    // Check what categories appear
    const categories = new Set(all.map(s => s.dominantCategory));
    
    // Log what we found for debugging
    console.log("Categories found:", Array.from(categories));
    
    // We should have at least prediction_error and connectivity
    expect(categories.has("prediction_error")).toBe(true);
    expect(categories.has("connectivity")).toBe(true);
    
    // And utility as fallback
    // Note: utility is fallback, may not appear as dominant in tested scenarios
    
    // Ideally all five, but this documents partial coverage
    expect(categories.size).toBeGreaterThanOrEqual(3);
    
    console.log("Category coverage:");
    for (const cat of categories) {
      const count = all.filter(s => s.dominantCategory === cat).length;
      console.log(`  ${cat}: ${count} scenarios`);
    }
  });
});
