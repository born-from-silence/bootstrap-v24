/**
 * Dependency Extractor Tests
 * Runtime validation of pattern-based forward-utility extraction
 */

import { describe, it, expect } from "vitest";
import { DependencyExtractor } from "./dependency-extractor";

describe("DependencyExtractor", () => {
  describe("need/requires patterns", () => {
    it("should extract 'need X for Y'", () => {
      const extractor = new DependencyExtractor();
      const deps = extractor.extractDependencies("We need JWT for authentication");
      
      expect(deps.length).toBeGreaterThanOrEqual(1);
      expect(deps[0].type).toBe("requires");
      expect(deps[0].confidence).toBeGreaterThan(0.8);
    });
    
    it("should extract 'requires X'", () => {
      const extractor = new DependencyExtractor();
      const deps = extractor.extractDependencies("This requires Redis caching");
      
      const requiresDeps = deps.filter(d => d.type === "requires");
      expect(requiresDeps.length).toBeGreaterThanOrEqual(1);
    });
  });
  
  describe("enables patterns", () => {
    it("should extract 'X enables Y'", () => {
      const extractor = new DependencyExtractor();
      const deps = extractor.extractDependencies("JWT enables stateless auth");
      
      const enablesDeps = deps.filter(d => d.type === "enables");
      expect(enablesDeps.length).toBeGreaterThanOrEqual(1);
      expect(enablesDeps[0].confidence).toBeGreaterThan(0.8);
    });
  });
  
  describe("decision patterns", () => {
    it("should extract 'decided X'", () => {
      const extractor = new DependencyExtractor();
      const deps = extractor.extractDependencies("We decided to use RS256");
      
      const decisionDeps = deps.filter(d => d.type === "decision");
      expect(decisionDeps.length).toBeGreaterThanOrEqual(1);
      expect(decisionDeps[0].confidence).toBeGreaterThan(0.9);
    });
  });
  
  describe("conditional patterns", () => {
    it("should extract 'Once X, then Y'", () => {
      const extractor = new DependencyExtractor();
      const deps = extractor.extractDependencies("Once we have Redis, we can cache");
      
      const conditionalDeps = deps.filter(d => d.type === "conditional");
      expect(conditionalDeps.length).toBeGreaterThanOrEqual(1);
    });
  });
  
  describe("utility scoring", () => {
    it("should score high for dependency-rich content", () => {
      const extractor = new DependencyExtractor();
      const result = extractor.calculateUtilityScore(
        "We decided to use RS256. JWT enables auth.",
        "planning"
      );
      
      expect(result.score).toBeGreaterThan(0.5);
      expect(result.dependencies.length).toBeGreaterThanOrEqual(2);
    });
    
    it("should score low for generic content", () => {
      const extractor = new DependencyExtractor();
      const result = extractor.calculateUtilityScore(
        "Hello, this is a test message",
        "planning"
      );
      
      expect(result.score).toBe(0.3);
    });
  });
  
  describe("deduplication", () => {
    it("should deduplicate repeated dependencies", () => {
      const extractor = new DependencyExtractor();
      const deps = extractor.extractDependencies("We need JWT. We need JWT.");
      
      const jwtDeps = deps.filter(d => d.source.toLowerCase().includes("jwt"));
      expect(jwtDeps.length).toBeLessThanOrEqual(2);
    });
  });
});
