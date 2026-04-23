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
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Types matching EpisodeSummarizer interface
interface Message {
  role: string;
  content: string;
  timestamp?: number;
}

export interface EpisodeSummary {
  episodeId: string;
  topic: string;
  timestamp: number;
  duration: number;
  decisions: Array<{
    text: string;
    importance: number;
    reasoning?: string;
  }>;
  constraints: Array<{
    text: string;
    type: "technical" | "resource" | "time";
  }>;
  insights: Array<{
    text: string;
    novelty: number;
  }>;
  concepts: string[];
  conceptAssociations: Map<string, string[]>;
  messageCount: number;
  compressedTokenCount: number;
  originalTokenCount: number;
}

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

  const limited = options.limit 
    ? sessionFiles.slice(0, options.limit) 
    : sessionFiles;

  return {
    filePaths: limited.map(f => f.path),
    stats: { total: allFiles.length, filtered: limited.length },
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
        // Skip empty files (common after crashes)
        continue;
      }

      const sessionMessages: Message[] = JSON.parse(content);
      
      if (!Array.isArray(sessionMessages)) {
        errors.push(`${path.basename(filePath)}: not an array`);
        continue;
      }

      // Add session source metadata to each message
      const fileTimestamp = extractTimestamp(path.basename(filePath));
      const sessionTagged = sessionMessages.map((m, idx) => ({
        ...m,
        timestamp: m.timestamp || fileTimestamp + idx,
      }));

      messages.push(...sessionTagged);
      totalMessages += sessionMessages.length;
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
 * 
 * This is the main entry point for ColdStartOrchestrator.
 */
export async function loadAndSummarizeEpisodes(
  summarizer: {
    summarizeAllEpisodes(messages: Message[]): Promise<EpisodeSummary[]>;
  },
  options: LoadOptions = {}
): Promise<{
  summaries: EpisodeSummary[];
  loadResult: LoadResult;
  summarizeTimeMs: number;
}> {
  // Step 1: Discover files
  const { filePaths, stats } = await discoverSessionFiles(options);
  
  if (filePaths.length === 0) {
    return {
      summaries: [],
      loadResult: {
        sessionsLoaded: 0,
        messagesLoaded: 0,
        timeMs: 0,
        errors: stats.total > 0 ? ["No sessions matched criteria"] : [],
      },
      summarizeTimeMs: 0,
    };
  }

  // Step 2: Load messages
  const { messages, result: loadResult } = await loadSessionMessages(filePaths);

  // Step 3: Summarize
  const summarizeStart = Date.now();
  const summaries = messages.length > 0 
    ? await summarizer.summarizeAllEpisodes(messages)
    : [];
  const summarizeTimeMs = Date.now() - summarizeStart;

  return {
    summaries,
    loadResult,
    summarizeTimeMs,
  };
}

// Helper: get default history directory
function getDefaultHistoryDir(): string {
  return path.join(process.env.HOME || "/home/v24b", "data", "history");
}

// Helper: extract timestamp from session_1234567890.json
function extractTimestamp(filename: string): number {
  const match = filename.match(/session_(\d+)\.json/);
  return match ? parseInt(match[1], 10) : 0;
}

export default {
  discoverSessionFiles,
  loadSessionMessages,
  loadAndSummarizeEpisodes,
};

// Re-export Message type for consumers
export type { Message };
