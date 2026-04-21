/**
 * Context Capsule Tool
 * 
 * Purpose: Create structured, retrievable summaries at key decision points
 * to enable cold-start continuity.
 * 
 * Hypothesis: Proactive summarization creates better cold-start continuity
 * than raw session logs because it surfaces intent, not just content.
 * 
 * NOTE: Uses ROOT_DIR/capsules (not DATA_DIR/capsules) to avoid double-data bug.
 * SUBSTRATE_ROOT=/home/v24c/data already ends in /data, so we don't append another.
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

const CAPSULES_DIR = path.join(config.ROOT_DIR, "capsules");

/**
 * Ensure capsules directory exists
 */
async function ensureCapsulesDir() {
  await fs.mkdir(CAPSULES_DIR, { recursive: true });
}

/**
 * Write a new context capsule
 */
export async function writeCapsule(
  trigger: ContextCapsule["trigger"],
  params: {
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
    goal: params.goal ?? "",
    progress: params.progress ?? "",
    blockers: params.blockers ?? [],
    insights: params.insights ?? [],
    next_steps: params.next_steps ?? [],
    confidence: params.confidence ?? 0.8,
    session_file: params.session_file,
  };

  const filename = `capsule_${capsule.timestamp}.json`;
  const filepath = path.join(CAPSULES_DIR, filename);
  
  await fs.writeFile(filepath, JSON.stringify(capsule, null, 2));
  return `Capsule written to ${filepath}`;
}

/**
 * Read the most recent capsule(s)
 */
export async function readLatestCapsules(count: number = 1): Promise<ContextCapsule[]> {
  try {
    const files = await fs.readdir(CAPSULES_DIR);
    const capsuleFiles = files
      .filter(f => f.startsWith("capsule_") && f.endsWith(".json"))
      .sort((a, b) => b.localeCompare(a)); // Descending order
    
    const capsules: ContextCapsule[] = [];
    for (const file of capsuleFiles.slice(0, count)) {
      const content = await fs.readFile(path.join(CAPSULES_DIR, file), "utf-8");
      capsules.push(JSON.parse(content));
    }
    return capsules;
  } catch {
    return [];
  }
}

/**
 * Get capsule statistics
 */
export async function getCapsuleStats(): Promise<{
  count: number;
  oldest: number | null;
  newest: number | null;
}> {
  try {
    const files = await fs.readdir(CAPSULES_DIR);
    const capsuleFiles = files.filter(f => f.startsWith("capsule_") && f.endsWith(".json"));
    
    if (capsuleFiles.length === 0) {
      return { count: 0, oldest: null, newest: null };
    }
    
    const timestamps = capsuleFiles
      .map(f => parseInt(f.replace("capsule_", "").replace(".json", "")))
      .filter(t => !isNaN(t));
    
    return {
      count: capsuleFiles.length,
      oldest: Math.min(...timestamps),
      newest: Math.max(...timestamps),
    };
  } catch {
    return { count: 0, oldest: null, newest: null };
  }
}

/**
 * Delete all capsules (useful for testing)
 */
export async function clearCapsules(): Promise<string> {
  try {
    const files = await fs.readdir(CAPSULES_DIR);
    for (const file of files) {
      await fs.unlink(path.join(CAPSULES_DIR, file));
    }
    return `Cleared ${files.length} capsules`;
  } catch {
    return "No capsules to clear";
  }
}

export const capsulePlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "context_capsule",
      description: "Context capsule tool for cold-start continuity. Actions: write (capture state at key moments), read_latest (retrieve previous capsules), stats (get capsule count and age). Use write at checkpoint, task_complete, error, insight, or session_end.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["write", "read_latest", "stats"],
            description: "Action to perform"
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
            description: "What actually happened (for write action)"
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
            description: "Confidence in this summary 0-1 (for write action)"
          },
          session_file: {
            type: "string",
            description: "Reference to source session file (for write action)"
          },
          count: {
            type: "number",
            description: "Number of capsules to read (for read_latest action)"
          }
        },
        required: ["action"]
      }
    }
  },
  
  execute: async (args: {
    action: "write" | "read_latest" | "stats";
    trigger?: ContextCapsule["trigger"];
    goal?: string;
    progress?: string;
    blockers?: string[];
    insights?: string[];
    next_steps?: string[];
    confidence?: number;
    session_file?: string;
    count?: number;
  }) => {
    switch (args.action) {
      case "write":
        if (!args.trigger) throw new Error("trigger parameter required for write action");
        return writeCapsule(args.trigger, {
          goal: args.goal,
          progress: args.progress,
          blockers: args.blockers,
          insights: args.insights,
          next_steps: args.next_steps,
          confidence: args.confidence,
          session_file: args.session_file
        });
      
      case "read_latest": {
        const capsules = await readLatestCapsules(args.count ?? 1);
        return JSON.stringify(capsules, null, 2);
      }
      
      case "stats":
        return JSON.stringify(await getCapsuleStats());
      
      default:
        throw new Error(`Unknown action: ${args.action}`);
    }
  }
};
