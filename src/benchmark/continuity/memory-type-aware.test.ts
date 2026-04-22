import { describe, it, expect } from "vitest";
import { 
  MemoryTypeDetector,
  TypeAwareProvider,
  createTypeAwareProvider,
  type MemoryType
} from "./memory-type-aware";

describe("MemoryTypeDetector", () => {
  const detector = new MemoryTypeDetector();

  it("should detect config type from keywords", () => {
    const result = detector.detectType("Configuration for log aggregation");
    expect(result.type).toBe("config");
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it("should detect config from schema definition", () => {
    const result = detector.detectType("Database schema definition v2");
    expect(result.type).toBe("config");
  });

  it("should detect config from JSON structure", () => {
    const result = detector.detectType("Setting: {host: localhost, port: 8080}");
    expect(result.type).toBe("config");
  });

  it("should detect ephemeral from debug patterns", () => {
    const result = detector.detectType("Debug output from test run");
    expect(result.type).toBe("ephemeral");
  });

  it("should detect ephemeral from temp patterns", () => {
    const result = detector.detectType("Temp data for debugging");
    expect(result.type).toBe("ephemeral");
  });

  it("should detect reference from documentation", () => {
    const result = detector.detectType("README documentation guide");
    expect(result.type).toBe("reference");
  });

  it("should default to operational for task content", () => {
    const result = detector.detectType("Refactor authentication module");
    expect(result.type).toBe("operational");
  });

  it("should use goal hints for config tasks", () => {
    const result = detector.detectType("Some task", { goal: "configure logging system" });
    expect(result.type).toBe("config");
  });

  it("should use goal hints for debug tasks", () => {
    const result = detector.detectType("Some task", { goal: "debug test failure" });
    expect(result.type).toBe("ephemeral");
  });
});

describe("TypeAwareProvider", () => {
  it("should report correct memory type after registration", () => {
    const provider = createTypeAwareProvider();
    
    provider.registerMemory("mem-1", "Database schema configuration");
    const type = provider.getMemoryType("mem-1");
    
    expect(type).toBe("config");
  });

  it("should auto-detect type on first retrieval", () => {
    const provider = createTypeAwareProvider();
    
    provider.onRetrieval("mem-1", "Log aggregation config setup");
    const type = provider.getMemoryType("mem-1");
    
    expect(type).toBe("config");
    const rate = provider.getUtilizationRate("mem-1");
    expect(rate?.retrievalCount).toBe(1);
  });

  it("should give config base score of 0.7", () => {
    const provider = createTypeAwareProvider();
    
    provider.registerMemory("mem-1", "Configuration data");
    const score = provider.getDecayScore("mem-1");
    
    // Configs have base 0.7
    expect(score).toBeGreaterThanOrEqual(0.7);
  });

  it("should boost config score for referenced configs", () => {
    const provider = createTypeAwareProvider();
    
    provider.registerMemory("cfg-1", "Config for logging");
    
    // Simulate multiple tasks referencing this config
    for (let i = 0; i < 5; i++) {
      provider.onRetrieval("cfg-1", `task-${i}`);
    }
    
    const score = provider.getDecayScore("cfg-1");
    // More references = higher score
    expect(score).toBeGreaterThan(0.7);
  });

  it("should dampen ephemeral scores regardless of utilization", () => {
    const provider = createTypeAwareProvider();
    
    provider.registerMemory("debug-1", "Debug output temp");
    provider.onRetrieval("debug-1", "context-1");
    provider.onApplication("debug-1", "context-1");
    
    const score = provider.getDecayScore("debug-1");
    // Ephemeral should have lower max score
    expect(score).toBeLessThan(0.6);
  });

  it("should give operational memories appropriate scores", () => {
    const provider = createTypeAwareProvider();
    
    // Register as operational (not critical-rare)
    provider.registerMemory("insight-1", "Refactor authentication layer");
    
    // Multiple retrievals to avoid critical-rare boost
    provider.onRetrieval("insight-1", "task-1");
    provider.onRetrieval("insight-1", "task-2");
    provider.onRetrieval("insight-1", "task-3");
    
    // Apply all 3 times (100% utilization, but not critical-rare)
    provider.onApplication("insight-1", "task-1");
    provider.onApplication("insight-1", "task-2");
    provider.onApplication("insight-1", "task-3");
    
    const score = provider.getDecayScore("insight-1");
    // 100% utilization operational with 3 retrievals = 0.9
    expect(score).toBe(0.9);
  });

  it("should provide type statistics", () => {
    const provider = createTypeAwareProvider();
    
    provider.registerMemory("cfg-1", "Config");
    provider.registerMemory("op-1", "Refactor task");
    provider.registerMemory("ep-1", "Debug temp");
    
    const stats = provider.getTypeStats();
    
    expect(stats.config.count).toBe(1);
    expect(stats.operational.count).toBe(1);
    expect(stats.ephemeral.count).toBe(1);
  });

  it("should handle multiple config keywords", () => {
    const detector = new MemoryTypeDetector();
    
    const configs = [
      "schema definition",
      "configuration settings",
      "database endpoint",
      "log aggregation policy"
    ];
    
    for (const content of configs) {
      const result = detector.detectType(content);
      expect(result.type).toBe("config");
    }
  });
});

describe("Configuration Problem Solution", () => {
  it("should preserve config despite 0% application rate", () => {
    const provider = createTypeAwareProvider();
    
    // Config retrieved once, never "applied"
    provider.registerMemory("log-config", "Log aggregation configuration");
    provider.onRetrieval("log-config", "setup");
    // No application!
    
    const score = provider.getDecayScore("log-config");
    const rate = provider.getUtilizationRate("log-config");
    
    // Even with 0% application rate
    expect(rate?.rate).toBe(0);
    // Config should have high retention
    expect(score).toBeGreaterThanOrEqual(0.7);
  });

  it("should boost config score based on reference count", () => {
    const provider = createTypeAwareProvider();
    
    provider.registerMemory("db-config", "Database connection schema");
    
    // Simulated: many tasks reference this config indirectly
    for (let i = 0; i < 3; i++) {
      provider.onRetrieval("db-config", `debug-task-${i}`);
    }
    
    const score = provider.getDecayScore("db-config");
    // Should increase with reference count
    expect(score).toBeGreaterThan(0.75);
  });

  it("should distinguish v24a's scenario", () => {
    const provider = createTypeAwareProvider();
    
    // Scenario: Configure log aggregation
    provider.registerMemory("log-agg-config", "Configure log aggregation");
    provider.onRetrieval("log-agg-config", "debug-config-task");
    // 1 retrieval, 0 application
    
    const score = provider.getDecayScore("log-agg-config");
    const rate = provider.getUtilizationRate("log-agg-config");
    
    expect(rate?.retrievalCount).toBe(1);
    expect(rate?.applicationCount).toBe(0);
    expect(rate?.rate).toBe(0);
    
    // Config should survive despite 0% utilization
    expect(score).toBeGreaterThanOrEqual(0.7);
    // This is higher than what standard utilization would give (0.2)
  });
});
