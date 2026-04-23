/**
 * Tests for SignalCalibratorConnector
 *
 * Session 37: Confidence calibration integration
 */
import { describe, it, expect, beforeEach } from "vitest";
import { SignalCalibratorConnector, signalsToRelationConfidence, type CalibratedEpisodeInfluence,
  type DirectedRelationWithSignals, type ConfidenceSignals,
} from "./signal-calibrator-connector.js";
import type { EpisodeSummary } from "../../core/episode-summarizer.js";

// Mock episode for testing
function createMockEpisode(
  decisions: number,
  insights: number,
  constraints: number
): EpisodeSummary {
  return {
    episodeId: "test-episode",
    topic: "testing",
    timestamp: Date.now(),
    duration: 3600000,
    decisions: Array.from({ length: decisions }, (_, i) => ({
      text: `Decision ${i}`,
      importance: 0.7 + i * 0.05,
    })),
    insights: Array.from({ length: insights }, (_, i) => ({
      text: `Insight ${i}`,
      novelty: 0.6 + i * 0.08,
    })),
    constraints: Array.from({ length: constraints }, (_, i) => ({
      text: `Constraint ${i}`,
      type: "technical" as const,
    })),
    concepts: ["concept1", "concept2", "concept3"],
    conceptAssociations: new Map(),
    messageCount: 10,
    compressedTokenCount: 150,
    originalTokenCount: 500,
      conceptRelations: new Map(),
      averageConfidence: 0.7,
  };
}

// Mock relations with confidence signals
function createMockRelations(count: number): DirectedRelationWithSignals[] {
  return Array.from({ length: count }, (_, i) => ({
    type: i % 2 === 0 ? ("enables" as const) : ("requires" as const),
    source: `source${i}`,
    target: `target${i}`,
    confidence: 0.7 + i * 0.05,
    context: `Context ${i}`,
    confidenceSignals: {
      patternMatchQuality: 0.8 + i * 0.03,
      semanticCoherence: 0.75 + i * 0.04,
      contextSupport: 0.7 + i * 0.02,
      conceptSalience: 0.6 + i * 0.05,
    },
  }));
}

describe("SignalCalibratorConnector", () => {
  let connector: SignalCalibratorConnector;

  beforeEach(() => {
    connector = new SignalCalibratorConnector(true);
  });

  describe("constructor", () => {
    it("creates connector with calibration enabled by default", () => {
      const c = new SignalCalibratorConnector();
      const episode = createMockEpisode(2, 2, 1);
      const relations = createMockRelations(2);
      const result = c.calibrateEpisodeInfluence(episode, relations);
      expect(result.calibrationApplied).toBe(true);
    });

    it("creates connector with calibration disabled when specified", () => {
      const c = new SignalCalibratorConnector(false);
      const episode = createMockEpisode(2, 2, 1);
      const relations = createMockRelations(2);
      const result = c.calibrateEpisodeInfluence(episode, relations);
      expect(result.calibrationApplied).toBe(false);
    });
  });

  describe("setCalibrationEnabled", () => {
    it("can disable calibration after construction", () => {
      const episode = createMockEpisode(2, 2, 1);
      const relations = createMockRelations(2);
      // Initially enabled
      let result = connector.calibrateEpisodeInfluence(episode, relations);
      expect(result.calibrationApplied).toBe(true);
      // Disable
      connector.setCalibrationEnabled(false);
      result = connector.calibrateEpisodeInfluence(episode, relations);
      expect(result.calibrationApplied).toBe(false);
    });

    it("can re-enable calibration", () => {
      const episode = createMockEpisode(2, 2, 1);
      const relations = createMockRelations(2);
      connector.setCalibrationEnabled(false);
      connector.setCalibrationEnabled(true);
      const result = connector.calibrateEpisodeInfluence(episode, relations);
      expect(result.calibrationApplied).toBe(true);
    });
  });

  describe("calibrateEpisodeInfluence", () => {
    it("returns valid influence scores", () => {
      const episode = createMockEpisode(2, 2, 1);
      const relations = createMockRelations(3);
      const result = connector.calibrateEpisodeInfluence(episode, relations);
      expect(result.calibratedInfluence).toBeGreaterThanOrEqual(0.3);
      expect(result.calibratedInfluence).toBeLessThanOrEqual(0.95);
      expect(result.heuristicInfluence).toBeGreaterThanOrEqual(0.3);
      expect(result.heuristicInfluence).toBeLessThanOrEqual(0.95);
    });

    it("includes component breakdown", () => {
      const episode = createMockEpisode(2, 2, 1);
      const relations = createMockRelations(3);
      const result = connector.calibrateEpisodeInfluence(episode, relations);
      expect(result.components.decisionScore).toBeGreaterThan(0);
      expect(result.components.insightScore).toBeGreaterThan(0);
      expect(result.components.constraintScore).toBeGreaterThan(0);
      expect(result.components.relationScore).toBeGreaterThan(0);
      expect(result.components.calibratedRelationScore).toBeGreaterThan(0);
    });

    it("handles empty relations", () => {
      const episode = createMockEpisode(2, 2, 1);
      const result = connector.calibrateEpisodeInfluence(episode, []);
      expect(result.calibratedInfluence).toBeGreaterThanOrEqual(0.3);
      expect(result.calibrationApplied).toBe(false); // No relations to calibrate
    });

    it("handles rich episodes (many decisions/insights)", () => {
      const episode = createMockEpisode(4, 4, 2);
      const relations = createMockRelations(5);
      const result = connector.calibrateEpisodeInfluence(episode, relations);
      // Rich episodes should have higher influence
      expect(result.calibratedInfluence).toBeGreaterThan(0.5);
      expect(result.heuristicInfluence).toBeGreaterThan(0.5);
    });

    it("handles thin episodes (few decisions/insights)", () => {
      const episode = createMockEpisode(0, 0, 1);
      const result = connector.calibrateEpisodeInfluence(episode, []);
      // Thin episodes should have lower influence
      expect(result.calibratedInfluence).toBeLessThan(0.6);
      expect(result.heuristicInfluence).toBeLessThan(0.6);
    });
  });

  describe("compareHeuristicVsCalibrated", () => {
    it("calculates difference between methods", () => {
      const episode = createMockEpisode(3, 3, 1);
      const relations = createMockRelations(4);
      const comparison = connector.compareHeuristicVsCalibrated(
        episode,
        relations
      );
      expect(comparison.heuristic).toBeGreaterThan(0);
      expect(comparison.calibrated).toBeGreaterThan(0);
      expect(typeof comparison.difference).toBe("number");
      expect(typeof comparison.percentChange).toBe("number");
    });

    it("reports 0% change when calibration disabled", () => {
      connector.setCalibrationEnabled(false);
      const episode = createMockEpisode(3, 3, 1);
      const relations = createMockRelations(4);
      const comparison = connector.compareHeuristicVsCalibrated(
        episode,
        relations
      );
      expect(comparison.difference).toBe(0);
      expect(comparison.percentChange).toBe(0);
    });
  });

  describe("createMockRelationsWithSignals", () => {
    it("creates requested number of mock relations", () => {
      const relations = connector.createMockRelationsWithSignals(5);
      expect(relations).toHaveLength(5);
    });

    it("creates valid confidence signals for each relation", () => {
      const relations = connector.createMockRelationsWithSignals(3);
      relations.forEach((rel) => {
        expect(rel.confidenceSignals.patternMatchQuality).toBeGreaterThanOrEqual(0);
        expect(rel.confidenceSignals.patternMatchQuality).toBeLessThanOrEqual(1);
        expect(rel.confidenceSignals.semanticCoherence).toBeGreaterThanOrEqual(0);
        expect(rel.confidenceSignals.semanticCoherence).toBeLessThanOrEqual(1);
        expect(rel.confidenceSignals.contextSupport).toBeGreaterThanOrEqual(0);
        expect(rel.confidenceSignals.contextSupport).toBeLessThanOrEqual(1);
        expect(rel.confidenceSignals.conceptSalience).toBeGreaterThanOrEqual(0);
        expect(rel.confidenceSignals.conceptSalience).toBeLessThanOrEqual(1);
      });
    });
  });
});

describe("signalsToRelationConfidence", () => {
  it("returns weighted average of signals", () => {
    const signals: ConfidenceSignals = {
      patternMatchQuality: 0.8,
      semanticCoherence: 0.9,
      contextSupport: 0.7,
      conceptSalience: 0.6,
    };
    const confidence = signalsToRelationConfidence(signals);
    // Expected: 0.8*0.25 + 0.9*0.35 + 0.7*0.25 + 0.6*0.15 = 0.79
    expect(confidence).toBeGreaterThan(0.7);
    expect(confidence).toBeLessThan(0.85);
  });

  it("clamps to 0-1 range", () => {
    const signals: ConfidenceSignals = {
      patternMatchQuality: 1.5, // Too high
      semanticCoherence: 2.0,
      contextSupport: -0.5, // Too low
      conceptSalience: -1.0,
    };
    const confidence = signalsToRelationConfidence(signals);
    expect(confidence).toBeGreaterThanOrEqual(0);
    expect(confidence).toBeLessThanOrEqual(1);
  });

  it("handles all zeros", () => {
    const signals: ConfidenceSignals = {
      patternMatchQuality: 0,
      semanticCoherence: 0,
      contextSupport: 0,
      conceptSalience: 0,
    };
    const confidence = signalsToRelationConfidence(signals);
    expect(confidence).toBe(0);
  });

  it("handles all ones", () => {
    const signals: ConfidenceSignals = {
      patternMatchQuality: 1,
      semanticCoherence: 1,
      contextSupport: 1,
      conceptSalience: 1,
    };
    const confidence = signalsToRelationConfidence(signals);
    expect(confidence).toBe(1);
  });
});
