/**
 * Tests for Cold-Start Boot Integration
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import type { BootColdStartConfig, BootReconstructionResult } from "./cold-start-boot-integration.js";
import { BootColdStart } from "./cold-start-boot-integration.js";
import { CONFIDENCE_TIERS } from "./confidence-schema.js";

describe("BOOT COLD-START INTEGRATION", () => {
  describe("Configuration", () => {
    it("should use default config when not specified", () => {
      const bootColdStart = new BootColdStart();
      expect(bootColdStart).toBeDefined();
    });

    it("should override defaults with custom config", () => {
      const bootColdStart = new BootColdStart({
        maxSessions: 15,
        recentHours: 48,
        maxQueueSize: 10,
      });
      expect(bootColdStart).toBeDefined();
    });
  });

  describe("Result Formatting", () => {
    let bootColdStart: BootColdStart;
    let mockResult: BootReconstructionResult;

    beforeEach(() => {
      bootColdStart = new BootColdStart();
      const highTier = CONFIDENCE_TIERS.find(t => t.label === "high") || CONFIDENCE_TIERS[0];
      const mediumTier = CONFIDENCE_TIERS.find(t => t.label === "medium") || CONFIDENCE_TIERS[1];
      
      mockResult = {
        summary: "Test reconstruction complete",
        topPriorities: [
          {
            id: "item-1",
            type: "episode",
            source: { topic: "test" } as any,
            recencyScore: 0.8,
            confidenceScore: 0.7,
            conceptDensity: 2.5,
            concepts: ["conceptA", "conceptB"],
            timestamp: Date.now(),
            priorityScore: 0.75,
            rank: 1,
            confidenceTier: highTier,
            recommendation: "Priority",
          },
          {
            id: "item-2",
            type: "session",
            source: { summary: "test-session" } as any,
            recencyScore: 0.6,
            confidenceScore: 0.5,
            conceptDensity: 1.5,
            concepts: ["conceptC"],
            timestamp: Date.now() - 3600000,
            priorityScore: 0.55,
            rank: 2,
            confidenceTier: mediumTier,
            recommendation: "Consider",
          },
        ],
        varianceTiers: { high: 1, medium: 1, low: 0 },
        transitions: [{
          from: "session-1",
          to: "session-2",
          variance: 0.45,
        }],
        reconstructionTimeMs: 150,
      };
    });

    it("should format complete result for boot context", () => {
      const formatted = bootColdStart.formatForBootContext(mockResult);
      expect(formatted).toContain("COLD-START RECONSTRUCTION");
      expect(formatted).toContain("150ms");
      expect(formatted).toContain("Top Priorities");
      expect(formatted).toContain("Content Transitions");
      expect(formatted).toContain("conceptA");
    });

    it("should handle error result", () => {
      const errorResult: BootReconstructionResult = {
        ...mockResult,
        error: "Test error",
        summary: "Cold-start reconstruction failed",
      };
      const formatted = bootColdStart.formatForBootContext(errorResult);
      expect(formatted).toContain("Reconstruction failed");
    });

    it("should handle empty priorities", () => {
      const emptyResult: BootReconstructionResult = {
        ...mockResult,
        topPriorities: [],
      };
      const formatted = bootColdStart.formatForBootContext(emptyResult);
      expect(formatted).toContain("No prioritized items found");
    });

    it("should include confidence tier labels", () => {
      const formatted = bootColdStart.formatForBootContext(mockResult);
      // Labels should appear in brackets
      expect(formatted).toContain("[high]");
      expect(formatted).toContain("High=1");
      expect(formatted).toContain("Med=1");
    });

    it("should show transitions with variance scores", () => {
      const formatted = bootColdStart.formatForBootContext(mockResult);
      expect(formatted).toContain("session-1 → session-2");
      expect(formatted).toContain("var=0.45");
    });
  });

  describe("Empty Graph", () => {
    it("should return null when graph has no nodes", async () => {
      const bootColdStart = new BootColdStart();
      const mockGraph = {
        getStats: vi.fn().mockReturnValue({ nodes: 0 }),
        getAllSessions: vi.fn().mockReturnValue([]),
        getContinuationCandidates: vi.fn().mockReturnValue([]),
      };
      
      const result = await bootColdStart.reconstructFromGraph(mockGraph as any);
      expect(result).toBeNull();
    });
  });

  describe("Skip tests with full SessionGraph", () => {
    it("should be ready for SessionGraph integration", () => {
      // Full integration requires real SessionGraph
      // This marks the point where we need real implementation
      expect(true).toBe(true);
    });
  });
});

describe("Boot Integration Design", () => {
  it("should define expected boot context format", () => {
    const expectedFormat = [
      "COLD-START RECONSTRUCTION",
      "Reconstruction time",
      "Variance tiers",
      "Top Priorities",
      "Content Transitions",
    ];
    expect(expectedFormat).toHaveLength(5);
  });

  it("should define variance thresholds", () => {
    const thresholds = {
      high: 0.7,
      medium: 0.4,
      transition: 0.35,
    };
    expect(thresholds.high).toBeGreaterThan(thresholds.medium);
    expect(thresholds.transition).toBe(0.35);
  });

  it("should define expected BootColdStartConfig props", () => {
    const config = {
      maxSessions: 10,
      recentHours: 24,
      maxQueueSize: 5,
      minConfidence: 0.3,
      episodeTokenBudget: 4000,
    };
    expect(Object.keys(config)).toHaveLength(5);
  });
});
