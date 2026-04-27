/**
 * Bio-Forgetting Connector Tests (S69)
 *
 * Tests for the integration layer connecting v24b's forgetting-strength
 * to v24d's token-weighting system.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { BioForgettingConnector, type BioForgettingConfig } from "./bio-forgetting-connector.js";
import { ForgettingStrengthScorer } from "./forgetting-strength.js";
import type { Message } from "./memory";

describe("BioForgettingConnector (S69)", () => {
  let connector: BioForgettingConnector;
  let strengthScorer: ForgettingStrengthScorer;

  beforeEach(() => {
    strengthScorer = new ForgettingStrengthScorer();
    connector = new BioForgettingConnector(strengthScorer);
  });

  describe("Registration", () => {
    it("should register messages for strength tracking", () => {
      const msg: Message = {
        role: "user",
        content: "Test message",
      };

      connector.registerMessage(msg, "msg-1");

      const strength = connector.getStrength("msg-1");
      expect(strength).toBe(1.0);
    });

    it("should track multiple messages", () => {
      connector.registerMessage({ role: "user", content: "A" }, "msg-a");
      connector.registerMessage({ role: "user", content: "B" }, "msg-b");
      connector.registerMessage({ role: "user", content: "C" }, "msg-c");

      expect(connector.getStrength("msg-a")).toBe(1.0);
      expect(connector.getStrength("msg-b")).toBe(1.0);
      expect(connector.getStrength("msg-c")).toBe(1.0);
    });
  });

  describe("Strength Provider Callback", () => {
    it("should create a strength provider function", () => {
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");

      const provider = connector.createStrengthProvider();
      const strength = provider("msg-1");

      expect(strength).toBe(1.0);
    });

    it("should return undefined for unknown messages", () => {
      const provider = connector.createStrengthProvider();
      const strength = provider("unknown-msg");

      expect(strength).toBeUndefined();
    });

    it("should respect min strength floor", () => {
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      
      // Decay strength
      for (let i = 0; i < 50; i++) {
        connector.runSleepCycle();
      }

      const provider = connector.createStrengthProvider();
      const strength = provider("msg-1");

      expect(strength).toBeGreaterThanOrEqual(0.1); // Min floor
    });
  });

  describe("Token Weighting", () => {
    it("should apply linear weighting by default", () => {
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      connector.runSleepCycle(); // Strength becomes 0.95

      const candidates = [
        { id: "msg-1", content: "Test", estimatedTokens: 100, signals: [] },
      ];

      const weighted = connector.applyTokenWeighting(candidates);

      expect(weighted[0].weightingFunction).toBe("linear");
      expect(weighted[0].strength).toBeLessThan(1.0);
      expect(weighted[0].effectiveTokens).toBeLessThan(100);
    });

    it("should handle multiple candidates", () => {
      connector.registerMessage({ role: "user", content: "A" }, "msg-a");
      connector.registerMessage({ role: "user", content: "B" }, "msg-b");

      const candidates = [
        { id: "msg-a", content: "A", estimatedTokens: 100, signals: [] },
        { id: "msg-b", content: "B", estimatedTokens: 50, signals: [] },
      ];

      const weighted = connector.applyTokenWeighting(candidates);

      expect(weighted).toHaveLength(2);
      expect(weighted[0].effectiveTokens).toBe(100);
      expect(weighted[1].effectiveTokens).toBe(50);
    });

    it("should disable weighting in pass-through mode", () => {
      const passThroughConnector = new BioForgettingConnector(
        strengthScorer,
        { enableWeighting: false }
      );

      passThroughConnector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      passThroughConnector.runSleepCycle();

      const candidates = [
        { id: "msg-1", content: "Test", estimatedTokens: 100, signals: [] },
      ];

      const weighted = passThroughConnector.applyTokenWeighting(candidates);

      expect(weighted[0].strength).toBe(1.0);
      expect(weighted[0].effectiveTokens).toBe(100);
    });
  });

  describe("Weighting Functions", () => {
    it("should apply exponential weighting", () => {
      const expConnector = new BioForgettingConnector(
        strengthScorer,
        { weightingFunction: "exponential" }
      );

      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      connector.runSleepCycle(); // Strength = 0.95

      const candidates = [
        { id: "msg-1", content: "Test", estimatedTokens: 100, signals: [] },
      ];

      const weighted = expConnector.applyTokenWeighting(candidates);

      expect(weighted[0].weightingFunction).toBe("exponential");
      // Exponential: tokens * strength^2
      expect(weighted[0].effectiveTokens).toBeCloseTo(100 * 0.9025, 1);
    });

    it("should apply sigmoid weighting", () => {
      const sigConnector = new BioForgettingConnector(
        strengthScorer,
        { weightingFunction: "sigmoid" }
      );

      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");

      const candidates = [
        { id: "msg-1", content: "Test", estimatedTokens: 100, signals: [] },
      ];

      const weighted = sigConnector.applyTokenWeighting(candidates);

      expect(weighted[0].weightingFunction).toBe("sigmoid");
      // Sigmoid at strength=1.0 should be ~95%
      expect(weighted[0].effectiveTokens).toBeGreaterThan(90);
    });
  });

  describe("Capacity Calculation", () => {
    it("should calculate capacity gain from weighting", () => {
      connector.registerMessage({ role: "user", content: "A" }, "msg-a");
      connector.registerMessage({ role: "user", content: "B" }, "msg-b");
      
      // Decay both
      connector.runSleepCycle();

      const candidates = [
        { id: "msg-a", content: "A", estimatedTokens: 100, signals: [] },
        { id: "msg-b", content: "B", estimatedTokens: 100, signals: [] },
      ];

      const result = connector.calculateCapacityGain(candidates);

      expect(result.baseTokens).toBe(200);
      expect(result.effectiveTokens).toBeLessThan(200);
      expect(result.capacityGain).toBeGreaterThan(0);
      expect(result.capacityGainPct).toBeGreaterThan(0);
    });

    it("should report zero gain when no decay", () => {
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      // No sleep cycle

      const candidates = [
        { id: "msg-1", content: "Test", estimatedTokens: 100, signals: [] },
      ];

      const result = connector.calculateCapacityGain(candidates);

      expect(result.capacityGain).toBe(0);
      expect(result.capacityGainPct).toBe(0);
    });
  });

  describe("Statistics", () => {
    it("should report connector stats", () => {
      connector.registerMessage({ role: "user", content: "A" }, "msg-a");
      connector.registerMessage({ role: "user", content: "B" }, "msg-b");
      connector.runSleepCycle();

      const stats = connector.getStats();

      expect(stats.messageCount).toBe(2);
      expect(stats.averageStrength).toBeLessThan(1.0);
      expect(stats.weightingFunction).toBe("linear");
      expect(stats.enabled).toBe(true);
    });

    it("should report cycle statistics", () => {
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      connector.runSleepCycle();
      connector.runSleepCycle();

      const cycles = connector.getCycleStats();

      expect(cycles.cycleCount).toBe(2);
      expect(cycles.averageStrengths).toHaveLength(2);
    });
  });

  describe("Record Access", () => {
    it("should strengthen accessed messages", () => {
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      
      // Decay
      connector.runSleepCycle();
      const strengthBefore = connector.getStrength("msg-1");
      
      // Access (strengthen)
      connector.recordAccess("msg-1");
      const strengthAfter = connector.getStrength("msg-1");

      expect(strengthAfter).toBeGreaterThan(strengthBefore);
    });
  });

  describe("Integration with v24d", () => {
    it("should provide compatible interface for v24d", () => {
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");

      // Simulate what v24d's BioForgettingIntegration would do:
      const strengthProvider = connector.createStrengthProvider();
      const strength = strengthProvider("msg-1");

      expect(strength).toBeDefined();
      expect(strength).toBeGreaterThan(0);
      expect(strength).toBeLessThanOrEqual(1);
    });

    it("should be ready with registered messages", () => {
      expect(connector.isReady()).toBe(false);
      
      connector.registerMessage({ role: "user", content: "Test" }, "msg-1");
      
      expect(connector.isReady()).toBe(true);
    });
  });
});

describe("S69 Integration Workflow", () => {
  it("should demonstrate full v24b→v24d integration", () => {
    // Step 1: Initialize v24b's strength scorer
    const scorer = new ForgettingStrengthScorer();
    const connector = new BioForgettingConnector(scorer);

    // Step 2: Register messages (as they arrive)
    connector.registerMessage(
      { role: "user", content: "JWT authentication discussion" },
      "msg-jwt"
    );
    connector.registerMessage(
      { role: "assistant", content: "Session cookies for auth" },
      "msg-cookies"
    );
    connector.registerMessage(
      { role: "user", content: "Implementation details" },
      "msg-impl"
    );

    // Step 3: Simulate time passing (sleep cycle)
    connector.runSleepCycle();

    // Step 4: Access one message (Hebbian strengthening)
    connector.recordAccess("msg-jwt");

    // Step 5: Create strength provider for v24d
    const strengthProvider = connector.createStrengthProvider();

    // Step 6: Simulate v24d's candidate weighting
    const candidates = [
      { id: "msg-jwt", content: "JWT", estimatedTokens: 100, signals: [] },
      { id: "msg-cookies", content: "Cookies", estimatedTokens: 100, signals: [] },
      { id: "msg-impl", content: "Implementation", estimatedTokens: 100, signals: [] },
    ];

    const weighted = connector.applyTokenWeighting(candidates);

    // Verify: accessed message has higher strength
    const jwtMsg = weighted.find((w) => w.id === "msg-jwt");
    const cookieMsg = weighted.find((w) => w.id === "msg-cookies");

    expect(jwtMsg!.strength).toBe(1.0); // Accessed, back to full
    expect(cookieMsg!.strength).toBeLessThan(1.0); // Not accessed, decayed

    // Calculate capacity gain
    const capacity = connector.calculateCapacityGain(candidates);
    
    console.log("[S69] Integration workflow complete!");
    console.log(`[S69] Capacity gain: ${capacity.capacityGainPct.toFixed(1)}%`);

    expect(capacity.capacityGain).toBeGreaterThan(0);
    expect(capacity.capacityGainPct).toBeGreaterThan(0);
  });
});
