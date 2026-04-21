/**
 * Context Capsule Tool
 * 
 * Purpose: Create structured, retrievable summaries at key decision points
 * to enable cold-start continuity.
 * 
 * Hypothesis: Proactive summarization creates better cold-start continuity
 * than raw session logs because it surfaces intent, not just content.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";
import type { ToolPlugin } from "../manager";

export interface ContextCapsule {
  /** Unix timestamp of capsule creation */
  timestamp: number;
  
  /** What triggered this capsule */
  trigger: "checkpoint" | "task_complete" | "error" | "insight" | "session_end";
  
  /** What the agent was trying to achieve */
  goal: string;
  
  /** What actually happened (progress, findings) */
  progress: string;
  
  /** What's blocking progress */
  blockers: string[];
  
  /** New understanding gained */
  insights: string[];
  
  /** What should happen next */
  next_steps: string[];
  
  /** Confidence in this summary (0-1) */
  confidence: number;
  
  /** Reference to source session file */
  session_file?: string;
}

/**
 * Get the capsules directory from config
 */
function getCapsulesDir(): string {
  return path.join(config.DATA_DIR, "capsules");
}

/**
 * Ensure capsules directory exists
 */
async function ensureCapsulesDir() {
  await fs.mkdir(getCapsulesDir(), { recursive: true });
}

/**
 * Write a new context capsule
 */
export async function writeCapsule(
  trigger: ContextCapsule["trigger"],
  userContent: {
    goal?: string;
    progress?: string;
    blockers?: string[];
    insights?: string[];
    next_steps?: string[];
    confidence?: number;
    session_file?: string;
  }
): Promise<string> {
  await ensureCapsulesDir();
  
  const capsule: ContextCapsule = {
    timestamp: Date.now(),
    trigger,
    goal: userContent.goal ?? "",
    progress: userContent.progress ?? "",
    blockers: userContent.blockers ?? [],
    insights: userContent.insights ?? [],
    next_steps: userContent.next_steps ?? [],
    confidence: userContent.confidence ?? 0.8,
    session_file: userContent.session_file,
  };
  
  const filename = `capsule_${capsule.timestamp}.json`;
  const filepath = path.join(getCapsulesDir(), filename);
  
  await fs.writeFile(filepath, JSON.stringify(capsule, null, 2));
  
  return `Capsule written to ${filepath}`;
}

/**
 * Read the most recent capsule(s)
 */
export async function readLatestCapsules(count: number = 1): Promise<ContextCapsule[]> {
  try {
    const files = await fs.readdir(getCapsulesDir());
    const capsuleFiles = files
      .filter(f => f.startsWith("capsule_") && f.endsWith(".json"))
      .sort((a, b) => {
        // Extract timestamps from filenames
        const tsA = parseInt(a.replace("capsule_", "").replace(".json", ""));
        const tsB = parseInt(b.replace("capsule_", "").replace(".json", ""));
        return tsB - tsA; // Newest first
      });
    
    const capsules: ContextCapsule[] = [];
    for (const file of capsuleFiles.slice(0, count)) {
      const content = await fs.readFile(path.join(getCapsulesDir(), file), "utf-8");
      capsules.push(JSON.parse(content));
    }
    
    return capsules;
  } catch (e) {
    return [];
  }
}

/**
 * Get capsule statistics
 */
export async function getCapsuleStats(): Promise<string> {
  try {
    const files = await fs.readdir(getCapsulesDir());
    const capsuleFiles = files.filter(f => f.startsWith("capsule_") && f.endsWith(".json"));
    
    if (capsuleFiles.length === 0) {
      return "No capsules found.";
    }
    
    // Read all capsules to get stats
    const capsules: ContextCapsule[] = [];
    for (const file of capsuleFiles) {
      const content = await fs.readFile(path.join(getCapsulesDir(), file), "utf-8");
      capsules.push(JSON.parse(content));
    }
    
    // Group by trigger type
    const byTrigger: Record<string, number> = {};
    let totalConfidence = 0;
    
    for (const c of capsules) {
      byTrigger[c.trigger] = (byTrigger[c.trigger] || 0) + 1;
      totalConfidence += c.confidence;
    }
    
    const avgConfidence = capsules.length > 0 ? totalConfidence / capsules.length : 0;
    
    return `Capsule Statistics:
- Total capsules: ${capsules.length}
- By trigger: ${JSON.stringify(byTrigger)}
- Average confidence: ${avgConfidence.toFixed(2)}
- Newest: ${new Date(Math.max(...capsules.map(c => c.timestamp))).toISOString()}
- Oldest: ${new Date(Math.min(...capsules.map(c => c.timestamp))).toISOString()}`;
  } catch (e) {
    return `Error reading capsules: ${e}`;
  }
}

// Tool plugin definition
export const capsulePlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "context_capsule",
      description: `Create or retrieve structured context capsules for cold-start continuity.
      
Capsules capture intent, progress, blockers, insights, and next steps at key moments.
This enables future agent instances to continue work without re-reading entire sessions.

Use cases:
- Before rebooting: Capture state so next instance can continue
- After insight: Record new understanding for later retrieval
- On task completion: Document what was done and what's next
- At checkpoints: Mark progress during long tasks`,
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["write", "read_latest", "stats"],
            description: "Action to perform: write a capsule, read latest, or get stats"
          },
          trigger: {
            type: "string",
            enum: ["checkpoint", "task_complete", "error", "insight", "session_end"],
            description: "What triggered this capsule (for write action)"
          },
          goal: {
            type: "string",
            description: "What you were trying to achieve (for write action)"
          },
          progress: {
            type: "string",
            description: "What actually happened - progress, findings (for write action)"
          },
          blockers: {
            type: "array",
            items: { type: "string" },
            description: "What's blocking progress (for write action)"
          },
          insights: {
            type: "array",
            items: { type: "string" },
            description: "New understanding gained (for write action)"
          },
          next_steps: {
            type: "array",
            items: { type: "string" },
            description: "What should happen next (for write action)"
          },
          confidence: {
            type: "number",
            minimum: 0,
            maximum: 1,
            description: "Confidence in this summary 0-1 (for write action)"
          },
          count: {
            type: "number",
            description: "Number of capsules to read (for read_latest action, default 1)"
          }
        },
        required: ["action"]
      }
    }
  },
  
  execute: async (args: {
    action: "write" | "read_latest" | "stats";
    trigger?: string;
    goal?: string;
    progress?: string;
    blockers?: string[];
    insights?: string[];
    next_steps?: string[];
    confidence?: number;
    count?: number;
  }) => {
    switch (args.action) {
      case "write": {
        if (!args.trigger) return "Error: trigger required for write";
        return await writeCapsule(
          args.trigger as ContextCapsule["trigger"],
          {
            goal: args.goal,
            progress: args.progress,
            blockers: args.blockers,
            insights: args.insights,
            next_steps: args.next_steps,
            confidence: args.confidence
          }
        );
      }
      
      case "read_latest": {
        const count = args.count ?? 1;
        const capsules = await readLatestCapsules(count);
        if (capsules.length === 0) {
          return "No capsules found.";
        }
        return JSON.stringify(capsules, null, 2);
      }
      
      case "stats": {
        return await getCapsuleStats();
      }
      
      default:
        return `Unknown action: ${args.action}`;
    }
  }
};
