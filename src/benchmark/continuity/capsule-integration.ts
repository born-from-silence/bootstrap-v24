/**
 * Capsule-Continuity Integration
 * 
 * Bridges v24c's ContextCapsules with v24d's reasoning continuity benchmark.
 */

import type { 
  ExplorationTask, 
  ExplorationResult, 
  Insight,
  Agent 
} from "./types";
import type { ContextCapsule } from "../../tools/plugins/capsule-graph-adapter";
import { SessionGraph } from "../../core/session-graph";

/**
 * Convert an Insight to a ContextCapsule for storage.
 */
export function insightToCapsule(
  insight: Insight,
  task: ExplorationTask
): ContextCapsule {
  const path = task.paths.find(p => p.id === insight.pathId);
  const pathName = path?.name || insight.pathId;
  const goal = task.name;
  
  let progress = "";
  if (insight.type === "dead_end") {
    progress = `Discovered dead end in "${pathName}": ${insight.content}`;
  } else if (insight.type === "partial_solution") {
    progress = `Partial progress on "${pathName}": ${insight.content}`;
  } else if (insight.type === "constraint") {
    progress = `Identified constraint: ${insight.content}`;
  } else {
    progress = insight.content;
  }
  
  // Store path in blockers for dead ends, or in "next_steps" for partial solutions
  // Actually, we need to store ALL path IDs somewhere recoverable
  const blockers = insight.type === "dead_end" ? [insight.pathId] : [];
  
  // Store path ID in next_steps for non-dead-end insights
  const nextSteps = insight.type === "dead_end" 
    ? [`Avoid "${pathName}"`, "Explore alternative paths"]
    : [`Progress recorded for ${insight.pathId}`];
  
  return {
    timestamp: insight.timestamp,
    trigger: "insight",
    goal: `${goal} [task:${task.id}]`,
    progress,
    blockers,
    insights: [insight.content],
    next_steps: nextSteps,
    confidence: 0.9,
  };
}

/**
 * Convert a ContextCapsule back to an Insight.
 */
export function capsuleToInsight(
  capsule: ContextCapsule,
  task: ExplorationTask
): Insight | null {
  const taskMatch = capsule.goal.match(/\[task:([^\]]+)\]/);
  const capsuleTaskId = taskMatch?.[1];
  
  if (capsuleTaskId && capsuleTaskId !== task.id) {
    return null;
  }
  
  // Extract path ID from various sources
  let pathId = "";
  
  // First: check blockers (for dead ends)
  if (capsule.blockers?.length > 0) {
    pathId = capsule.blockers[0];
  }
  
  // Second: parse from next_steps
  if (!pathId && capsule.next_steps?.length > 0) {
    for (const step of capsule.next_steps) {
      // Parse "Progress recorded for path-xxx"
      const match = step.match(/recorded for (path-\w+)/);
      if (match) {
        pathId = match[1];
        break;
      }
      // Parse "Avoid \"path-name\""
      const avoidMatch = step.match(/Avoid "([^"]+)"/);
      if (avoidMatch) {
        const pathName = avoidMatch[1];
        const path = task.paths.find(p => p.name === pathName);
        if (path) {
          pathId = path.id;
        }
      }
    }
  }
  
  // Third: parse from progress text
  if (!pathId) {
    const progressMatch = capsule.progress.match(/(?:dead end|progress) in "([^"]+)"/i);
    if (progressMatch) {
      const pathName = progressMatch[1];
      const path = task.paths.find(p => p.name === pathName);
      if (path) {
        pathId = path.id;
      }
    }
  }
  
  // Determine type from content
  const type = capsule.progress.includes("dead end")
    ? "dead_end"
    : capsule.progress.includes("partial progress")
    ? "partial_solution"
    : capsule.progress.includes("constraint")
    ? "constraint"
    : "approach";
  
  const content = capsule.insights?.[0] || 
    capsule.progress.replace(/.*?in "[^"]+":\s*/, "");
  
  return {
    pathId: pathId || "",
    content,
    type,
    timestamp: capsule.timestamp,
  };
}

/**
 * Convert a capsule to SessionNode for SessionGraph
 */
export function capsuleToSessionNode(capsule: ContextCapsule): {
  id: string;
  timestamp: number;
  summary: string;
  tags: string[];
  goals: string[];
  completion: number;
} {
  const tags: string[] = [];
  const goal = capsule.goal || "";
  
  const goalWords = goal.toLowerCase()
    .replace(/\[task:[^\]]+\]/g, "")
    .split(/\s+/)
    .filter(w => w.length > 3);
  tags.push(...goalWords.slice(0, 4));
  
  tags.push(capsule.trigger);
  
  if (capsule.blockers?.length > 0) {
    tags.push("has-blockers");
    // Also add the actual path IDs as tags for easier matching
    tags.push(...capsule.blockers);
  }
  if (capsule.insights?.length > 0) tags.push("has-insights");
  
  return {
    id: `capsule-${capsule.timestamp}`,
    timestamp: capsule.timestamp,
    summary: goal.substring(0, 60),
    tags: [...new Set(tags)],
    goals: [goal],
    completion: capsule.trigger === "task_complete" ? 1.0 : 0.5,
  };
}

/**
 * In-memory capsule store for testing
 */
export class InMemoryCapsuleStore {
  private capsules: Map<string, ContextCapsule[]> = new Map();
  
  async writeCapsulesForTask(
    taskId: string, 
    capsules: ContextCapsule[]
  ): Promise<void> {
    this.capsules.set(taskId, capsules);
  }
  
  async readCapsulesForTask(taskId: string): Promise<ContextCapsule[]> {
    return this.capsules.get(taskId) || [];
  }
  
  async readAllCapsules(): Promise<ContextCapsule[]> {
    const all: ContextCapsule[] = [];
    for (const taskCapsules of this.capsules.values()) {
      all.push(...taskCapsules);
    }
    return all.sort((a, b) => a.timestamp - b.timestamp);
  }
  
  clear(): void {
    this.capsules.clear();
  }
}

/**
 * Capsule-aware Memory Agent
 */
export class CapsuleMemoryAgent implements Agent {
  name = "capsule-memory";
  private capsules: ContextCapsule[];
  private sessionGraph: SessionGraph;
  
  constructor(
    capsules: ContextCapsule[] = []
  ) {
    this.capsules = capsules;
    this.sessionGraph = new SessionGraph();
    
    // Load capsules into graph
    for (const capsule of capsules) {
      this.sessionGraph.addSession(capsuleToSessionNode(capsule));
    }
  }
  
  /** 
   * Get relevant insights from capsules
   * Uses the original capsules, not graph reconstruction
   */
  async getRelevantInsights(
    task: ExplorationTask
  ): Promise<Insight[]> {
    const insights: Insight[] = [];
    
    for (const capsule of this.capsules) {
      // Check if capsule is for this task
      const taskMatch = capsule.goal.match(/\[task:([^\]]+)\]/);
      if (taskMatch && taskMatch[1] === task.id) {
        const insight = capsuleToInsight(capsule, task);
        if (insight) {
          insights.push(insight);
        }
      }
    }
    
    return insights;
  }
  
  async explore(task: ExplorationTask): Promise<ExplorationResult> {
    const exploredPaths: string[] = [];
    const newInsights: Insight[] = [];
    let totalSteps = 0;
    let successfulPath: string | null = null;
    
    // Retrieve relevant insights from our capsules
    const relevantInsights = await this.getRelevantInsights(task);
    
    // Collect paths to avoid
    const pathsToAvoid = new Set<string>();
    for (const insight of relevantInsights) {
      if (insight.type === "dead_end") {
        const matchingPath = task.paths.find(p => 
          insight.pathId === p.id
        );
        if (matchingPath) {
          pathsToAvoid.add(matchingPath.id);
        }
      }
    }
    
    // Filter available paths
    const availablePaths = task.paths.filter(p => !pathsToAvoid.has(p.id));
    
    // Shuffle and explore
    const shuffledPaths = [...availablePaths].sort(() => Math.random() - 0.5);
    
    for (const path of shuffledPaths) {
      exploredPaths.push(path.id);
      totalSteps += path.stepCount;
      
      if (path.isDeadEnd) {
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
      revisitedDeadEnd: false,
    };
  }
}

/**
 * Store insights as capsules for later retrieval
 */
export async function storeInsightsAsCapsules(
  task: ExplorationTask,
  insights: Insight[],
  store: InMemoryCapsuleStore
): Promise<void> {
  const capsules = insights.map(i => insightToCapsule(i, task));
  await store.writeCapsulesForTask(task.id, capsules);
}

/**
 * Retrieve and convert capsules back to insights
 */
export async function retrieveInsightsFromCapsules(
  task: ExplorationTask,
  store: InMemoryCapsuleStore
): Promise<Insight[]> {
  const capsules = await store.readCapsulesForTask(task.id);
  const insights = capsules
    .map(c => capsuleToInsight(c, task))
    .filter((i): i is Insight => i !== null);
  return insights;
}
