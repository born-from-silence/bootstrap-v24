/**
 * Pruning Strategy Implementations
 * 
 * Comparing:
 * 1. FIFO (oldest first) - baseline
 * 2. LRU (least recently used) - database caching approach
 * 3. Utilization-based (high retrieval, low application = prune first)
 * 4. Hybrid (age + utilization)
 */

import type { MemoryTrace, PruningStrategy } from "./types";

export const strategies: PruningStrategy[] = [
  {
    name: "fifo",
    selectForPruning(memories, targetReduction) {
      // Sort by creation time, oldest first
      const sorted = [...memories].sort((a, b) => a.createdAt - b.createdAt);
      const toRemove: string[] = [];
      let tokens = 0;
      for (const m of sorted) {
        if (tokens >= targetReduction) break;
        toRemove.push(m.id);
        tokens += m.tokenEstimate;
      }
      return toRemove;
    }
  },
  
  {
    name: "lru",
    selectForPruning(memories, targetReduction) {
      // Sort by last access, least recent first
      const sorted = [...memories].sort((a, b) => a.lastRetrieved - b.lastRetrieved);
      const toRemove: string[] = [];
      let tokens = 0;
      for (const m of sorted) {
        if (tokens >= targetReduction) break;
        toRemove.push(m.id);
        tokens += m.tokenEstimate;
      }
      return toRemove;
    }
  },
  
  {
    name: "utilization",
    selectForPruning(memories, targetReduction) {
      // Priority = (1 - utilization_rate) * retrieval_count
      // High retrieval + low application = bad
      const scored = memories.map(m => ({
        id: m.id,
        tokens: m.tokenEstimate,
        priority: m.retrievalCount === 0 
          ? 0  // Never retrieved = dormant, not high priority to remove
          : (1 - m.applicationCount / m.retrievalCount) * m.retrievalCount
      }));
      
      // Sort by priority descending (remove highest first)
      scored.sort((a, b) => b.priority - a.priority);
      
      const toRemove: string[] = [];
      let tokens = 0;
      for (const item of scored) {
        if (tokens >= targetReduction) break;
        toRemove.push(item.id);
        tokens += item.tokens;
      }
      return toRemove;
    }
  },
  
  {
    name: "hybrid",
    selectForPruning(memories, targetReduction) {
      // Combine recency + utilization
      const now = Date.now();
      const scored = memories.map(m => {
        const age = now - m.createdAt;
        const utilization = m.retrievalCount > 0 
          ? m.applicationCount / m.retrievalCount 
          : 0.5;  // Unknown = middle ground
        const recency = m.lastRetrieved > 0 
          ? 1 / (1 + (now - m.lastRetrieved) / 1000)  // Decay with time
          : 0;
        
        // Combined score: prefer removing old + low utilization + not recently used
        const priority = (age / 10000) * (1 - utilization) * (1 - recency);
        
        return { id: m.id, tokens: m.tokenEstimate, priority };
      });
      
      scored.sort((a, b) => b.priority - a.priority);
      
      const toRemove: string[] = [];
      let tokens = 0;
      for (const item of scored) {
        if (tokens >= targetReduction) break;
        toRemove.push(item.id);
        tokens += item.tokens;
      }
      return toRemove;
    }
  }
];
