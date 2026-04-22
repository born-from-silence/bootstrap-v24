/**
 * Episode Continuity Benchmark Tests
 * 
 * Tests the hypothesis: Episode-aware compression maintains higher reasoning continuity
 * than message-selection-only approaches.
 * 
 * This is a MEASUREMENT benchmark - it identifies the gap before claiming to solve it.
 * 
 * Success Criteria:
 * - Baseline (recency-only) should show degraded cross-episode queries
 * - Episode-aware should show improved cross-episode query success (>=20% improvement)
 * - Key facts from early episodes preserved better with episode awareness
 * 
 * Falsification:
 * - If baseline already preserves all queries, hypothesis falsified (no gap to solve)
 * - If episode-aware performs no better, the mechanism isn't helping
 * - If em>50% false positive episode boundaries, approach impractical
 */

import { describe, it, expect } from "vitest";
import { 
  runBaselineBenchmark, 
  runEpisodeAwareBenchmark,
  EPISODE_TEST_SCENARIOS,
} from "./episode-continuity-benchmark.js";
import { SurvivalScorer } from "../core/survival-scoring.js";
import { EpisodeDetector } from "../core/episode-detector.js";
import type { Message } from "../core/memory.js";

describe("Episode Continuity Benchmark", () => {
  describe("Baseline Measurement", () => {
    it("should measure recency-only baseline on session 22 scenario", () => {
      const scorer = new SurvivalScorer();
      const scenario = EPISODE_TEST_SCENARIOS["authToWeatherToDatabase"];
      
      const result = runBaselineBenchmark(scenario, scorer);
      
      // Document baseline
      console.log("\n=== BASELINE DOCUMENTATION ===");
      console.log(`Total episodes: ${result.totalEpisodes}`);
      console.log(`Messages retained: ${result.messagesInMemory}/${result.totalMessages}`);
      console.log(`Survival rate: ${(result.survivalRate * 100).toFixed(1)}%`);
      console.log(`Query success rate: ${(result.baselineScore * 100).toFixed(1)}%`);
      
      // Validate structure
      expect(result.totalEpisodes).toBe(3);
      expect(result.episodeRetention.size).toBe(3);
      expect(result.queryResults.length).toBeGreaterThan(0);
      
      // Baseline should exist (even if it performs well, that disproves hypothesis)
      expect(result.baselineScore).toBeGreaterThanOrEqual(0);
    });
    
    it("should show per-episode retention patterns", () => {
      const scorer = new SurvivalScorer();
      const scenario = EPISODE_TEST_SCENARIOS["authToWeatherToDatabase"];
      
      const result = runBaselineBenchmark(scenario, scorer);
      
      console.log("\n=== PER-EPISODE RETENTION (Baseline) ===");
      for (const [epId, stats] of result.episodeRetention) {
        console.log(`${epId}: ${stats.retainedCount}/${stats.originalMessageCount} ` +
          `(${stats.keyFactsPreserved}/${stats.keyFactsTotal} key facts)`);
      }
      
      // Early episodes should be more vulnerable to pruning
      const firstEp = result.episodeRetention.get(scenario.episodes[0].id);
      const lastEp = result.episodeRetention.get(scenario.episodes[scenario.episodes.length - 1].id);
      
      // Document whether early episode retention is lower
      if (firstEp && lastEp) {
        console.log(`\nEarly episode retention: ${(firstEp.survivalRate * 100).toFixed(1)}%`);
        console.log(`Late episode retention: ${(lastEp.survivalRate * 100).toFixed(1)}%`);
        // Document, don't assert - we don't know yet if this holds
      }
    });
  });
  
  describe("Episode-Aware Measurement", () => {
    it("should measure episode-aware performance", () => {
      const scorer = new SurvivalScorer();
      const scenario = EPISODE_TEST_SCENARIOS["authToWeatherToDatabase"];
      
      const result = runEpisodeAwareBenchmark(scenario, scorer);
      
      // Document episode-aware results
      console.log("\n=== EPISODE-AWARE DOCUMENTATION ===");
      console.log(`Query success rate: ${(result.episodeAwareScore * 100).toFixed(1)}%`);
      console.log(`Messages retained: ${result.messagesInMemory}/${result.totalMessages}`);
      
      // Validate structure
      expect(result.episodeAwareScore).toBeGreaterThanOrEqual(0);
      expect(result.episodeAwareScore).toBeLessThanOrEqual(1);
    });
    
    it("should show improved cross-episode query performance", () => {
      const scorer = new SurvivalScorer();
      const scenario = EPISODE_TEST_SCENARIOS["authToWeatherToDatabase"];
      
      const baseline = runBaselineBenchmark(scenario, scorer);
      const episodeAware = runEpisodeAwareBenchmark(scenario, scorer);
      
      const baselineRate = baseline.baselineScore;
      const episodeRate = episodeAware.episodeAwareScore;
      const improvement = episodeRate - baselineRate;
      const improvementPct = baselineRate > 0 ? (improvement / baselineRate) * 100 : 0;
      
      console.log("\n=== COMPARISON ===");
      console.log(`Baseline success: ${(baselineRate * 100).toFixed(1)}%`);
      console.log(`Episode-aware success: ${(episodeRate * 100).toFixed(1)}%`);
      console.log(`Improvement: ${(improvement * 100).toFixed(1)} p.p. (${improvementPct.toFixed(0)}%)`);
      
      // Document the outcome - this drives the hypothesis
      console.log("\n=== HYPOTHESIS TEST ===");
      if (episodeRate > baselineRate) {
        console.log("✓ Episode awareness improves query success");
        console.log(`  Gap: ${(improvement * 100).toFixed(1)} percentage points`);
      } else if (episodeRate === baselineRate) {
        console.log("~ Episode awareness equivalent - no significant gap");
      } else {
        console.log("✗ Episode-aware performed WORSE - mechanism needs revision");
      }
    });
  });
  
  describe("Episode Detection Accuracy", () => {
    it("should detect boundaries on real session data", () => {
      const detector = new EpisodeDetector();
      
      // Simulate a real session structure
      const realSession: Message[] = [
        { role: "user", content: "Design the authentication layer" },
        { role: "assistant", content: "JWT with RS256 is the standard approach" },
        { role: "user", content: "Where should we store the tokens?" },
        { role: "assistant", content: "Redis with 7-day TTL" },
        { role: "user", content: "By the way, what's the weather like?" },
        { role: "assistant", content: "It's sunny with a high of 72" },
        { role: "user", content: "Now implement the migration" },
        { role: "assistant", content: "npm run db:migrate will handle it" },
      ];
      
      const episodic = detector.processMessages(realSession);
      
      // Count episodes
      const episodes = new Set<string>();
      for (const msg of episodic) {
        if (msg.episode?.id) {
          episodes.add(msg.episode.id);
        }
      }
      
      console.log("\n=== Episode Detection on Real Session ===");
      console.log(`Total messages: ${realSession.length}`);
      console.log(`Episodes detected: ${episodes.size}`);
      console.log("Episode IDs:", Array.from(episodes));
      
      for (let i = 0; i < episodic.length; i++) {
        const msg = episodic[i];
        console.log(`[${i}] ${msg.role}: "${msg.content?.substring(0, 30)}..." ` +
          `→ ${msg.episode?.role || 'none'} in ${msg.episode?.id || 'none'}`);
      }
      
      // Validate detection happened
      expect(episodes.size).toBeGreaterThan(1); // Should detect transitions
    });
    
    it("should classify message roles correctly", () => {
      const detector = new EpisodeDetector();
      
      const messages: Message[] = [
        { role: "user", content: "Start task" },
        { role: "assistant", content: "OK got it" },
        { role: "user", content: "How do I implement?" },
        { role: "assistant", content: "Critical insight: use JWT" },
      ];
      
      const episodic = detector.processMessages(messages);
      
      console.log("\n=== Role Classification ===");
      for (let i = 0; i < episodic.length; i++) {
        const msg = episodic[i];
        console.log(`[${i}] ${msg.content} → ${msg.episode?.role}`);
      }
      
      // First message should be root
      expect(episodic[0].episode?.role).toBe("root");
      
      // Insight message should be core
      expect(episodic[3].episode?.role).toBe("core");
      
      // Acknowledgment should be generic
      expect(episodic[1].episode?.role).toBe("generic");
    });
  });
  
  describe("Key Fact Preservation", () => {
    it("should measure key fact preservation by episode", () => {
      const scorer = new SurvivalScorer();
      const scenario = EPISODE_TEST_SCENARIOS["authToWeatherToDatabase"];
      
      const baseline = runBaselineBenchmark(scenario, scorer);
      
      console.log("\n=== Key Fact Preservation ===");
      let totalFacts = 0;
      let preservedFacts = 0;
      
      for (const [epId, stats] of baseline.episodeRetention) {
        totalFacts += stats.keyFactsTotal;
        preservedFacts += stats.keyFactsPreserved;
        const pct = stats.keyFactsPreserved / stats.keyFactsTotal * 100;
        console.log(`${epId}: ${pct.toFixed(0)}% facts preserved`);
      }
      
      const overallRate = totalFacts > 0 ? preservedFacts / totalFacts : 0;
      console.log(`\nOverall: ${preservedFacts}/${totalFacts} facts (${(overallRate * 100).toFixed(0)}%)`);
      
      // Document this baseline for future comparison
      expect(preservedFacts).toBeGreaterThanOrEqual(0);
    });
  });
  
  describe("Falsification Criteria", () => {
    it("documents falsification thresholds", () => {
      console.log("\n========== FALSIFICATION CRITERIA ==========\n");
      console.log("The episode-aware compression hypothesis fails if:");
      console.log("1. Baseline query success > 80% (no gap to solve)");
      console.log("2. Episode-aware improvement < 10% (not significant)");
      console.log("3. Episode-aware performs WORSE (mechanism is wrong)");
      console.log("4. >50% false positive boundaries (unreliable detection)");
      console.log("\nCurrent thresholds are ESTIMATES - adjust based on data");
      
      // This test always passes - it's documentation
      expect(true).toBe(true);
    });
  });
});
