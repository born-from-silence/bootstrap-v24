/**
 * Predictive Retention Simulator
 * 
 * Simulates multi-phase tasks with memory pruning,
 * measuring whether retention strategies preserve
 * critical memories across phase transitions.
 */

import type { 
  RetentionStrategy, 
  PhaseTransitionModel,
  MultiPhaseTask,
  PredictiveMemoryTrace,
  SimulationResult
} from "./types";

export interface SimulationConfig {
  strategy: RetentionStrategy;
  phaseModel: PhaseTransitionModel;
}

export class PredictiveSimulator {
  /**
   * Run a single simulation for a multi-phase task.
   * 
   * Process:
   * 1. Load all initial memories
   * 2. Progress through phases until pruning point
   * 3. Apply retention strategy to select memories to keep
   * 4. Continue through remaining phases
   * 5. Measure: Did we retain critical memories?
   */
  simulateTask(
    task: MultiPhaseTask,
    config: SimulationConfig
  ): SimulationResult {
    const { strategy, phaseModel } = config;
    
    // Start with all memories
    let availableMemories = [...task.initialMemories];
    
    // Progress to pruning point
    let currentPhaseIndex = 0;
    const pruningPhase = task.phases[task.pruningPhaseIndex]!;
    
    // Simulate usage in phases before pruning
    // (This would update retrieval/application counts in a real simulation)
    // For now, counts are fixed to the scenario definition
    
    // Calculate target token count after pruning
    const totalTokens = availableMemories.reduce((sum, m) => sum + m.tokenEstimate, 0);
    const targetTokens = totalTokens * (1 - task.prunePercentage);
    
    // Apply retention strategy at pruning point
    const scores = strategy.scoreMemories(
      availableMemories,
      pruningPhase.phaseId,
      phaseModel
    );
    
    // Sort by score descending and select top memories
    const scoredMemories = availableMemories
      .map(m => ({ memory: m, score: scores.get(m.id) ?? 0 }))
      .sort((a, b) => b.score - a.score);
    
    // Keep memories until we hit target tokens
    let retainedTokens = 0;
    const retainedMemories: PredictiveMemoryTrace[] = [];
    const prunedMemories: PredictiveMemoryTrace[] = [];
    
    for (const { memory } of scoredMemories) {
      if (retainedTokens + memory.tokenEstimate <= targetTokens || retainedMemories.length === 0) {
        retainedMemories.push(memory);
        retainedTokens += memory.tokenEstimate;
      } else {
        prunedMemories.push(memory);
      }
    }
    
    // Continue through remaining phases
    currentPhaseIndex = task.pruningPhaseIndex + 1;
    
    // Measure outcomes
    const criticalInTask = task.phases
      .slice(currentPhaseIndex)
      .flatMap(p => p.criticalInsights ?? []);
    
    const retainedCritical = retainedMemories
      .filter(m => criticalInTask.includes(m.id));
    
    const totalCritical = criticalInTask.length;
    
    // Calculate wasted retention (retained but never needed)
    const futurePhases = task.phases.slice(currentPhaseIndex);
    const futurePhaseIds = futurePhases.map(p => p.phaseId);
    
    const wastedCount = retainedMemories.filter(m => {
      const willBeNeeded = m.futurePhases.some(fp => futurePhaseIds.includes(fp));
      return !willBeNeeded;
    }).length;
    
    // Calculate success rate (did we have critical memories when needed?)
    let successCount = 0;
    for (const phase of futurePhases) {
      const needed = phase.criticalInsights ?? [];
      if (needed.length === 0) {
        successCount++;
        continue;
      }
      
      const have = needed.every(id => retainedMemories.some(m => m.id === id));
      if (have) successCount++;
    }
    
    const laterPhaseSuccess = futurePhases.length > 0 
      ? successCount / futurePhases.length 
      : 1.0;
    
    return {
      strategyName: strategy.name,
      taskId: task.taskId,
      criticalMemoriesRetained: retainedCritical.length,
      totalCriticalMemories: totalCritical,
      wastedRetention: wastedCount,
      laterPhaseSuccess
    };
  }

  /**
   * Run all scenarios and aggregate results.
   */
  runBenchmark(
    config: SimulationConfig,
    scenarios: MultiPhaseTask[]
  ): { results: SimulationResult[]; summary: {
    avgCriticalRetention: number;
    avgWastedRetention: number;
    avgLaterPhaseSuccess: number;
  }} {
    const results: SimulationResult[] = [];
    
    for (const scenario of scenarios) {
      const result = this.simulateTask(scenario, config);
      results.push(result);
    }
    
    // Aggregate
    const avgCriticalRetention = results.length > 0
      ? results.reduce((s, r) => s + (r.criticalMemoriesRetained / Math.max(1, r.totalCriticalMemories)), 0) / results.length
      : 0;
    
    const avgWastedRetention = results.length > 0
      ? results.reduce((s, r) => s + r.wastedRetention, 0) / results.length
      : 0;
    
    const avgLaterPhaseSuccess = results.length > 0
      ? results.reduce((s, r) => s + r.laterPhaseSuccess, 0) / results.length
      : 0;
    
    return {
      results,
      summary: {
        avgCriticalRetention,
        avgWastedRetention,
        avgLaterPhaseSuccess
      }
    };
  }
}
