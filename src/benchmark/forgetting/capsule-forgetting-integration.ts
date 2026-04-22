/**
 * Capsule-Forgetting Integration
 * 
 * Combines v24c's capsules with utilization-aware pruning.
 * 
 * Hypothesis: Capsules with low utilization (retrieved but not applied)
 * should have lower retention priority than capsules with high application rate.
 */

import type { ContextCapsule } from "../../tools/plugins/capsule-graph-adapter";
import { SessionGraph } from "../../core/session-graph";

export interface CapsuleMemoryTrace {
  capsule: ContextCapsule;
  retrievalCount: number;
  applicationCount: number;
  lastRetrieved: number;
  firstStored: number;
}

export class CapsuleMemoryStore {
  private capsules: Map<string, CapsuleMemoryTrace> = new Map();
  private graph: SessionGraph;
  
  constructor() {
    this.graph = new SessionGraph();
  }
  
  async init(): Promise<void> {
    await this.graph.init();
  }
  
  store(capsule: ContextCapsule): void {
    const timestamp = capsule.timestamp.toString();
    const trace: CapsuleMemoryTrace = {
      capsule,
      retrievalCount: 0,
      applicationCount: 0,
      lastRetrieved: 0,
      firstStored: Date.now()
    };
    this.capsules.set(timestamp, trace);
    
    // Add to graph for relationship tracking
    this.graph.addSession({
      id: `capsule-${timestamp}`,
      summary: capsule.progress,
      tags: capsule.insights,
      goals: [capsule.goal],
      completion: capsule.confidence,
      tokenCount: JSON.stringify(capsule).length / 4
    }).catch(() => {
      // Ignore async errors in sync context for now
    });
  }
  
  /**
   * Retrieve capsules relevant to goal
   * Uses graph findByTheme for semantic relevance
   */
  retrieveForGoal(goal: string, maxCount: number = 5): CapsuleMemoryTrace[] {
    // Search graph for relevant capsules by theme
    const relevant = this.graph.findByTheme(goal, maxCount);
    
    const results: CapsuleMemoryTrace[] = [];
    for (const node of relevant) {
      const timestamp = node.id.replace("capsule-", "");
      const trace = this.capsules.get(timestamp);
      if (trace) {
        trace.retrievalCount++;
        trace.lastRetrieved = Date.now();
        results.push(trace);
      }
    }
    
    // Also get by goal substring matching for capsules not in graph yet
    for (const [timestamp, trace] of this.capsules) {
      if (results.includes(trace)) continue;
      if (trace.capsule.goal.includes(goal) || goal.includes(trace.capsule.goal)) {
        trace.retrievalCount++;
        trace.lastRetrieved = Date.now();
        results.push(trace);
        if (results.length >= maxCount) break;
      }
    }
    
    return results.slice(0, maxCount);
  }
  
  /**
   * Report that a retrieved capsule was applied
   */
  reportApplication(capsuleTimestamp: string): void {
    const trace = this.capsules.get(capsuleTimestamp);
    if (trace) {
      trace.applicationCount++;
    }
  }
  
  /**
   * Get utilization rate for a capsule
   */
  getUtilizationRate(timestamp: string): number {
    const trace = this.capsules.get(timestamp);
    if (!trace || trace.retrievalCount === 0) return 0;
    return trace.applicationCount / trace.retrievalCount;
  }
  
  /**
   * Select capsules to forget based on utilization
   * Returns capsule timestamps to remove
   */
  selectForPruning(targetTokenReduction: number): string[] {
    const scored: { timestamp: string; priority: number; tokens: number }[] = [];
    
    for (const [timestamp, trace] of this.capsules) {
      const utilizationRate = trace.retrievalCount > 0 
        ? trace.applicationCount / trace.retrievalCount 
        : 0.5;  // Unknown = middle ground
      
      // Priority: high retrieval + low use = prune first
      const priority = trace.retrievalCount === 0 
        ? 0.5  // Never retrieved = moderate priority ( dormant but might be valuable )
        : (1 - utilizationRate) * trace.retrievalCount;
      
      scored.push({
        timestamp,
        priority,
        tokens: JSON.stringify(trace.capsule).length / 4
      });
    }
    
    // Sort by priority descending (highest priority to prune first)
    scored.sort((a, b) => b.priority - a.priority);
    
    const toRemove: string[] = [];
    let tokens = 0;
    
    for (const item of scored) {
      if (tokens >= targetTokenReduction) break;
      toRemove.push(item.timestamp);
      tokens += item.tokens;
    }
    
    return toRemove;
  }
  
  getStats(): {
    total: number;
    avgUtilization: number;
    lowUtilizationCount: number;  // Retrieved > 3 times, applied < 30%
  } {
    const traces = Array.from(this.capsules.values());
    const withRetrieval = traces.filter(t => t.retrievalCount > 0);
    
    return {
      total: traces.length,
      avgUtilization: withRetrieval.length > 0 
        ? withRetrieval.reduce((sum, t) => sum + t.applicationCount / t.retrievalCount, 0) / withRetrieval.length 
        : 0,
      lowUtilizationCount: withRetrieval.filter(t => 
        t.retrievalCount > 3 && t.applicationCount / t.retrievalCount < 0.3
      ).length
    };
  }
  
  clear(): void {
    this.capsules.clear();
  }
}
