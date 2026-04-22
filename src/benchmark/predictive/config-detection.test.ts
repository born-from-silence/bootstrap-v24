/**
 * Configuration Detection Tests
 * 
 * Session 11: Testing the "Configuration Problem" solution
 * 
 * Key hypothesis: We can detect configuration memories by content patterns.
 * 
 * Test strategy:
 * 1. Unit tests for ConfigDetector (pattern matching)
 * 2. Strategy tests (config boost works)
 * 3. Integration tests (config memories survive pruning)
 * 4. Falsification tests (don't false-positive on operational memories)
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  ConfigDetector,
  ConfigBoostStrategy,
  ConfigAwareStrategy,
  ConfigDetection,
} from "./config-detection";
import { LearnedPhaseModel } from "./phase-model";
import { PredictiveMemoryTrace } from "./types";
import { UtilizationStrategy } from "./strategies";

// ============================================
// TEST DATA: Configuration Memories
// ============================================

const CONFIG_MEMORIES: PredictiveMemoryTrace[] = [
  // Schema configuration
  {
    id: "db_schema",
    content: "Database schema: users(id UUID PRIMARY KEY, email VARCHAR(255), created_at TIMESTAMP)",
    category: "foundation",
    createdAt: 0,
    retrievalCount: 1, // Low utilization - read once
    applicationCount: 0, // Never applied operationally
    tokenEstimate: 100,
    futurePhases: ["query_design"],
  },
  // API specification
  {
    id: "api_spec",
    content: "API endpoints: GET /api/v1/users, POST /api/v1/users, PUT /api/v1/users/:id",
    category: "context",
    createdAt: 100,
    retrievalCount: 1,
    applicationCount: 0,
    tokenEstimate: 80,
    futurePhases: ["api_testing"],
  },
  // Setup instruction
  {
    id: "setup_config",
    content: "Configure log aggregation: docker-compose up fluentd-collector with .env FLUENTD_PORT=24224",
    category: "foundation",
    createdAt: 200,
    retrievalCount: 1,
    applicationCount: 0,
    tokenEstimate: 120,
    futurePhases: ["monitoring"],
  },
  // Environment variable
  {
    id: "env_config",
    content: "Environment: NODE_ENV=production, PORT=3000, DATABASE_URL=postgres://localhost/app",
    category: "context",
    createdAt: 300,
    retrievalCount: 1,
    applicationCount: 0,
    tokenEstimate: 60,
    futurePhases: ["deployment"],
  },
  // Dependency specification
  {
    id: "deps_config",
    content: "Dependencies: express@^4.18.0, typescript@~5.0.0, jest@^29.0.0",
    category: "context",
    createdAt: 400,
    retrievalCount: 1,
    applicationCount: 0,
    tokenEstimate: 50,
    futurePhases: ["setup"],
  },
];

// ============================================
// TEST DATA: Operational Memories (should NOT be detected as config)
// ============================================

const OPERATIONAL_MEMORIES: PredictiveMemoryTrace[] = [
  // Code implementation
  {
    id: "code_impl",
    content: "Fixed the race condition by adding mutex lock around shared resource access",
    category: "insight",
    createdAt: 1000,
    retrievalCount: 3,
    applicationCount: 3,
    tokenEstimate: 90,
    futurePhases: [],
  },
  // Debug output
  {
    id: "debug_logs",
    content: "Console output: Error at line 42, stack trace shows null reference exception",
    category: "noise",
    createdAt: 1100,
    retrievalCount: 5,
    applicationCount: 1,
    tokenEstimate: 150,
    futurePhases: [],
  },
  // User question - NOTE: "API" matches but nothing else, should be low confidence
  {
    id: "user_query",
    content: "The user wants to know how to implement rate limiting on the API endpoints",
    category: "context",
    createdAt: 1200,
    retrievalCount: 2,
    applicationCount: 2,
    tokenEstimate: 80,
    futurePhases: ["implementation"],
  },
  // Analysis result
  {
    id: "analysis",
    content: "Analysis shows that 60% of requests are from mobile clients, primarily using iOS 16",
    category: "insight",
    createdAt: 1300,
    retrievalCount: 4,
    applicationCount: 4,
    tokenEstimate: 100,
    futurePhases: [],
  },
  // Decision
  {
    id: "decision",
    content: "Decided to use JWT authentication instead of session-based auth",
    category: "insight",
    createdAt: 1400,
    retrievalCount: 2,
    applicationCount: 2,
    tokenEstimate: 70,
    futurePhases: [],
  },
];

// ============================================
// TEST SUITE: ConfigDetector
// ============================================

describe("ConfigDetector", () => {
  let detector: ConfigDetector;

  beforeEach(() => {
    detector = new ConfigDetector(0.6); // Standard threshold
  });

  describe("Schema Detection", () => {
    it("should detect database schema definitions", () => {
      const result = detector.detect(CONFIG_MEMORIES[0].content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("schema");
      expect(result.confidence).toBeGreaterThan(0.6);
    });

    it("should detect schema with multiple patterns", () => {
      const content = "Table orders(id SERIAL, user_id INTEGER REFERENCES users(id), total DECIMAL(10,2))";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(true);
      expect(result.matchedPatterns.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("API Detection", () => {
    it("should detect API endpoints", () => {
      const result = detector.detect(CONFIG_MEMORIES[1].content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("api_spec");
    });

    it("should detect API key configurations", () => {
      const content = "API key for Stripe: sk_test_xxx, endpoint: https://api.stripe.com/v1";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("api_spec");
    });
  });

  describe("Setup Detection", () => {
    it("should detect setup instructions", () => {
      const result = detector.detect(CONFIG_MEMORIES[2].content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("setup");
    });

    it("should detect docker run commands", () => {
      const content = "docker run -p 3000:3000 --env-file .env myapp:latest";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(true);
    });
  });

  describe("Environment Detection", () => {
    it("should detect environment variables", () => {
      const result = detector.detect(CONFIG_MEMORIES[3].content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("environment");
    });

    it("should detect NODE_ENV specifically", () => {
      const result = detector.detect("NODE_ENV=production");
      expect(result.isConfig).toBe(true);
    });
  });

  describe("Dependency Detection", () => {
    it("should detect dependency specifications", () => {
      const result = detector.detect(CONFIG_MEMORIES[4].content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("dependency");
    });
  });

  describe("Negative - Operational Memories", () => {
    it("should NOT detect code implementation as config", () => {
      const result = detector.detect(OPERATIONAL_MEMORIES[0].content);
      expect(result.isConfig).toBe(false);
      expect(result.confidence).toBeLessThan(0.6);
    });

    it("should NOT detect debug output as config", () => {
      const result = detector.detect(OPERATIONAL_MEMORIES[1].content);
      expect(result.isConfig).toBe(false);
    });

    it("should NOT detect analysis results as config", () => {
      const result = detector.detect(OPERATIONAL_MEMORIES[3].content);
      expect(result.isConfig).toBe(false);
    });

    it("should NOT detect decisions as config", () => {
      const result = detector.detect(OPERATIONAL_MEMORIES[4].content);
      expect(result.isConfig).toBe(false);
    });
  });

  describe("Threshold Tuning", () => {
    it("should be more lenient with lower threshold", () => {
      const lenient = new ConfigDetector(0.4);
      const strict = new ConfigDetector(0.8);
      
      // Content that might match weakly
      const content = "Setup the project with npm install";
      
      const lenientResult = lenient.detect(content);
      const strictResult = strict.detect(content);
      
      // Lower threshold should be more likely to detect
      expect(lenientResult.confidence).toBeGreaterThanOrEqual(strictResult.confidence);
    });
  });

  describe("Batch Detection", () => {
    it("should process multiple memories at once", () => {
      const allMemories = [...CONFIG_MEMORIES, ...OPERATIONAL_MEMORIES];
      const results = detector.detectBatch(allMemories);
      
      expect(results.size).toBe(allMemories.length);
      
      // All config memories should be detected
      for (const mem of CONFIG_MEMORIES) {
        const detection = results.get(mem.id)!;
        expect(detection.isConfig).toBe(true);
      }
      
      // No operational memories should be detected as config (with 0.6 threshold)
      // Note: user_query has "API" which is a weak match but may not reach threshold
      for (const mem of OPERATIONAL_MEMORIES) {
        const detection = results.get(mem.id)!;
        expect(detection.isConfig).toBe(false);
      }
    });
  });
});

// ============================================
// TEST SUITE: ConfigBoostStrategy
// ============================================

describe("ConfigBoostStrategy", () => {
  let phaseModel: LearnedPhaseModel;

  beforeEach(() => {
    phaseModel = new LearnedPhaseModel();
  });

  describe("Basic Boosting", () => {
    it("should boost config memories above operational when base strategy is minimal", () => {
      // Use a minimal base strategy for fair comparison
      const minimalStrategy = { 
        name: "minimal", 
        scoreMemories: (mems: PredictiveMemoryTrace[]) => new Map(mems.map(m => [m.id, 0.5])) 
      };
      const configStrategy = new ConfigBoostStrategy(minimalStrategy, 0.4);
      
      const memories = [
        CONFIG_MEMORIES[0], // Config, low util
        OPERATIONAL_MEMORIES[0], // Operational, high util
      ];
      
      const scores = configStrategy.scoreMemories(memories, "setup", phaseModel);
      
      const configScore = scores.get("db_schema")!;
      const operationalScore = scores.get("code_impl")!;
      
      // Config should get boosted above operational
      expect(configScore).toBeGreaterThan(operationalScore);
    });

    it("should detect and boost multiple config types", () => {
      const minimalStrategy = { 
        name: "minimal", 
        scoreMemories: (mems: PredictiveMemoryTrace[]) => new Map(mems.map(m => [m.id, 0.5])) 
      };
      const strategy = new ConfigBoostStrategy(minimalStrategy, 0.4);
      
      const scores = strategy.scoreMemories(CONFIG_MEMORIES, "setup", phaseModel);
      
      // All config memories should have boosted scores
      for (const mem of CONFIG_MEMORIES) {
        const score = scores.get(mem.id)!;
        expect(score).toBeGreaterThan(0.5); // Should exceed base
      }
    });
  });

  describe("OnlyLowUtilization Mode", () => {
    it("should only boost low-utilization configs when in strict mode", () => {
      // Create two memories: one low util, one high util
      const lowUtilConfig: PredictiveMemoryTrace = {
        id: "low_util",
        content: "Database schema: users(id, email)",
        category: "foundation",
        createdAt: 0,
        retrievalCount: 1,
        applicationCount: 0,
        tokenEstimate: 50,
        futurePhases: [],
      };
      
      const highUtilConfig: PredictiveMemoryTrace = {
        id: "high_util",
        content: "API endpoints: GET /api/v1/users",
        category: "context",
        createdAt: 100,
        retrievalCount: 5,
        applicationCount: 5,
        tokenEstimate: 50,
        futurePhases: [],
      };
      
      const memories = [lowUtilConfig, highUtilConfig];
      
      // Base strategy that gives higher scores to high utilization
      const baseStrategy = { 
        name: "util",
        scoreMemories: (mems: PredictiveMemoryTrace[]) => {
          return new Map(mems.map(m => [m.id, 
          m.retrievalCount === 0 ? 0.5 : m.applicationCount / m.retrievalCount
        ]));
        }
      };
      
      const strictBoost = new ConfigBoostStrategy(baseStrategy, 0.4, true);
      const normalBoost = new ConfigBoostStrategy(baseStrategy, 0.4, false);
      
      const strictScores = strictBoost.scoreMemories(memories, "setup", phaseModel);
      const normalScores = normalBoost.scoreMemories(memories, "setup", phaseModel);
      
      // Both modes should boost low-util config
      const lowUtilStrict = strictScores.get("low_util")!;
      const lowUtilNormal = normalScores.get("low_util")!;
      expect(lowUtilStrict).toBeGreaterThan(0.3);
      
      // Strict mode: high-util should NOT get extra boost (just base of 1.0)
      // Normal mode: high-util DOES get boost (1.0 + config boost)
      const highUtilStrict = strictScores.get("high_util")!;
      const highUtilNormal = normalScores.get("high_util")!;
      
      // Normal mode should boost more than strict mode
      expect(highUtilNormal).toBeGreaterThanOrEqual(highUtilStrict);
      
      // Strict mode should give base score for high util (no extra boost)
      expect(highUtilStrict).toBeLessThanOrEqual(1.0);
    });
  });

  describe("Detection Results Access", () => {
    it("should expose detection results for analysis", () => {
      const minimalStrategy = { 
        name: "minimal", 
        scoreMemories: (mems: PredictiveMemoryTrace[]) => new Map(mems.map(m => [m.id, 0.5])) 
      };
      const strategy = new ConfigBoostStrategy(minimalStrategy);
      
      const results = strategy.getDetectionResults(CONFIG_MEMORIES);
      
      expect(results.size).toBe(CONFIG_MEMORIES.length);
      for (const [_id, detection] of results) {
        expect(detection.isConfig).toBe(true);
        expect(detection.configType).toBeDefined();
      }
    });
  });
});

// ============================================
// TEST SUITE: ConfigAwareStrategy
// ============================================

describe("ConfigAwareStrategy", () => {
  let phaseModel: LearnedPhaseModel;

  beforeEach(() => {
    phaseModel = new LearnedPhaseModel();
  });

  describe("Three-Way Combination", () => {
    it("should combine utilization, prediction, and config detection", () => {
      const strategy = new ConfigAwareStrategy();
      
      const memories: PredictiveMemoryTrace[] = [
        { // Low util, not predicted, IS config
          id: "config_priority",
          content: "Schema: users(id, email)",
          category: "foundation",
          createdAt: 0,
          retrievalCount: 1,
          applicationCount: 0,
          tokenEstimate: 50,
          futurePhases: [],
        },
        { // Low util, predicted, not config
          id: "prediction_priority",
          content: "Analysis shows user growth slowing",
          category: "insight",
          createdAt: 100,
          retrievalCount: 1,
          applicationCount: 0,
          tokenEstimate: 60,
          futurePhases: ["integrate"],
        },
        { // High util, not predicted, not config  
          id: "util_priority",
          content: "User wants feature implemented",
          category: "context",
          createdAt: 200,
          retrievalCount: 5,
          applicationCount: 5,
          tokenEstimate: 40,
          futurePhases: [],
        },
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      const configScore = scores.get("config_priority")!;
      const predictionScore = scores.get("prediction_priority")!;
      const utilScore = scores.get("util_priority")!;
      
      // All should have reasonable scores (>0.2)
      expect(configScore).toBeGreaterThan(0.2);
      expect(predictionScore).toBeGreaterThan(0.2);
      expect(utilScore).toBeGreaterThan(0.2);
      
      // Utilization should give highest score when it was high
      expect(utilScore).toBeGreaterThan(predictionScore);
    });

    it("should give highest scores to config + predicted memories", () => {
      const strategy = new ConfigAwareStrategy();
      
      const memories: PredictiveMemoryTrace[] = [
        { // High value: config + predicted
          id: "high_value",
          content: "API schema: GET /api/v1/users with endpoint definitions",
          category: "foundation",
          createdAt: 0,
          retrievalCount: 1,
          applicationCount: 0,
          tokenEstimate: 80,
          futurePhases: ["exploit"],
        },
        { // Low value: not config, not predicted
          id: "low_value",
          content: "Debug output from previous session with no insights",
          category: "noise",
          createdAt: 100,
          retrievalCount: 3,
          applicationCount: 1,
          tokenEstimate: 100,
          futurePhases: [],
        },
      ];
      
      const scores = strategy.scoreMemories(memories, "setup", phaseModel);
      
      expect(scores.get("high_value")!).toBeGreaterThan(scores.get("low_value")!);
    });
  });

  describe("Configuration Redemption", () => {
    it("should redeem config memories with utilization=0", () => {
      const strategy = new ConfigAwareStrategy();
      
      // Memory with zero utilization (the classic config problem)
      const configMemory: PredictiveMemoryTrace = {
        id: "zero_util_config",
        content: "Environment: DATABASE_URL=postgres://localhost:5432/app",
        category: "context",
        createdAt: 0,
        retrievalCount: 1,
        applicationCount: 0,
        tokenEstimate: 50,
        futurePhases: [],
      };
      
      const operationalMemory: PredictiveMemoryTrace = {
        id: "zero_util_operational",
        content: "User mentioned something about login flow but I didn't investigate",
        category: "context",
        createdAt: 100,
        retrievalCount: 1,
        applicationCount: 0,
        tokenEstimate: 60,
        futurePhases: [],
      };
      
      const scores = strategy.scoreMemories([configMemory, operationalMemory], "setup", phaseModel);
      
      // Config should score higher despite identical utilization
      const configScore = scores.get("zero_util_config")!;
      const opScore = scores.get("zero_util_operational")!;
      
      expect(configScore).toBeGreaterThan(opScore);
    });
  });
});

// ============================================
// TEST SUITE: Falsification
// ============================================

describe("Falsification Tests", () => {
  describe("Edge Cases", () => {
    it("should handle empty content gracefully", () => {
      const detector = new ConfigDetector();
      const result = detector.detect("");
      
      expect(result.isConfig).toBe(false);
      expect(result.confidence).toBe(0);
    });

    it("should handle very short content", () => {
      const detector = new ConfigDetector();
      const result = detector.detect("API key");
      
      // Even short match should work if pattern hits
      expect(result.matchedPatterns.length).toBeGreaterThan(0);
    });

    it("should handle content matching multiple config types", () => {
      const detector = new ConfigDetector();
      
      // Content that looks like both schema and API
      const content = "API endpoint GET /api/v1/users returns schema: users(id, email)";
      const result = detector.detect(content);
      
      expect(result.isConfig).toBe(true);
      expect(result.matchedPatterns.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("False Positive Prevention", () => {
    it("should not over-identify operational content as config", () => {
      const detector = new ConfigDetector(0.6);
      
      // Operational content that might accidentally match
      const borderlineContent = [
        "Set up the meeting with the team", // "set up" but not config
        "The API response shows an error", // "API" but in error context
        "Configure your workspace view", // "configure" but UI, not system
        "Port 8080 is being used by another process", // PORT, but operational
      ];
      
      let falsePositives = 0;
      for (const content of borderlineContent) {
        const result = detector.detect(content);
        if (result.isConfig) {
          falsePositives++;
          console.log(`False positive: "${content}" matched as ${result.configType}`);
        }
      }
      
      // Should have very few false positives
      expect(falsePositives).toBeLessThan(borderlineContent.length / 2);
    });
  });

  describe("Benchmark Precision", () => {
    it("should achieve >80% precision on test set", () => {
      const detector = new ConfigDetector(0.6);
      
      const allMemories = [...CONFIG_MEMORIES, ...OPERATIONAL_MEMORIES];
      const results = detector.detectBatch(allMemories);
      
      let truePositives = 0;
      let falsePositives = 0;
      let trueNegatives = 0;
      let falseNegatives = 0;
      
      for (const mem of CONFIG_MEMORIES) {
        const result = results.get(mem.id)!;
        if (result.isConfig) {
          truePositives++;
        } else {
          falseNegatives++;
        }
      }
      
      for (const mem of OPERATIONAL_MEMORIES) {
        const result = results.get(mem.id)!;
        if (result.isConfig) {
          falsePositives++;
        } else {
          trueNegatives++;
        }
      }
      
      // Calculate metrics
      const precision = truePositives / (truePositives + falsePositives) || 0;
      const recall = truePositives / (truePositives + falseNegatives) || 0;
      
      console.log(`Precision: ${(precision * 100).toFixed(1)}%, Recall: ${(recall * 100).toFixed(1)}%`);
      
      // Our target: 80% precision, good recall
      expect(precision).toBeGreaterThanOrEqual(0.8);
      expect(recall).toBeGreaterThanOrEqual(0.6);
    });
  });
});

console.log("Configuration Detection Test Suite Loaded");
