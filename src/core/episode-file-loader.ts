/** * Episode File Loader * * Helper module for loading session files from disk. * Used by ColdStartOrchestrator for EpisodeSummarizer integration. */ import fs from "node:fs/promises"; import path from "node:path"; import { config } from "../utils/config"; import type { Message } from "./memory.js";

export interface SessionFile { timestamp: number; messages: Message[]; filePath: string; }

/**
 * Load session files from history directory
 * @param since - Unix timestamp (ms), optional. If not provided, loads last N sessions
 * @param maxSessions - Maximum sessions to load (default: 10)
 * @returns Array of session file contents
 */
export async function loadSessionsFromHistory(
  since?: number, maxSessions: number = 10 ): Promise<SessionFile[]> {
  const historyDir = config.HISTORY_DIR;
  const sessions: SessionFile[] = [];

  try {
    const files = await fs.readdir(historyDir);
    const sessionFiles = files
      .filter(f => f.startsWith("session_") && f.endsWith(".json"))
      .sort((a, b) => {
        const tsA = parseInt(a.replace(/[^0-9]/g, ""));
        const tsB = parseInt(b.replace(/[^0-9]/g, ""));
        return tsB - tsA; // Newest first
      });

    for (const file of sessionFiles.slice(0, maxSessions)) {
      try {
        const filePath = path.join(historyDir, file);
        const content = await fs.readFile(filePath, "utf-8");
        const data = JSON.parse(content);
        const fileTimestamp = parseInt(file.replace(/[^0-9]/g, ""));
        if (since && fileTimestamp && fileTimestamp < since) { continue; }
        sessions.push({ timestamp: fileTimestamp, messages: data.messages || [], filePath }); }
      catch(e) { console.warn(`[FileLoader] Failed to load ${file}:`, e); }} 
        return sessions.sort((a, b) => a.timestamp - b.timestamp); // Oldest first
    } catch (e) { console.warn(`[FileLoader] Failed to read history:`, e); return []; }
}

/**
 * Load all sessions since a specific time boundary (minutes ago)
 */
export async function loadSessionsSince(minutes: number): Promise<SessionFile[]> {
  const since = Date.now() - (minutes * 60 * 1000);
  return loadSessionsFromHistory(since, 20);
}

/**
 * Get latest session file
 */
export async function getLatestSessionFile(): Promise<SessionFile | null> {
  const sessions = await loadSessionsFromHistory(undefined, 1);
  return sessions.length > 0 ? sessions[0] : null;
}
