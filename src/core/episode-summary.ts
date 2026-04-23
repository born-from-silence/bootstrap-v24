/**
 * Episode Summary Types
 * 
 * Extended with directional relations support (Session 32+).
 * Compatible with v24d's EpisodeSummarizer implementation.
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
  /**
   * Directional relations between concepts (Session 32+)
   * Maps source concept to list of relations
   */
  conceptRelations?: Map<string, DirectedRelation[]>;
  messageCount: number;
  compressedTokenCount: number;
  originalTokenCount: number;
}

/**
 * Directional relation between concepts
 * Enables reasoning chains, forward-utility scoring, and cold-start retrieval
 */
export interface DirectedRelation {
  type: 'enables' | 'requires' | 'predicts' | 'decision' | 'prevents';
  source: string;
  target: string;
  confidence: number;
  context?: string;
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
