/**
 * Episode File Loader
 * 
 * Loads session history files and converts to EpisodeSummary[]
 * via v24d's EpisodeSummarizer.
 * 
 * This is the "real data" path for ColdStartOrchestrator Phase 2.
 */
import * as fs from "fs/promises";
import * as path from "path";
import type { Message } from "./memory.js";
import type { EpisodeSummary } from "./episode-summarizer.js";

export interface EpisodeSummaryInterface {
  episodeId: string;
  topic: string;
  timestamp: number;
  duration: number;
  decisions: Array<{ text: string; importance: number; reasoning?: string; }>;
  constraints: Array<{ text: string; type: "technical" | "resource" | "time"; }>;
  insights: Array<{ text: string; novelty: number; }>;
  concepts: string[];
  conceptAssociations: Map<string, string[]>;
  messageCount: number;
  compressedTokenCount: number;
  originalTokenCount: number;
}

export type { Message } from "./memory.js";
export type { EpisodeSummary } from "./episode-summarizer.js";

export interface LoadOptions {
  since?: number;
  until?: number;
  limit?: number;
  historyDir?: string;
}

export interface LoadResult {
  sessionsLoaded: number;
  messagesLoaded: number;
  timeMs: number;
  errors: string[];
}

// Interface for EpisodeSummarizer
type EpisodeSummarizer = {
  summarizeAllEpisodes(messages: Message[]): Promise<EpisodeSummary[]>;
};

/**
 * Gets the default history directory
 */
function getDefaultHistoryDir(): string {
  return path.join(process.env.HOME || "/home/v24b", "data", "history");
}

/**
 * Extract timestamp from session filename (session_TIMESTAMP.json)
 */
function extractTimestamp(filename: string): number {
  const match = filename.match(/session_(\d+)\.json/);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Discovers session history files
 */
export async function discoverSessionFiles(
  options: LoadOptions = {}
): Promise<{ filePaths: string[]; stats: { total: number; filtered: number } }> {
  const historyDir = options.historyDir || getDefaultHistoryDir();
  const since = options.since || 0;
  const until = options.until || Date.now();

  const allFiles = await fs.readdir(historyDir);
  
  const sessionFiles = allFiles
    .filter(f => f.startsWith("session_") && f.endsWith(".json"))
    .map(f => ({
      name: f,
      path: path.join(historyDir, f),
      timestamp: extractTimestamp(f),
    }))
    .filter(f => f.timestamp >= since && f.timestamp <= until)
    .sort((a, b) => b.timestamp - a.timestamp); // Newest first

  const limited = options.limit ? sessionFiles.slice(0, options.limit) : sessionFiles;

  return {
    filePaths: limited.map(f => f.path),
    stats: {
      total: allFiles.length,
      filtered: limited.length,
    },
  };
}

/**
 * Loads and parses session files into messages
 */
export async function loadSessionMessages(
  filePaths: string[]
): Promise<{ messages: Message[]; result: LoadResult }> {
  const startTime = Date.now();
  const errors: string[] = [];
  let totalMessages = 0;
  const messages: Message[] = [];

  for (const filePath of filePaths) {
    try {
      const content = await fs.readFile(filePath, "utf-8");
      if (!content.trim()) {
        continue;
      }
      
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sessionMessages: any[] = JSON.parse(content);
      if (!Array.isArray(sessionMessages)) {
        errors.push(`${path.basename(filePath)}: not an array`);
        continue;
      }

      // Validate and convert messages
      const validMessages: Message[] = sessionMessages
        .filter(m => m && typeof m === 'object' && m.role)
        .map((m) => ({
          role: m.role as Message["role"],
          content: m.content || "",
          name: m.name,
          reasoning_content: m.reasoning_content,
          tool_calls: m.tool_calls,
          tool_call_id: m.tool_call_id,
        }));

      messages.push(...validMessages);
      totalMessages += validMessages.length;
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : String(e);
      errors.push(`${path.basename(filePath)}: ${errorMsg}`);
    }
  }

  return {
    messages,
    result: {
      sessionsLoaded: filePaths.length - errors.length,
      messagesLoaded: totalMessages,
      timeMs: Date.now() - startTime,
      errors,
    },
  };
}

/**
 * Full pipeline: discover → load → summarize
 */
export async function loadAndSummarizeEpisodes(
  summarizer: EpisodeSummarizer,
  options: LoadOptions = {}
): Promise<{
  summaries: EpisodeSummary[];
  loadResult: LoadResult;
  summarizeTimeMs: number;
}> {
  const discStart = Date.now();
  const { filePaths } = await discoverSessionFiles(options);
  const discTime = Date.now() - discStart;
  
  const { messages, result: loadResult } = await loadSessionMessages(filePaths);
  
  const sumStart = Date.now();
  const summaries = await summarizer.summarizeAllEpisodes(messages);
  const summarizeTimeMs = Date.now() - sumStart + discTime;

  return {
    summaries,
    loadResult,
    summarizeTimeMs,
  };
}

/**
 * Full pipeline: discover → load
 * Note: episodes must be summarized by EpisodeSummarizer after
 */
export async function loadSessionsSince(
  minutes: number
): Promise<{ messages: Message[]; result: LoadResult }> {
  const since = Date.now() - minutes * 60 * 1000;
  const { filePaths } = await discoverSessionFiles({ since, limit: 10 });
  return await loadSessionMessages(filePaths);
}
