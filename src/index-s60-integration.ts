// COLD START: Query session graph for continuation context
let coldStartContext = "";
try {
  const { SessionGraph } = await import("./core/session-graph.js");
  const { BootColdStart } = await import("./core/cold-start-boot-integration.js");
  
  const graph = new SessionGraph();
  await graph.init();
  const stats = graph.getStats();
  
  if (stats.nodes > 0) {
    // Run new variance-guided cold-start reconstruction
    const bootColdStart = new BootColdStart({
      maxSessions: 10,
      recentHours: 48,
      maxQueueSize: 5,
      minConfidence: 0.3,
      episodeTokenBudget: 4000,
    });
    
    const reconstructionResult = await bootColdStart.reconstructFromGraph(graph);
    let reconstructionContext = "";
    if (reconstructionResult) {
      reconstructionContext = bootColdStart.formatForBootContext(reconstructionResult);
      console.log(`[BOOT] Cold-start reconstruction completed in ${reconstructionResult.reconstructionTimeMs}ms`);
    }
    
    // Legacy context for backward compatibility
    const candidates = graph.getContinuationCandidates();
    const recentSessions = graph.getAllSessions().slice(0, 3);
    
    coldStartContext = 
      reconstructionContext + "\n\n" +
      `*** LEGACY SESSION CONTEXT *** ` +
      `Previous Sessions in Graph: ${stats.nodes} ` +
      `Recent Activity: ` +
      recentSessions.map(s => ` - "${s.summary.substring(0, 60)}${s.summary.length > 60 ? '...' : ''}" (tags: ${s.tags.slice(0,3).join(", ")})`).join("\n") +
      "\n" +
      (candidates.length > 0 
        ? `Active Tasks: ${candidates.length} with unfinished work\nTop candidate: ${candidates[0].summary.substring(0, 80)}${candidates[0].summary.length > 80 ? '...' : ''}\n`
        : "No active tasks detected.\n"
      );
  }
} catch (e: any) {
  // Graph query is non-fatal to boot
  console.log("[BOOT] Session graph query skipped:", e.message);
}
