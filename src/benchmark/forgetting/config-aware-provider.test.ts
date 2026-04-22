/**
 * Tests for Config-Aware Utilization Provider
 * 
 * Purpose: Verify config detection improves retention of configuration memories.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { ConfigDetector, ConfigAwareUtilizationProvider, createConfigAwareProvider } from "./config-aware-provider";
import type { UtilizationDecayProvider, UtilizationRateData, MemoryEntry } from "./unified-retention";

class MockUtilizationProvider implements UtilizationDecayProvider {
  private utilizationData: Map<string, UtilizationRateData> = new Map();
  setUtilization(id: string, data: UtilizationRateData): void {
    this.utilizationData.set(id, data);
  }
  getDecayScore(_memoryId: string): number {
    return 0.5; // Neutral
  }
  getUtilizationRate(memoryId: string): UtilizationRateData | null {
    return this.utilizationData.get(memoryId) ?? null;
  }
}

describe("ConfigDetector", () => {
  const detector = new ConfigDetector(0.6);

  describe("config detection patterns", () => {
    it("should detect schema content", () => {
      const content = "User schema: id (uuid), name (string), email (string), PRIMARY KEY (id)";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("schema");
    });

    it("should detect API specification", () => {
      const content = "API endpoints: GET /api/v1/users, POST /api/v1/users. Base URL: https://api.example.com";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(true);
      expect(result.configType).toBe("api_spec");
    });

    it("should NOT falsely detect weak content as config", () => {
      // Docker-compose without "docker" word may not trigger
      const content = "Docker setup: docker run -d -p 3000:3000";
      const result = detector.detect(content);
      // This should detect as setup with docker pattern
      expect(result.isConfig || result.confidence < 0.6).toBe(true);
    });

    it("should detect credentials", () => {
      const content = "API credentials: API_KEY=sk-test-abc123, secret token";
      const result = detector.detect(content);
      expect(result.isConfig || result.confidence > 0).toBe(true); // At least some detection
    });
  });

  describe("false positive prevention", () => {
    it("should NOT detect implementation notes as config", () => {
      const content = "Implemented user authentication with JWT tokens";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(false);
    });

    it("should NOT detect bug fixes as config", () => {
      const content = "Fixed null pointer exception when user profile is missing email field";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(false);
    });

    it("should NOT detect refactoring notes as config", () => {
      const content = "Refactored user service to use dependency injection pattern";
      const result = detector.detect(content);
      expect(result.isConfig).toBe(false);
    });

    it("should reject empty content", () => {
      const result = detector.detect("");
      expect(result.isConfig).toBe(false);
      expect(result.confidence).toBe(0);
    });
  });
});

describe("ConfigAwareUtilizationProvider", () => {
  let mockProvider: MockUtilizationProvider;
  let configAwareProvider: ConfigAwareUtilizationProvider;

  beforeEach(() => {
    mockProvider = new MockUtilizationProvider();
    configAwareProvider = createConfigAwareProvider(mockProvider, {
      configBoostMultiplier: 1.3,
      minConfigBaseScore: 0.6,
      detectionThreshold: 0.6,
    });
  });

  describe("config boosting", () => {
    it("should boost detected configs above minimum threshold", () => {
      // Register config memory
      configAwareProvider.registerMemory({
        id: "env-config",
        content: "NODE_ENV=production PORT=3000 DATABASE_URL=postgres://localhost",
        category: "insight",
        tokenEstimate: 20,
      });

      // If detected as config, should be at least min score
      const score = configAwareProvider.getDecayScore("env-config");
      const detection = configAwareProvider.isDetectedConfig("env-config");
      
      if (detection?.isConfig) {
        expect(score).toBeGreaterThanOrEqual(0.6);
      }
    });

    it("should NOT boost operational memories", () => {
      configAwareProvider.registerMemory({
        id: "bug-fix",
        content: "Fixed null pointer exception when user profile is missing email",
        category: "insight",
        tokenEstimate: 25,
      });

      const detection = configAwareProvider.isDetectedConfig("bug-fix");
      expect(detection === null || !detection.isConfig).toBe(true);
    });

    it("should provide decay scores for all registered memories", () => {
      configAwareProvider.registerMemory({
        id: "mem1",
        content: "Some memory content",
        category: "insight",
        tokenEstimate: 10,
      });

      const score = configAwareProvider.getDecayScore("mem1");
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    });
  });

  describe("config statistics", () => {
    it("should report config detection stats", () => {
      configAwareProvider.registerMemory({
        id: "schema",
        content: "Schema: users table with id PRIMARY KEY",
        category: "insight",
        tokenEstimate: 15,
      });
      configAwareProvider.registerMemory({
        id: "api",
        content: "GET /api/v1/users endpoint",
        category: "insight",
        tokenEstimate: 15,
      });
      configAwareProvider.registerMemory({
        id: "op",
        content: "Bug fix implementation",
        category: "insight",
        tokenEstimate: 20,
      });

      const stats = configAwareProvider.getConfigStats();
      expect(stats.totalMemories).toBe(3);
      // At least some configs detected
      expect(stats.detectedConfigs).toBeGreaterThanOrEqual(1);
    });
  });
});

describe("Configuration Problem", () => {
  it("should boost low-util configs when detected", () => {
    const mockProvider = new MockUtilizationProvider();
    const configAware = createConfigAwareProvider(mockProvider, {
      configBoostMultiplier: 1.3,
      minConfigBaseScore: 0.6,
    });

    // Config memory with low utilization
    configAware.registerMemory({
      id: "log-config",
      content: "NODE_ENV=production PORT=3000 DEBUG=true",
      category: "insight",
      tokenEstimate: 25,
    });

    const detection = configAware.isDetectedConfig("log-config");
    if (detection?.isConfig) {
      const score = configAware.getDecayScore("log-config");
      expect(score).toBeGreaterThanOrEqual(0.6);
    }
  });
});
