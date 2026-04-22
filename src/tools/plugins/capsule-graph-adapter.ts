/**
 * Capsule Graph Adapter
 * 
 * Purpose: Bridge v24c's ContextCapsules with v24d's SessionGraph
 * 
 * Hypothesis: Treating capsules as first-class graph nodes enables 
 * "reasoning continuity" queries - surfacing insights, not just sessions.
 * 
 * This addresses a gap in cold-start retrieval: we don't just need
 * "what was I working on" but "what do I need to know to continue reasoning."
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import { SessionGraph, type SessionNode, type SessionEdge } from "../../core/session-graph";

// Re-export capsule interface for type safety
export interface ContextCapsule {
  timestamp: number;
  trigger: "checkpoint" | "task_complete" | "error" | "insight" | "session_end";
  goal: string;
  progress: string;
  blockers: string[];
  insights: string[];
  next_steps: string[];
  confidence: number;
  session_file?: string;
}

/**
 * Convert a ContextCapsule to a SessionGraph node
 */
export function capsuleToSessionNode(capsule: ContextCapsule): SessionNode {
  const tags: string[] = [];
  
  // Extract keywords from goal
  const goalWords = capsule.goal.toLowerCase()
    .split(/\s+/)
    .filter(w => w.length > 3);
  tags.push(...goalWords.slice(0, 5));
  
  // Tag by trigger type
  tags.push(capsule.trigger);
  
  // Tag by confidence level
  if (capsule.confidence > 0.9) tags.push("high-confidence");
  else if (capsule.confidence > 0.7) tags.push("medium-confidence");
  else tags.push("low-confidence");
  
  // Tag by blocker presence
  if (capsule.blockers.length > 0) {
    tags.push("has-blockers");
  }
  
  // Tag by insight presence
  if (capsule.insights.length > 0) {
    tags.push("has-insights");
  }
  
  return {
    id: `capsule-${capsule.timestamp}`,
    timestamp: capsule.timestamp,
    summary: `${capsule.trigger}: ${capsule.goal.substring(0, 60)}${capsule.goal.length > 60 ? '...' : ''}`,
    tags: [...new Set(tags)],
    goals: capsule.goal ? [capsule.goal] : [],
    completion: capsule.trigger === "task_complete" ? 1.0 : 
                capsule.trigger === "error" ? 0.0 :
                capsule.progress.includes("complete") ? 0.8 : 0.5,
  };
}

/**
 * Compute edge between capsule nodes
 */
export function computeCapsuleEdge(
  source: ContextCapsule,
  target: ContextCapsule
): SessionEdge | null {
  const sourceNode = capsuleToSessionNode(source);
  const targetNode = capsuleToSessionNode(target);
  
  // Check for goal overlap
  const sourceGoals = new Set(source.goal.toLowerCase().split(/\s+/));
  const targetGoals = new Set(target.goal.toLowerCase().split(/\s+/));
  const goalOverlap = [...sourceGoals].filter(g => targetGoals.has(g)).length;
  
  // Check for insight inheritance
  const sourceInsights = new Set(source.insights.map(i => i.toLowerCase()));
  const targetProgress = target.progress.toLowerCase();
  const insightReference = [...sourceInsights].some(i => 
    targetProgress.includes(i.substring(0, 20))
  );
  
  // Temporal proximity (in hours)
  const hourDelta = Math.abs(target.timestamp - source.timestamp) / (1000 * 60 * 60);
  
  // Determine edge type and weight
  if (goalOverlap > 0 && hourDelta < 48) {
    return {
      source: sourceNode.id,
      target: targetNode.id,
      type: "thematic",
      weight: 0.5 + (goalOverlap * 0.1) + (insightReference ? 0.3 : 0),
      createdAt: Math.min(source.timestamp, target.timestamp),
    };
  } else if (insightReference) {
    return {
      source: sourceNode.id,
      target: targetNode.id,
      type: "causal",
      weight: 0.8,
      createdAt: Math.min(source.timestamp, target.timestamp),
    };
  } else if (hourDelta < 24) {
    return {
      source: sourceNode.id,
      target: targetNode.id,
      type: "temporal",
      weight: Math.max(0.1, 1.0 - (hourDelta / 24)),
      createdAt: Math.min(source.timestamp, target.timestamp),
    };
  }
  
  return null;
}

/**
 * Load all capsules from v24c's capsule directory
 */
export async function loadAllCapsules(): Promise<ContextCapsule[]> {
  const capsulesDir = path.join(config.HISTORY_DIR, "capsules");
  
  try {
    const files = await fs.readdir(capsulesDir);
    const capsuleFiles = files.filter(f => f.startsWith("capsule_") && f.endsWith(".json"));
    
    const capsules: ContextCapsule[] = [];
    for (const file of capsuleFiles) {
      try {
        const content = await fs.readFile(path.join(capsulesDir, file), "utf-8");
        capsules.push(JSON.parse(content));
      } catch {
        // Skip invalid files
      }
    }
    
    return capsules.sort((a, b) => a.timestamp - b.timestamp);
  } catch {
    return [];
  }
}
