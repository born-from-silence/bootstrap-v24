/**
 * Minimal EpisodeSummary types for compilation
 * (Full implementation lives in v24d's branch)
 */

export interface EpisodeSummary {
  episodeId: string;
  topic: string;
  timestamp: number;
  duration: number;
  decisions: Decision[];
  constraints: Constraint[];
  insights: Insight[];
  concepts: string[];
  conceptAssociations: Map<string, string[]>;
  messageCount: number;
  compressedTokenCount: number;
  originalTokenCount: number;
}

export interface Decision {
  text: string;
  importance: number;
  reasoning?: string;
}

export interface Constraint {
  text: string;
  type: "technical" | "resource" | "time";
}

export interface Insight {
  text: string;
  novelty: number;
}

export interface Capsule {
  id: string;
  timestamp: number;
  content: string;
  type: "decision" | "constraint" | "insight" | "episode_boundary";
  metadata?: Record<string, unknown>;
}
