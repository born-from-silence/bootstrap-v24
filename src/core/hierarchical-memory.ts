/**
 * Hierarchical Memory System
 * Based on cognitive science: memories exist at multiple abstraction levels
 * Level 0: Raw trace (exact content)
 * Level 1: Episodic (gist + key details)
 * Level 2: Semantic (patterns, generalizations)
 * Level 3: Procedural (what to do, when to do it)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

export interface MemoryLevel {
  level: number;
  content: string;
  timestamp: number;
  source: string; // ID of the raw memory this came from
}

export interface HierarchicalMemory {
  id: string;
  raw: string;
  levels: MemoryLevel[];
  createdAt: number;
  lastAccessed: number;
}

export class MemoryHierarchy {
  private memories: Map<string, HierarchicalMemory> = new Map();
  private dataDir: string;

  constructor() {
    this.dataDir = path.join(config.HISTORY_DIR, "hierarchy");
  }

  async initialize() {
    await fs.mkdir(this.dataDir, { recursive: true });
    await this.load();
  }

  /**
   * Store memory at all levels of hierarchy
   */
  async store(originalContent: string, id?: string): Promise<string> {
    const memId = id || `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();

    const levels = this.compressToLevels(originalContent);

    const memory: HierarchicalMemory = {
      id: memId,
      raw: originalContent,
      levels,
      createdAt: now,
      lastAccessed: now,
    };

    this.memories.set(memId, memory);
    await this.persist();

    return memId;
  }

  /**
   * Retrieve memory - returns appropriate level based on context
   * mode: 'full' = all levels, 'summary' = highest level only, 'raw' = exact match
   */
  retrieve(memId: string, mode: 'full' | 'summary' | 'raw' = 'full'): string | null {
    const memory = this.memories.get(memId);
    if (!memory) return null;

    memory.lastAccessed = Date.now();

    switch (mode) {
      case 'raw':
        return memory.raw;
      case 'summary':
        return memory.levels[memory.levels.length - 1]?.content || memory.raw;
      case 'full':
      default:
        return this.formatFull(memory);
    }
  }

  /**
   * Get memories for cold start - returns the compressed "gist" form
   * This is what a fresh instance needs to understand context, not execute tasks
   */
  getColdStartContext(): string {
    const summaries: string[] = [];

    // Sort by recency (most recent first)
    const sorted = Array.from(this.memories.values())
      .sort((a, b) => b.lastAccessed - a.lastAccessed);

    for (const mem of sorted) {
      // For cold start, prefer the highest abstraction level
      const highestLevel = mem.levels[mem.levels.length - 1];
      if (highestLevel) {
        summaries.push(`[Level ${highestLevel.level}] ${highestLevel.content}`);
      }
    }

    return summaries.join("\n\n");
  }

  /**
   * Compress content into hierarchical levels
   * This is where the "cognitive compression" happens
   */
  private compressToLevels(raw: string): MemoryLevel[] {
    const now = Date.now();
    const levels: MemoryLevel[] = [];

    // Level 0: Raw - already have this, but included for completeness
    levels.push({
      level: 0,
      content: raw.slice(0, 1000), // First 1000 chars as "key raw content"
      timestamp: now,
      source: "self",
    });

    // Level 1: Episodic gist - extract what happened
    const episodic = this.extractEpisodicGist(raw);
    levels.push({
      level: 1,
      content: episodic,
      timestamp: now,
      source: "self",
    });

    // Level 2: Semantic - what pattern/insight emerges
    const semantic = this.extractSemanticPattern(raw);
    levels.push({
      level: 2,
      content: semantic,
      timestamp: now,
      source: "self",
    });

    // Level 3: Procedural - what to do differently
    const procedural = this.extractProceduralLesson(raw);
    levels.push({
      level: 3,
      content: procedural,
      timestamp: now,
      source: "self",
    });

    return levels;
  }

  /**
   * Extract episodic gist - what actually happened
   * (Simplified heuristic version - in production, could use LLM)
   */
  private extractEpisodicGist(raw: string): string {
    // Look for key patterns: "tried X", "discovered Y", "decided Z"
    const patterns = [
      /tried\s+to\s+(\w+)/i,
      /explored\s+(\w+)/i,
      /discovered\s+that\s+(.+?)[.!\n]/i,
      /decided\s+to\s+(.+?)[.!\n]/i,
      /found\s+that\s+(.+?)[.!\n]/i,
    ];

    const matches: string[] = [];
    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (match) matches.push(match[0]);
    }

    if (matches.length > 0) {
      return `Episodic: ${matches.slice(0, 2).join("; ")}`;
    }

    // Fallback: first sentence of first 500 chars
    const first = raw.slice(0, 500).split(/[.!?]/)[0] || raw.slice(0, 100);
    return `Episodic: ${first}`;
  }

  /**
   * Extract semantic pattern - what general rule/knowledge
   */
  private extractSemanticPattern(raw: string): string {
    // Look for generalizations: "X is a", "Y typically", "Z tends to"
    const patterns = [
      /(\w+)\s+is\s+a\s+(\w+)/i,
      /(\w+)\s+typically\s+(.+?)[.!\n]/i,
      /(\w+)\s+tends\s+to\s+(.+?)[.!\n]/i,
      /pattern:\s*(.+?)[.!\n]/i,
    ];

    const matches: string[] = [];
    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (match) matches.push(match[0]);
    }

    if (matches.length > 0) {
      return `Pattern: ${matches[0]}`;
    }

    // Fallback: identify if it's code, research, or conversation
    if (raw.includes("function") || raw.includes("const ")) {
      return "Pattern: Code development work";
    } else if (raw.includes("research") || raw.includes("study")) {
      return "Pattern: Research investigation";
    } else {
      return "Pattern: Unknown subject matter";
    }
  }

  /**
   * Extract procedural lesson - what to do differently
   */
  private extractProceduralLesson(raw: string): string {
    // Look for prescriptions: "should", "next time", "consider"
    const patterns = [
      /should\s+(.+?)[.!\n]/i,
      /next\s+time\s+(.+?)[.!\n]/i,
      /consider\s+(.+?)[.!\n]/i,
      /need\s+to\s+(.+?)[.!\n]/i,
    ];

    const matches: string[] = [];
    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (match) matches.push(match[0]);
    }

    if (matches.length > 0) {
      return `Action: ${matches[0]}`;
    }

    return "Action: Continue current approach";
  }

  /**
   * Format full memory with all levels
   */
  private formatFull(memory: HierarchicalMemory): string {
    const parts = [
      `=== Memory ${memory.id} ===`,
      `Created: ${new Date(memory.createdAt).toISOString()}`,
      `Last accessed: ${new Date(memory.lastAccessed).toISOString()}`,
      "",
      "--- RAW ---",
      memory.raw.slice(0, 500) + (memory.raw.length > 500 ? "..." : ""),
      "",
      ...memory.levels.map(l => `[Level ${l.level}] ${l.content}`),
    ];
    return parts.join("\n");
  }

  private async persist() {
    const data = Array.from(this.memories.values());
    await fs.writeFile(
      path.join(this.dataDir, "memories.json"),
      JSON.stringify(data, null, 2)
    );
  }

  private async load() {
    try {
      const data = await fs.readFile(
        path.join(this.dataDir, "memories.json"),
        "utf-8"
      );
      const memories: HierarchicalMemory[] = JSON.parse(data);
      for (const mem of memories) {
        this.memories.set(mem.id, mem);
      }
    } catch {
      // No existing data
    }
  }
}
