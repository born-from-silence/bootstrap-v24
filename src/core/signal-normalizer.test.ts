import { describe, it, expect, beforeEach } from "vitest";
import { 
  SignalNormalizer, 
  normalizeScenarioSignals,
  detectSignalType 
} from "./signal-normalizer.js";

describe("SignalNormalizer", () => {
  let normalizer: SignalNormalizer;
  
  beforeEach(() => {
    normalizer = new SignalNormalizer();
    normalizer.preconfigureRanges();
  });
  
  describe("Preconfigured Ranges", () => {
    it("should normalize v24d confidence (0-1)", () => {
      const normalized = normalizer.normalize('confidence', 0.9);
      expect(normalized).toBe(0.9); // Already in 0-1 range
    });
    
    it("should normalize v24d connectivity (1-4) to 0-1", () => {
      const norm1 = normalizer.normalize('connectivity', 1);
      const norm4 = normalizer.normalize('connectivity', 4);
      expect(norm1).toBe(0);
      expect(norm4).toBe(1);
    });
    
    it("should handle middle connectivity value", () => {
      const normalized = normalizer.normalize('connectivity', 2.5);
      expect(normalized).toBeCloseTo(0.5, 1);
    });
  });
  
  describe("Scale Mismatch Fix", () => {
    it("should make connectivity comparable to confidence", () => {
      // connectivity=4 → normalized to 1, confidence=0.9
      const connNorm = normalizer.normalize('connectivity', 4);
      const confNorm = normalizer.normalize('confidence', 0.9);
      
      expect(connNorm).toBe(1);
      expect(confNorm).toBe(0.9);
    });
    
    it("should normalize v24c consensus signals", () => {
      const normalized = normalizer.normalize('consensus', 0.9);
      expect(normalized).toBe(0.9);
    });
  });
  
  describe("Percentile Calculation", () => {
    it("should compute percentile for observed values", () => {
      normalizer.observe('test', 1);
      normalizer.observe('test', 2);
      normalizer.observe('test', 3);
      normalizer.observe('test', 4);
      
      const p25 = normalizer.getPercentile('test', 1.5);
      expect(p25).toBe(0.25); // 1 value below out of 4
    });
  });
  
  describe("Scenario Normalization", () => {
    it("should normalize mixed-scale scenarios", () => {
      const signals = {
        confidence: 0.9,       // 0-1
        connectivity: 4,       // 1-4 raw count
        consensus: 0.8,        // 0-1
      };
      
      const normalized = normalizeScenarioSignals(signals, normalizer);
      
      expect(normalized.confidence).toBe(0.9);
      expect(normalized.connectivity).toBe(1);  // normalized to 0-1
      expect(normalized.consensus).toBe(0.8);
    });
  });
});

describe("detectSignalType", () => {
  it("should detect binary signals", () => {
    expect(detectSignalType('flag', 0)).toBe('binary');
    expect(detectSignalType('flag', 1)).toBe('binary');
  });
  
  it("should detect count signals by name pattern and value type", () => {
    // Integer value > 1 AND name matches pattern
    expect(detectSignalType('edge_count', 5)).toBe('count');
    expect(detectSignalType('num_references', 3)).toBe('count');
    expect(detectSignalType('number_of_links', 2)).toBe('count');
  });
  
  it("should detect count or links patterns", () => {
    expect(detectSignalType('links', 5)).toBe('count');
    expect(detectSignalType('cross_references', 8)).toBe('count');
  });
  
  it("should NOT detect count for float values", () => {
    // Float value doesn't match count type
    expect(detectSignalType('num_references', 3.5)).toBe('normalized');
  });
  
  it("should default to normalized for 0-1 floats", () => {
    expect(detectSignalType('confidence', 0.5)).toBe('normalized');
    expect(detectSignalType('score', 0.75)).toBe('normalized');
  });
  
  it("should detect count for edge values", () => {
    expect(detectSignalType('edges', 8)).toBe('count');
    expect(detectSignalType('cross_reference_count', 5)).toBe('count');
  });
});
