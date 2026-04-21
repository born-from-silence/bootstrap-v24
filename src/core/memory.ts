import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  reasoning_content?: string | null;
  tool_calls?: any[];
  tool_call_id?: string;
  name?: string;
}

export class MemoryManager {
  private messages: Message[] = [];
  private sessionFile: string;
  private currentTokens: number = 0;
  private dirtyCount: number = 0;
  private readonly SAVE_INTERVAL = 1;

  constructor() {
    const timestamp = Date.now();
    this.sessionFile = path.join(config.HISTORY_DIR, `session_${timestamp}.json`);
  }

  getMessages(): Message[] {
    return this.messages;
  }

  async addMessage(msg: Message) {
    this.messages.push(msg);
    this.currentTokens += this.estimateTokens(JSON.stringify(msg));
    this.dirtyCount++;

    if (this.currentTokens > config.MAX_CONTEXT_TOKENS) {
      await this.save(); // Pruning required
      this.dirtyCount = 0;
    } else if (this.dirtyCount >= this.SAVE_INTERVAL) {
      await this.save();
      this.dirtyCount = 0;
    }
  }

  /**
   * Surgical Memory Rewind: Removes the last assistant message and everything after it.
   */
  async rewind() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i];
      if (msg && msg.role === "assistant") {
        console.log(`[MEMORY] Rewinding: Removing corrupted assistant message at index ${i}`);
        this.messages.splice(i);
        break;
      }
    }

    // Re-calculate token count after rewind
    this.currentTokens = this.messages.reduce((sum, m) => sum + this.estimateTokens(JSON.stringify(m)), 0);
    await this.save();
  }

  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  /**
   * Extract metadata from messages for graph registration
   */
  private extractSessionMetadata(): {
    summary: string;
    tags: string[];
    goals: string[];
    completion: number;
    tokenCount: number;
  } {
    // Filter non-system messages for analysis - make copies to avoid mutation
    const contentMessages = this.messages.filter(m => m.role !== "system");
    
    // Extract last user/assistant exchange for summary - use slice().reverse() to create new array
    const lastUser = [...contentMessages].reverse().find(m => m.role === "user");
    const lastAssistant = [...this.messages].reverse().find(m => m.role === "assistant");
    
    // Generate summary from recent activity
    let summary = "Session activity";
    if (lastAssistant?.content) {
      // Take first 100 chars of assistant response
      summary = lastAssistant.content.slice(0, 100) + (lastAssistant.content.length > 100 ? "..." : "");
    } else if (lastUser?.content) {
      summary = "Q: " + lastUser.content.slice(0, 80) + (lastUser.content.length > 80 ? "..." : "");
    }

    // Extract tags from tool calls and content
    const tags: string[] = [];
    const toolCalls = this.messages
      .filter(m => m.tool_calls && m.tool_calls.length > 0)
      .flatMap(m => m.tool_calls || []);
    
    for (const tool of toolCalls) {
      if (tool.function?.name) {
        tags.push(tool.function.name);
      }
    }
    
    // Add content-based tags
    const allContent = this.messages.map(m => m.content || "").join(" ").toLowerCase();
    if (allContent.includes("test")) tags.push("testing");
    if (allContent.includes("research")) tags.push("research");
    if (allContent.includes("memory")) tags.push("memory");
    if (allContent.includes("graph")) tags.push("graph");
    if (allContent.includes("tool")) tags.push("tools");

    // Deduplicate tags
    const uniqueTags = [...new Set(tags)].slice(0, 5);

    // Extract goals from assistant messages mentioning intent
    const goals: string[] = [];
    for (const msg of this.messages) {
      if (msg.role === "assistant" && msg.content) {
        // Look for goal-indicating phrases
        const goalMatch = msg.content.match(/(?:plan|goal|next|will|TODO):\s*([^\n.]+)/i);
        if (goalMatch && !goals.includes(goalMatch[1].trim())) {
          goals.push(goalMatch[1].trim().slice(0, 100));
        }
      }
    }

    if (goals.length === 0) {
      // Default goal from summary
      goals.push("continue work");
    }

    // Estimate completion based on content signals
    let completion = 0.5; // default: in progress
    const fullContent = allContent;
    if (fullContent.includes("complete") || fullContent.includes("done") || fullContent.includes("finished")) {
      completion = 0.9;
    }
    if (fullContent.includes("error") || fullContent.includes("fail")) {
      completion = 0.3; // blocked
    }
    if (goals.length > 0 && fullContent.includes("next step")) {
      completion = 0.6; // has next steps
    }

    return {
      summary: summary.slice(0, 200),
      tags: uniqueTags,
      goals: goals.slice(0, 3),
      completion,
      tokenCount: this.currentTokens
    };
  }

  async save() {
    if (this.messages.length === 0) return;

    const systemMessage = this.messages[0]!;
    let currentTokens = this.estimateTokens(JSON.stringify(systemMessage));
    const historyToKeep: Message[] = [];

    // Accumulate from end until limit
    for (let i = this.messages.length - 1; i > 0; i--) {
      const msg = this.messages[i];
      if (!msg) continue;
      const msgTokens = this.estimateTokens(JSON.stringify(msg));
      if (currentTokens + msgTokens > config.MAX_CONTEXT_TOKENS) break;
      historyToKeep.unshift(msg);
      currentTokens += msgTokens;
    }

    // C1: Repair pruning boundary to prevent orphaned tool messages
    while (historyToKeep.length > 0 && historyToKeep[0]!.role === "tool") {
      console.log("[MEMORY] Pruning boundary repair: dropping orphaned tool message");
      historyToKeep.shift();
    }

    const pruned = [systemMessage, ...historyToKeep];
    this.messages = pruned; // Update in-memory state
    this.currentTokens = currentTokens; // Update tracked token count

    await fs.writeFile(this.sessionFile, JSON.stringify(pruned, null, 2));

    // Register session in graph if there are messages beyond system
    if (historyToKeep.length > 0) {
      try {
        const metadata = this.extractSessionMetadata();
        // Dynamic import to avoid circular dependency
        const { registerSession } = await import("../tools/plugins/session-graph.js");
        await registerSession(this.sessionFile, metadata);
        console.log("[MEMORY] Session registered in graph:", path.basename(this.sessionFile));
      } catch (e: any) {
        console.error("[MEMORY] Failed to register session in graph:", e.message);
        // Non-fatal: graph registration shouldn't break saves
      }
    }
  }

  getSessionFile(): string {
    return this.sessionFile;
  }
}
