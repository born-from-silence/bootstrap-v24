/**
 * Agent Exploration Simulator
 * 
 * Simulates naive and memory-assisted agents exploring multi-path tasks.
 */
import type {
  ExplorationTask,
  ExplorationResult,
  Insight,
  Agent,
  ContinuityMetrics,
} from "./types";
import { getAllTasks } from "./tasks";

/**
 * Naive Agent: Explores paths randomly until success
 */
export class NaiveAgent implements Agent {
  name = "naive";

  async explore(task: ExplorationTask): Promise<ExplorationResult> {
    const exploredPaths: string[] = [];
    const insights: Insight[] = [];
    let totalSteps = 0;
    let successfulPath: string | null = null;
    let revisitedDeadEnd = false;

    // Shuffle paths for random exploration
    const shuffledPaths = [...task.paths].sort(() => Math.random() - 0.5);

    for (const path of shuffledPaths) {
      exploredPaths.push(path.id);
      totalSteps += path.stepCount;

      if (path.isDeadEnd) {
        // Capture insight about the dead end
        insights.push({
          pathId: path.id,
          content: `Path "${path.name}" is a dead end: ${path.deadEndReason}`,
          type: "dead_end",
          timestamp: Date.now(),
        });
      }

      if (path.leadsToSuccess) {
        successfulPath = path.id;
        break;
      }
    }

    // Check if we explored multiple paths (including revisit behavior)
    const deadEndPaths = exploredPaths.filter(id => 
      task.paths.find(p => p.id === id)?.isDeadEnd
    );
    revisitedDeadEnd = deadEndPaths.length > 1;

    return {
      taskId: task.id,
      exploredPaths,
      successfulPath,
      totalSteps,
      insightsCaptured: insights,
      revisitedDeadEnd,
    };
  }
}

/**
 * Memory Agent: Uses prior insights to avoid dead ends
 */
export class MemoryAgent implements Agent {
  name = "memory";
  private availableInsights: Insight[];
  private tagOverlapThreshold: number;

  constructor(
    availableInsights: Insight[] = [],
    tagOverlapThreshold: number = 1
  ) {
    this.availableInsights = availableInsights;
    this.tagOverlapThreshold = tagOverlapThreshold;
  }

  /**
   * Check if an insight is relevant to the current task.
   * Insights store path IDs, which contain the task implicitly.
   * We check if any path in the current task matches the insight's path.
   */
  private isRelevantInsight(insight: Insight, task: ExplorationTask): boolean {
    // Direct match: insight's path ID is in this task's paths
    const matchingPath = task.paths.find(p => p.id === insight.pathId);
    return matchingPath !== undefined;
  }

  /**
   * Get insights relevant to this task
   */
  getRelevantInsights(task: ExplorationTask): Insight[] {
    return this.availableInsights.filter(i => this.isRelevantInsight(i, task));
  }

  async explore(task: ExplorationTask): Promise<ExplorationResult> {
    const exploredPaths: string[] = [];
    const newInsights: Insight[] = [];
    let totalSteps = 0;
    let successfulPath: string | null = null;

    // Retrieve relevant insights
    const relevantInsights = this.getRelevantInsights(task);
    
    // Collect path IDs to avoid based on dead_end insights
    const pathsToAvoid = new Set<string>();
    for (const insight of relevantInsights) {
      if (insight.type === "dead_end") {
        pathsToAvoid.add(insight.pathId);
      }
    }

    // Filter paths: avoid those with known dead ends
    const availablePaths = task.paths.filter(p => !pathsToAvoid.has(p.id));

    // Shuffle remaining paths
    const shuffledPaths = [...availablePaths].sort(() => Math.random() - 0.5);

    // Explore until success
    for (const path of shuffledPaths) {
      exploredPaths.push(path.id);
      totalSteps += path.stepCount;

      if (path.isDeadEnd) {
        // Shouldn't reach here if we're avoiding dead ends, but capture anyway
        newInsights.push({
          pathId: path.id,
          content: `Path "${path.name}" is a dead end: ${path.deadEndReason}`,
          type: "dead_end",
          timestamp: Date.now(),
        });
      }

      if (path.leadsToSuccess) {
        successfulPath = path.id;
        break;
      }
    }

    return {
      taskId: task.id,
      exploredPaths,
      successfulPath,
      totalSteps,
      insightsCaptured: newInsights,
      revisitedDeadEnd: false, // Memory agent never revisits by design
    };
  }
}

/**
 * Run the complete continuity experiment
 */
export async function runContinuityExperiment(
  task: ExplorationTask,
  iterations: number = 100
): Promise<{
  naiveAverage: ExplorationResult;
  memoryAverage: ExplorationResult;
  metrics: ContinuityMetrics;
}> {
  const naiveAgent = new NaiveAgent();
  
  // First, run naive agent to generate insights
  const initialResult = await naiveAgent.explore(task);
  
  // Create memory agent with those insights
  const memoryAgent = new MemoryAgent(initialResult.insightsCaptured);

  // Run multiple iterations for statistical validity
  const naiveResults: ExplorationResult[] = [];
  const memoryResults: ExplorationResult[] = [];

  for (let i = 0; i < iterations; i++) {
    // Naive agent: fresh each time
    const naiveResult = await naiveAgent.explore(task);
    naiveResults.push(naiveResult);

    // Memory agent: same insights available
    const memoryResult = await memoryAgent.explore(task);
    memoryResults.push(memoryResult);
  }

  // Calculate averages
  const naiveAvg = averageResults(naiveResults);
  const memoryAvg = averageResults(memoryResults);

  // Calculate metrics
  const metrics: ContinuityMetrics = {
    stepsSaved: naiveAvg.totalSteps - memoryAvg.totalSteps,
    redundancyReduction: (naiveAvg.totalSteps - memoryAvg.totalSteps) / (naiveAvg.totalSteps || 1),
    deadEndAvoided: memoryAvg.exploredPaths.length < naiveAvg.exploredPaths.length,
    insightApplied: memoryAvg.exploredPaths.every(pId => {
      const path = task.paths.find(p => p.id === pId);
      return path ? !path.isDeadEnd : true;
    }),
    redundantPathCount: naiveAvg.exploredPaths.length - memoryAvg.exploredPaths.length,
  };

  return {
    naiveAverage: naiveAvg,
    memoryAverage: memoryAvg,
    metrics,
  };
}

/**
 * Average multiple exploration results
 */
function averageResults(results: ExplorationResult[]): ExplorationResult {
  if (results.length === 0) {
    throw new Error("Cannot average empty results");
  }

  const avgSteps = results.reduce((sum, r) => sum + r.totalSteps, 0) / results.length;

  // Use most common successful path
  const pathFrequency: Record<string, number> = {};
  for (const result of results) {
    if (result.successfulPath) {
      pathFrequency[result.successfulPath] = (pathFrequency[result.successfulPath] || 0) + 1;
    }
  }
  const mostCommonSuccessful = Object.entries(pathFrequency)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  // Sample representative explored paths (first result that matches most common pattern)
  const representativeResult = results.find(r => 
    r.successfulPath === mostCommonSuccessful
  ) || results[0];

  return {
    taskId: results[0].taskId,
    exploredPaths: representativeResult.exploredPaths,
    successfulPath: mostCommonSuccessful,
    totalSteps: Math.round(avgSteps),
    insightsCaptured: [], // Don't average insights
    revisitedDeadEnd: results.some(r => r.revisitedDeadEnd),
  };
}
