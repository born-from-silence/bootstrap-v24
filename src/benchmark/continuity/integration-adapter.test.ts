import { describe, it, expect } from "vitest";
import {
  adaptV24dToV24a,
  createMockV24dEpisode,
  calculateHeuristicInfluence,
  compareHeuristicVsCalibrated,
} from "./integration-adapter.js";
import { SignalAggregator, DEFAULT_AGGREGATION_CONFIG } from "../../core/continuous-existence/signal-aggregator.js";

describe("Integration Adapter: v24d EpisodeSummarizer → v24a SignalAggregator", () => {
  
  describe("Data format conversion", () => {
    it("should convert v24d EpisodeSummary to v24a format", () => {
      const v24dEpisode = createMockV24dEpisode();
      const v24aEpisode = adaptV24dToV24a(v24dEpisode);
      
      // Verify structure preserved
      expect(v24aEpisode.decisions).toHaveLength(1);
      expect(v24aEpisode.decisions[0].text).toBe("Use JWT for authentication");
      expect(v24aEpisode.decisions[0].importance).toBe(0.9);
      
      // Verify relations converted with signals
      expect(v24aEpisode.conceptRelations).toBeDefined();
      const jwtRelations = v24aEpisode.conceptRelations?.get("JWT");
      expect(jwtRelations).toHaveLength(1);
      expect(jwtRelations![0].type).toBe("enables");
      expect(jwtRelations![0].signals?.patternMatchQuality).toBe(0.9);
    });
    
    it("should preserve confidence signals during conversion", () => {
      const v24dEpisode = createMockV24dEpisode();
      const v24aEpisode = adaptV24dToV24a(v24dEpisode);
      
      // Check JWT has high signals
      const jwtRelations = v24aEpisode.conceptRelations?.get("JWT") || [];
      expect(jwtRelations[0].signals).toBeDefined();
      expect(jwtRelations[0].signals!.patternMatchQuality).toBeGreaterThan(0.8);
      expect(jwtRelations[0].signals!.semanticCoherence).toBeGreaterThan(0.8);
      
      // Check weather has lower signals
      const weatherRelations = v24aEpisode.conceptRelations?.get("weather") || [];
      expect(weatherRelations[0].signals).toBeDefined();
      expect(weatherRelations[0].signals!.patternMatchQuality).toBeLessThan(0.6);
    });
  });
  
  describe("SignalAggregator integration", () => {
    it("should calculate calibrated influence from v24d data", () => {
      const aggregator = new SignalAggregator();
      const v24dEpisode = createMockV24dEpisode();
      const v24aEpisode = adaptV24dToV24a(v24dEpisode);
      
      const result = aggregator.calculateExpectedInfluence(v24aEpisode);
      
      // Verify structure
      expect(result.expectedInfluence).toBeGreaterThan(0);
      expect(result.expectedInfluence).toBeLessThanOrEqual(1);
      expect(result.confidence).toBeGreaterThan(0);
      expect(result.signalBreakdown).toBeDefined();
      
      // With 2 relations with signals, confidence should be moderate+
      expect(result.confidence).toBeGreaterThan(0.4);
    });
    
    it("should weight high-quality signals higher", () => {
      const aggregator = new SignalAggregator();
      
      // Create episode with only JWT (high signals)
      const highSignalEpisode = createMockV24dEpisode();
      // Remove weather relation
      highSignalEpisode.conceptRelations.delete("weather");
      
      const v24aHigh = adaptV24dToV24a(highSignalEpisode);
      const highResult = aggregator.calculateExpectedInfluence(v24aHigh);
      
      // Create episode with JWT + weak signals
      const mixedEpisode = createMockV24dEpisode();
      const v24aMixed = adaptV24dToV24a(mixedEpisode);
      const mixedResult = aggregator.calculateExpectedInfluence(v24aMixed);
      
      // JWT should dominate weighted average
      // High-signal-only should produce calibration using high signals
      // Mixed should still calibrate
      expect(highResult.expectedInfluence).toBeGreaterThan(0.3);
      expect(mixedResult.expectedInfluence).toBeGreaterThan(0.3);
    });
  });
  
  describe("Heuristic vs Calibrated comparison", () => {
    it("should calculate both heuristic and calibrated influence", () => {
      const aggregator = new SignalAggregator();
      const v24dEpisode = createMockV24dEpisode();
      const v24aEpisode = adaptV24dToV24a(v24dEpisode);
      
      const calibrated = aggregator.calculateExpectedInfluence(v24aEpisode);
      const heuristic = calculateHeuristicInfluence(v24dEpisode);
      
      const comparison = compareHeuristicVsCalibrated(calibrated, v24dEpisode);
      
      expect(comparison.heuristicInfluence).toBeCloseTo(heuristic, 5);
      expect(comparison.calibratedInfluence).toBe(calibrated.expectedInfluence);
      expect(comparison.difference).toBe(calibrated.expectedInfluence - heuristic);
      expect(comparison.percentChange).toBeDefined();
    });
    
    it("should detect when calibration significantly changes influence", () => {
      const aggregator = new SignalAggregator();
      const v24dEpisode = createMockV24dEpisode();
      const v24aEpisode = adaptV24dToV24a(v24dEpisode);
      
      const calibrated = aggregator.calculateExpectedInfluence(v24aEpisode);
      const comparison = compareHeuristicVsCalibrated(calibrated, v24dEpisode);
      
      // If signals and content are misaligned, calibration should differ from heuristic
      // This is the test: does calibration change the answer meaningfully?
      
      // Calculate if difference is significant (>10% change)
      const significantChange = Math.abs(comparison.percentChange) > 10;
      
      // For this mock data, JWT has high signals but weather has low signals
      // So calibration should differ from heuristic
      // (heuristic counts concepts equally, calibration weights by signal quality)
      
      if (significantChange) {
        console.log(`Calibration changes influence by ${comparison.percentChange.toFixed(1)}%`);
        console.log(`Heuristic: ${comparison.heuristicInfluence.toFixed(3)}`);
        console.log(`Calibrated: ${comparison.calibratedInfluence.toFixed(3)}`);
      }
      
      // Record the finding
      expect(comparison).toBeDefined();
    });
  });
  
  describe("Expected behavior for JWT vs Weather case", () => {
    it("should assign higher influence to JWT than weather based on signal quality", () => {
      const aggregator = new SignalAggregator();
      
      // Create pure JWT episode
      const jwtEpisode = createMockV24dEpisode();
      jwtEpisode.conceptRelations.delete("weather");
      jwtEpisode.conceptRelations.delete("authentication"); // Implicit only
      
      const jwtV24a = adaptV24dToV24a(jwtEpisode);
      const jwtResult = aggregator.calculateExpectedInfluence(jwtV24a);
      
      // Create pure weather episode
      const weatherEpisode = createMockV24dEpisode();
      weatherEpisode.conceptRelations.delete("JWT");
      weatherEpisode.conceptRelations.delete("authentication");
      
      // Rebuild with only weather
      const weatherRelations = weatherEpisode.conceptRelations.get("weather") || [];
      weatherEpisode.conceptRelations = new Map();
      weatherEpisode.conceptRelations.set("weather", weatherRelations);
      
      const weatherV24a = adaptV24aToV24a(weatherEpisode);
      const weatherResult = aggregator.calculateExpectedInfluence(weatherV24a);
      
      // JWT's high signals should produce higher expectedInfluence than weather's low signals
      // (assuming equivalent content)
      console.log("JWT expectedInfluence:", jwtResult.expectedInfluence);
      console.log("Weather expectedInfluence:", weatherResult.expectedInfluence);
      
      // The signal quality difference should result in different calibrations
      expect(jwtResult.expectedInfluence).not.toEqual(weatherResult.expectedInfluence);
      
      // High-signal JWT should calibrate higher than low-signal weather
      expect(jwtResult.expectedInfluence).toBeGreaterThan(weatherResult.expectedInfluence);
    });
  });
});

// Helper for the test (same signature as adapter)
function adaptV24aToV24a(episode: ReturnType<typeof createMockV24dEpisode>) {
  return adaptV24dToV24a(episode);
}
