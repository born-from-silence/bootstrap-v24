/**
 * Forgetting Simulation Engine
 * 
 * Simulates long-running agent session with memory pressure.
 * Tests which pruning strategy best preserves task-critical insights.
 */

import type { MemoryTrace, Task, Step, SimulationResult, PruningStrategy } from "./types";

interface SimState {
  memories: Map<string, MemoryTrace>;
  currentTokens: number;
  appliedInsights: Set<string>;
  retrievedThisStep: Set<string>;
}

export function runSimulation(
  task: Task,
  strategy: PruningStrategy,
  capacity: number = 1000,  // Max tokens
  memoryGrowth: number = 0.3  // New memories per step
): SimulationResult {
  const state: SimState = {
    memories: new Map(),
    currentTokens: 0,
    appliedInsights: new Set(),
    retrievedThisStep: new Set()
  };
  
  let stepCount = 0;
  let prunedCount = 0;
  let valuableLost = 0;
  
  // Pre-create insight memories for required insights
  const baseTime = Date.now();
  for (let i = 0; i < task.requiredInsights.length; i++) {
    const insightId = task.requiredInsights[i];
    const mem: MemoryTrace = {
      id: insightId,
      content: `Critical insight ${insightId}`,
      category: "insight",
      createdAt: baseTime - (task.requiredInsights.length - i) * 1000,  // Stagger creation times
      lastRetrieved: 0,
      retrievalCount: 0,
      applicationCount: 0,
      tokenEstimate: 30
    };
    state.memories.set(insightId, mem);
    state.currentTokens += mem.tokenEstimate;
  }
  
  for (const step of task.steps) {
    stepCount++;
    state.retrievedThisStep.clear();
    
    // 1. Generate new step memories (simulating incoming context)
    const newMemories = generateStepMemories(step, stepCount, memoryGrowth);
    for (const mem of newMemories) {
      state.memories.set(mem.id, mem);
      state.currentTokens += mem.tokenEstimate;
    }
    
    // 2. Simulate retrieval based on relevance
    simulateRetrieval(state, step, task.requiredInsights);
    
    // 3. Check if applicable insights were retrieved and can be applied
    if (step.applicableInsights && step.applicableInsights.length > 0) {
      for (const insightId of step.applicableInsights) {
        const mem = state.memories.get(insightId);
        if (mem && state.retrievedThisStep.has(insightId)) {
          mem.applicationCount++;
          state.appliedInsights.add(insightId);
        }
      }
    }
    
    // 4. Prune if over capacity
    if (state.currentTokens > capacity) {
      const toRemove = strategy.selectForPruning(
        Array.from(state.memories.values()),
        state.currentTokens - capacity
      );
      
      for (const id of toRemove) {
        const mem = state.memories.get(id);
        if (mem) {
          if (task.requiredInsights.includes(id) && !state.appliedInsights.has(id)) {
            valuableLost++;  // Lost a needed insight before it could be applied
          }
          state.memories.delete(id);
          state.currentTokens -= mem.tokenEstimate;
          prunedCount += mem.tokenEstimate;
        }
      }
    }
  }
  
  // Calculate final metrics
  const noiseRetained = Array.from(state.memories.values())
    .filter(m => m.category === "noise").length;
  
  const completionRate = task.requiredInsights
    .filter(id => state.appliedInsights.has(id)).length / task.requiredInsights.length;
  
  return {
    strategyName: strategy.name,
    totalSteps: stepCount,
    tokensPruned: prunedCount,
    valuableMemoriesLost: valuableLost,
    noiseRetained,
    taskCompletionRate: completionRate
  };
}

function generateStepMemories(step: Step, stepNum: number, count: number): MemoryTrace[] {
  const memories: MemoryTrace[] = [];
  const baseTime = Date.now() + stepNum * 100;  // Ensure forward time progression
  
  // Add some "noise" (context that's not useful)
  const numNoise = 3;  // Fixed noise per step
  for (let i = 0; i < numNoise; i++) {
    memories.push({
      id: `step${stepNum}-noise${i}`,
      content: `Context detail ${i} from step ${stepNum}`,
      category: "noise",
      createdAt: baseTime + i,
      lastRetrieved: 0,
      retrievalCount: 0,
      applicationCount: 0,
      tokenEstimate: 50
    });
  }
  
  return memories;
}

function simulateRetrieval(
  state: SimState,
  step: Step,
  requiredInsights: string[]
): string[] {
  const retrieved: string[] = [];
  
  // Retrieve relevant memories based on category match
  for (const [id, mem] of state.memories) {
    const isRelevant = step.relevantCategories.includes(mem.category);
    const isRequired = requiredInsights.includes(id);
    
    if (isRelevant || isRequired) {
      mem.retrievalCount++;
      mem.lastRetrieved = Date.now();
      state.retrievedThisStep.add(id);
      retrieved.push(id);
    }
  }
  
  return retrieved;
}
