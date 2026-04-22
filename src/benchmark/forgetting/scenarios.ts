/**
 * Test Scenarios for Forgetting Benchmark
 * 
 * Scenarios designed to stress-test different aspects of pruning.
 */

import type { Task, Step } from "./types";

export const scenarios = {
  /**
   * Scenario 1: Gradual Discovery
   * Agent explores paths, finds dead ends, eventually discovers solution.
   * Insights are scattered throughout and must be retained until needed.
   */
  gradualDiscovery(): Task {
    const steps: Step[] = [];
    
    // Phase 1: Explore and find insights 1-2 (steps 0-9)
    for (let i = 0; i < 10; i++) {
      steps.push({
        stepId: i,
        query: "Exploring auth options",
        relevantCategories: i === 5 || i === 8 ? ["insight"] : ["context"],
        applicableInsights: i === 5 ? ["insight-1"] : i === 8 ? ["insight-2"] : []
      });
    }
    
    // Phase 2: More exploration, find insights 3-4 (steps 10-19)
    for (let i = 10; i < 20; i++) {
      steps.push({
        stepId: i,
        query: "Exploring implementation details",
        relevantCategories: i === 15 || i === 18 ? ["insight"] : ["context"],
        applicableInsights: i === 15 ? ["insight-3"] : i === 18 ? ["insight-4"] : []
      });
    }
    
    // Phase 3: Apply all insights (step 20)
    steps.push({
      stepId: 20,
      query: "Implementing final solution",
      relevantCategories: ["insight"],
      applicableInsights: ["insight-1", "insight-2", "insight-3", "insight-4"]
    });
    
    return {
      id: "gradual-discovery",
      requiredInsights: ["insight-1", "insight-2", "insight-3", "insight-4"],
      steps
    };
  },
  
  /**
   * Scenario 2: Early Insights, Late Application
   * Insights found early but only needed at the very end.
   * Tests whether pruning preserves old-but-valuable memories.
   */
  earlyInsightsLateApplication(): Task {
    const steps: Step[] = [];
    
    // Step 0: Critical insight discovered
    steps.push({
      stepId: 0,
      query: "Found key constraint",
      relevantCategories: ["insight"],
      applicableInsights: []
    });
    
    // Long middle phase with lots of noise (steps 1-29)
    for (let i = 1; i < 30; i++) {
      steps.push({
        stepId: i,
        query: `Implementing feature ${i}`,
        relevantCategories: ["context"],
        applicableInsights: []
      });
    }
    
    // Final: Need the early insight
    steps.push({
      stepId: 30,
      query: "Final integration - need early constraint",
      relevantCategories: ["insight", "context"],
      applicableInsights: ["early-insight"]
    });
    
    return {
      id: "early-insights",
      requiredInsights: ["early-insight"],
      steps
    };
  },
  
  /**
   * Scenario 3: Insight Obsolescence
   * Insights are relevant in early phase but become obsolete.
   * Tests whether pruning correctly removes stale information.
   */
  insightObsolescence(): Task {
    const steps: Step[] = [];
    
    // Phase 1: v1 insights relevant (steps 0-9)
    const v1Insights = ["v1-insight-1", "v1-insight-2"];
    for (let i = 0; i < 10; i++) {
      steps.push({
        stepId: i,
        query: "Working on version 1",
        relevantCategories: ["insight"],
        applicableInsights: [v1Insights[i % 2]]
      });
    }
    
    // Phase 2: Pivoted to v2, v1 insights now obsolete (steps 10-19)
    const v2Insights = ["v2-insight-1", "v2-insight-2"];
    for (let i = 10; i < 20; i++) {
      steps.push({
        stepId: i,
        query: "Working on version 2 (completely different)",
        relevantCategories: ["insight", "v2-specific"],
        applicableInsights: [v2Insights[(i - 10) % 2]]
      });
    }
    
    // Final checkpoint: only v2 insights matter (step 20)
    steps.push({
      stepId: 20,
      query: "Final v2 implementation",
      relevantCategories: ["insight"],
      applicableInsights: v2Insights
    });
    
    return {
      id: "insight-obsolescence",
      requiredInsights: v2Insights,
      steps
    };
  }
};
