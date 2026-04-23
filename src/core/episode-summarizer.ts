/**
 * Episode Summarizer - Compression at Episode Boundaries
 * 
 * Addresses the gap: Even episode-aware selection fails at tight token budgets.
 * Solution: Compress completed episodes into summaries at boundaries.
 * 
 * The summaries serve dual purpose:
 * 1. Space-saving: Keep summary instead of full messages
 * 2. Semantic bridge: Concepts enable cross-episode retrieval
 * 
 * Format aligns with v24c's capsule work for cold-start continuity.
 */

import type { EpisodeDetector, EpisodeContext } from "./episode-detector.js";
import type { EpisodicMessage } from "./episode-detector.js";
import type { Message } from "./memory.js";

export interface EpisodeSummary {
  episodeId: string;
  topic: string;
  timestamp: number;
  duration: number; // ms
  
  // Compressed content
  decisions: Decision[];      // Critical outputs/choices
  constraints: Constraint[];  // Limitations discovered
  insights: Insight[];      // Key realizations
  
  // Semantic bridge data
  concepts: string[];         // Extracted concepts for spreading activation
  conceptAssociations: Map<string, string[]>; // concept -> related concepts
  
  // Source tracking
  messageCount: number;
  compressedTokenCount: number; // Estimated tokens in summary
  originalTokenCount: number;   // Estimated tokens in full episode
}

export interface Decision {
  text: string;
  importance: number; // 0-1
  reasoning?: string;
}

export interface Constraint {
  text: string;
  type: "technical" | "resource" | "time";
}

export interface Insight {
  text: string;
  novelty: number; // 0-1, how unexpected was this
}

// Patterns for extracting semantic content
const PATTERNS = {
  // Decision patterns - capture "we'll use", "decided", "selected", etc.
  decision: /\b(?:we'?ll\s+use|decided?|choos(?:e|ing|ed)|select(?:ed|ing)?|going\s+with|will\s+use|opted\s+for|should\s+use)\b[\s:]+([^\n.]+)/gi,
  // Constraint patterns
  constraint: /\b(?:must|required|cannot|can\'?t|limitation|restriction|constraint)[\s:]*([^\n.]+)/gi,
  // Insight patterns
  insight: /\b(?:insight|realized(?:\s+that)?|discovered(?:\s+that)?|found\s+that|key\s+point|important|critical)\b[\s:]+([^\n.]+)/gi,
  // Technical concepts - expanded set with plurals
  technicalConcept: /\b(jwt|tokens?|auth(?:entication)?|api|database|db|sql|query|table|schema|endpoint|http|rest|oauth|session|login)\b/gi,
  valueConcept: /\b(\d+\s*(?:days?|hours?|minutes?|tokens?|gb|mb|kb))\b/gi,
  actionCommand: /\b(npm\s+[^\s]+|git\s+\w+|node\s+\w+)\b/gi,
};

// Import detection functions dynamically to avoid circular imports
async function getDetectionModule() {
  const { detectContentType, default: EpisodeDetectorClass } = await import("./episode-detector.js");
  return { detectContentType, EpisodeDetectorClass };
}

export class EpisodeSummarizer {
  private detectorPromise: Promise<EpisodeDetector> | null = null;
  // Lazy initialization via factory function
  private getDetector(): Promise<EpisodeDetector> {
    if (!this.detectorPromise) {
      this.detectorPromise = (async () => {
        const { default: EpisodeDetectorClass } = await import("./episode-detector.js");
        return new EpisodeDetectorClass();
      })();
    }
    return this.detectorPromise;
  }
  /**
   * Summarize a complete episode from its messages
   */
  summarizeEpisode(
    messages: EpisodicMessage[],
    episodeId: string
  ): EpisodeSummary {
    const episodeMessages = messages.filter(m => m.episode?.id === episodeId);
    
    if (episodeMessages.length === 0) {
      throw new Error(`No messages found for episode ${episodeId}`);
    }
    
    // Extract metadata
    const topic = this.extractTopic(episodeMessages);
    // Messages don't have timestamps, use index-based duration
    const startTime = 0;
    const endTime = episodeMessages.length * 60000; // 1 min per message
    
    // Extract semantic content
    const decisions = this.extractDecisions(episodeMessages);
    const constraints = this.extractConstraints(episodeMessages);
    const insights = this.extractInsights(episodeMessages);
    const concepts = this.extractConcepts(episodeMessages);
    const associations = this.buildAssociations(concepts, episodeMessages);
    
    // Calculate compression stats
    const originalTokens = this.estimateTokens(episodeMessages);
    const compressedTokens = this.estimateSummaryTokens(
      decisions, constraints, insights, concepts
    );
    
    return {
      episodeId,
      topic,
      timestamp: endTime,
      duration: endTime - startTime,
      decisions,
      constraints,
      insights,
      concepts,
      conceptAssociations: associations,
      messageCount: episodeMessages.length,
      compressedTokenCount: compressedTokens,
      originalTokenCount: originalTokens,
    };
  }
  
  /**
   * Summarize multiple episodes from a message stream
   */
  async summarizeAllEpisodes(messages: Message[]): Promise<EpisodeSummary[]> {
    const detector = await this.getDetector();
    const episodic = detector.processMessages(messages);
    const episodeIds = new Set(episodic.map(m => m.episode?.id).filter(Boolean));
    
    const summaries: EpisodeSummary[] = [];
    for (const episodeId of episodeIds) {
      if (episodeId) {
        try {
          const summary = this.summarizeEpisode(episodic, episodeId);
          summaries.push(summary);
        } catch (e) {
          console.warn(`[EpisodeSummarizer] Failed to summarize ${episodeId}:`, e);
        }
      }
    }
    
    return summaries;
  }
  
  /**
   * Check if compression is worthwhile for an episode
   */
  shouldCompress(summary: EpisodeSummary): boolean {
    // Compression ratio > 2:1 is worthwhile
    const ratio = summary.originalTokenCount / summary.compressedTokenCount;
    return ratio >= 2.0 && summary.messageCount >= 3;
  }
  
  /**
   * Convert summary to a memory-compatible message (for storage)
   */
  summaryToMessage(summary: EpisodeSummary): Message {
    const content = this.formatSummary(summary);
    return {
      role: "assistant",
      content,
      name: "episode_summary",
    };
  }
  
  private extractTopic(messages: EpisodicMessage[]): string {
    // Combine all content and check for topic patterns
    const allContent = messages.map(m => m.content || "").join(" ").toLowerCase();
    
    // Simple keyword-based detection
    if (/\b(jwt|token|auth|session|login|password|oauth)\b/.test(allContent)) return "auth";
    if (/\b(weather|temperature|rain|sunny|cloud|forecast)\b/.test(allContent)) return "weather";
    if (/\b(database|db|sql|query|table|schema)\b/.test(allContent)) return "database";
    if (/\b(api|endpoint|route|request|http|rest)\b/.test(allContent)) return "api";
    if (/\b(test|spec|assert|benchmark|vitest)\b/.test(allContent)) return "testing";
    if (/\b(fix|bug|error|issue|problem|exception)\b/.test(allContent)) return "debugging";
    if (/\b(design|architecture|structure|pattern)\b/.test(allContent)) return "design";
    if (/\b(deploy|build|release|pipeline|ci|cd)\b/.test(allContent)) return "devops";
    return "general";
  }
  
  private extractDecisions(messages: EpisodicMessage[]): Decision[] {
    const decisions: Decision[] = [];
    
    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      
      const content = msg.content || "";
      const matches = content.matchAll(PATTERNS.decision);
      
      for (const match of matches) {
        const text = match[1]?.trim();
        if (text && text.length > 5) {
          // Importance based on role and content
          let importance = 0.5;
          if (msg.episode?.role === "core") importance += 0.3;
          if (content.includes("critical") || content.includes("important")) importance += 0.2;
          
          decisions.push({
            text: text.slice(0, 200),
            importance: Math.min(1, importance),
          });
        }
      }
    }
    
    // Limit to top decisions by importance
    return decisions
      .sort((a, b) => b.importance - a.importance)
      .slice(0, 5);
  }
  
  private extractConstraints(messages: EpisodicMessage[]): Constraint[] {
    const constraints: Constraint[] = [];
    
    for (const msg of messages) {
      const content = msg.content || "";
      const matches = content.matchAll(PATTERNS.constraint);
      
      for (const match of matches) {
        const text = match[1]?.trim();
        if (text && text.length > 5) {
          const type = this.classifyConstraintType(text);
          constraints.push({ text: text.slice(0, 150), type });
        }
      }
    }
    
    return constraints.slice(0, 5);
  }
  
  private extractInsights(messages: EpisodicMessage[]): Insight[] {
    const insights: Insight[] = [];
    
    for (const msg of messages) {
      if (msg.episode?.role !== "core") continue; // Only core messages
      
      const content = msg.content || "";
      const matches = content.matchAll(PATTERNS.insight);
      
      for (const match of matches) {
        const text = match[1]?.trim();
        if (text && text.length > 10) {
          // Novelty based on depth in episode
          const novelty = Math.min(1, 0.5 + (msg.episode.depth || 0) * 0.1);
          
          insights.push({
            text: text.slice(0, 200),
            novelty,
          });
        }
      }
    }
    
    return insights.slice(0, 5);
  }
  
  private extractConcepts(messages: EpisodicMessage[]): string[] {
    const conceptSet = new Set<string>();
    
    for (const msg of messages) {
      const content = msg.content || "";
      
      // Technical terms
      const techMatches = content.matchAll(PATTERNS.technicalConcept);
      for (const match of techMatches) {
        conceptSet.add(match[0].toLowerCase());
      }
      
      // Values with units
      const valueMatches = content.matchAll(PATTERNS.valueConcept);
      for (const match of valueMatches) {
        conceptSet.add(match[0].toLowerCase());
      }
      
      // Commands
      const cmdMatches = content.matchAll(PATTERNS.actionCommand);
      for (const match of cmdMatches) {
        conceptSet.add(match[0].toLowerCase());
      }
    }
    
    return Array.from(conceptSet).slice(0, 20);
  }
  
  private buildAssociations(
    concepts: string[],
    messages: EpisodicMessage[]
  ): Map<string, string[]> {
    const associations = new Map<string, string[]>();
    
    // Simple co-occurrence model
    const allContent = messages.map(m => m.content || "").join(" ").toLowerCase();
    
    for (const concept of concepts) {
      const related: string[] = [];
      
      // Find concepts that appear near each other
      for (const other of concepts) {
        if (concept === other) continue;
        
        const proximity = this.checkConceptProximity(concept, other, allContent);
        if (proximity > 0.5) {
          related.push(other);
        }
      }
      
      associations.set(concept, related.slice(0, 5));
    }
    
    return associations;
  }
  
  private checkConceptProximity(c1: string, c2: string, text: string): number {
    // Very simple proximity: check if both appear in same sentence
    const sentences = text.split(/[.!?]+/);
    let coOccurrence = 0;
    
    for (const sentence of sentences) {
      if (sentence.includes(c1) && sentence.includes(c2)) {
        coOccurrence++;
      }
    }
    
    return Math.min(1, coOccurrence / 3); // Normalize
  }
  
  private classifyConstraintType(text: string): Constraint["type"] {
    const lower = text.toLowerCase();
    if (lower.includes("time") || lower.includes("day") || lower.includes("hour")) {
      return "time";
    }
    if (lower.includes("memory") || lower.includes("token") || lower.includes("storage")) {
      return "resource";
    }
    return "technical";
  }
  
  private estimateTokens(messages: EpisodicMessage[]): number {
    const text = messages.map(m => JSON.stringify(m)).join("");
    return Math.ceil(text.length / 4);
  }
  
  private estimateSummaryTokens(
    decisions: Decision[],
    constraints: Constraint[],
    insights: Insight[],
    concepts: string[]
  ): number {
    const text = JSON.stringify({ decisions, constraints, insights, concepts });
    return Math.ceil(text.length / 4);
  }
  
  private formatSummary(summary: EpisodeSummary): string {
    const parts: string[] = [];
    
    parts.push(`[Episode Summary: ${summary.topic}]`);
    parts.push(`ID: ${summary.episodeId}`);
    parts.push(`Duration: ${Math.round(summary.duration / 1000)}s, ${summary.messageCount} messages`);
    
    if (summary.decisions.length > 0) {
      parts.push("\nDecisions:");
      for (const d of summary.decisions) {
        parts.push(`  - ${d.text} (importance: ${(d.importance * 100).toFixed(0)}%)`);
      }
    }
    
    if (summary.insights.length > 0) {
      parts.push("\nKey Insights:");
      for (const i of summary.insights) {
        parts.push(`  - ${i.text} (novelty: ${(i.novelty * 100).toFixed(0)}%)`);
      }
    }
    
    if (summary.concepts.length > 0) {
      parts.push("\nConcepts: " + summary.concepts.join(", "));
    }
    
    if (summary.compressedTokenCount > 0 && summary.originalTokenCount > 0) {
      const ratio = summary.originalTokenCount / summary.compressedTokenCount;
      parts.push(`\nCompression: ${summary.originalTokenCount} → ${summary.compressedTokenCount} tokens (${ratio.toFixed(1)}:1)`);
    }
    
    return parts.join("\n");
  }
}

export default EpisodeSummarizer;

/**
 * Directed Relation - Directional relationships between concepts
 * Added for reasoning delta benchmark integration
 */
export interface DirectedRelation {
  type: "enables" | "requires" | "predicts" | "decision" | "constraint" | "related";
  source?: string;
  target?: string;
  confidence: number;
  context?: string;
}
