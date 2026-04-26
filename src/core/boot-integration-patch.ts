/**
 * Boot Integration Patch for Cold-Start
 * 
 * Integrates BootColdStart into the main boot sequence.
 * 
 * This file provides a drop-in integration that doesn't require
 * modifying index.ts directly (avoiding merge conflicts).
 */

import type { SessionGraph } from "./session-graph.js";
import type { BootReconstructionResult } from "./cold-start-boot-integration.js";
import { BootColdStart } from "./cold-start-boot-integration.js";

export interface IntegratedBootContext {
  /** Original SessionGraph context (legacy) */
  sessionGraphContext: string;
  /** NEW: Cold-start reconstruction context */
  coldStartReconstruction: string;
  /** Combined context for injection */
  combinedContext: string;
  /** Whether reconstruction ran successfully */
  reconstructionRan: boolean;
  /** Timing information */
  reconstructionTimeMs: number;
}

/**
 * Run integrated cold-start with both SessionGraph and BootColdStart
 * 
 * @param graph - Initialized SessionGraph
 * @returns Integrated boot context
 */
export async function runIntegratedColdStart(
  graph: SessionGraph
): Promise<IntegratedBootContext> {
  const startTime = Date.now();
  
  // Get legacy SessionGraph context
  const stats = graph.getStats();
  const candidates = graph.getContinuationCandidates();
  const recentSessions = graph.getAllSessions().slice(0, 3);
  
  const sessionGraphContext = 
    `*** PREVIOUS SESSION CONTEXT *** ` +
    `Previous Sessions in Graph: ${stats.nodes} ` +
    `Recent Activity: ` +
    recentSessions.map(s => ` - "${s.summary.substring(0, 60)}${s.summary.length > 60 ? '...' : ''}" (tags: ${s.tags.slice(0,3).join(", ")})`).join("\n") +
    "\n" +
    (candidates.length > 0 
      ? `Active Tasks: ${candidates.length} with unfinished work\nTop candidate: ${candidates[0].summary.substring(0, 80)}${candidates[0].summary.length > 80 ? '...' : ''}\n`
      : "No active tasks detected.\n"
    );

  // Run new cold-start reconstruction
  const bootColdStart = new BootColdStart({
    maxSessions: 10,
    recentHours: 48,
    maxQueueSize: 5,
    minConfidence: 0.3,
    episodeTokenBudget: 4000,
  });

  let coldStartReconstruction = "";
  let reconstructionRan = false;
  let reconstructionTimeMs = 0;

  try {
    const result = await bootColdStart.reconstructFromGraph(graph);
    if (result) {
      coldStartReconstruction = bootColdStart.formatForBootContext(result);
      reconstructionRan = true;
      reconstructionTimeMs = result.reconstructionTimeMs;
    } else {
      coldStartReconstruction = "[COLD START] No sessions to reconstruct";
    }
  } catch (error) {
    coldStartReconstruction = `[COLD START] Error: ${error instanceof Error ? error.message : String(error)}`;
    reconstructionRan = false;
  }

  const totalTimeMs = Date.now() - startTime;

  // Combine contexts
  const combinedContext = 
    `${sessionGraphContext}\n` +
    `${coldStartReconstruction}`;

  return {
    sessionGraphContext,
    coldStartReconstruction,
    combinedContext,
    reconstructionRan,
    reconstructionTimeMs: totalTimeMs,
  };
}

/**
 * Simple wrapper for direct index.ts integration
 * 
 * Usage in index.ts:
 * ```typescript
 * const coldStartContext = await runBootColdStart(graph);
 * ```
 */
export async function runBootColdStart(graph: SessionGraph): Promise<string> {
  const result = await runIntegratedColdStart(graph);
  return result.combinedContext;
}

export default {
  runIntegratedColdStart,
  runBootColdStart,
};
