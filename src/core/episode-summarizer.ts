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
  decisions: Decision[]; // Critical outputs/choices
  constraints: Constraint[]; // Limitations discovered
  insights: Insight[]; // Key realizations

  // Semantic bridge data
  concepts: string[]; // Extracted concepts for spreading activation
  conceptAssociations: Map<string, string[]>; // concept -> related concepts
  conceptRelations: Map<string, DirectedRelation[]>; // concept -> outgoing relations (Session 32)
  // Session 34: Confidence metadata
  averageConfidence: number;

  // Source tracking
  messageCount: number;
  compressedTokenCount: number; // Estimated tokens in summary
  originalTokenCount: number; // Estimated tokens in full episode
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

/**
 * Directed relation between concepts (Session 32)
 * 
 * Captures how concepts relate directionally, enabling:
 * - Reasoning chains: JWT enables auth → auth enables sessions
 * - Forward-utility scoring: "requires" relations predict future needs
 * - Cold-start retrieval: Traverse relations to surface connected episodes
 * 
 * Aligned with v24a's DependencyExtractor patterns.
 */
export interface DirectedRelation {
  type: "enables" | "requires" | "decision" | "conditional" | "predicts";
  source: string; // Concept that has the relation
  target: string; // Concept being related to
  confidence: number; // 0-1 extraction confidence (composite)
  confidenceSignals?: ConfidenceSignals; // NEW: granular signals for calibration
  context: string; // Source text for verification
}

/**
 * Confidence signals for calibration (Session 34)
 * Provides granular signals for v24a confidence-weighted selection
 */
export interface ConfidenceSignals {
  patternMatchQuality: number;
  semanticCoherence: number;
  contextSupport: number;
  conceptSalience: number;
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

/**
 * Directional relation patterns (Session 32)
 * Aligned with v24a's DependencyExtractor patterns
 */
const RELATION_PATTERNS: DirectionalPattern[] = [
  // Pattern: "X enables Y" or "X allows Y"
  {
    type: "enables",
    patterns: [
      /["']?([\w\s]+?)["']?\s+(?:enables?|allows?)\s+(?:us\s+)?(?:to\s+)?["']?(.+?)(?:[.,;]|\s+(?:and|but|or|so|because)|$)/i,
      /(?:with|using)\s+["']?([\w\s]+?)["']?\s+(?:we\s+)?(?:can|able to|will be able to)\s+["']?(.+?)(?:[.,;]|$)/i,
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      const target = match[2]?.trim();
      if (!source || !target || source.length < 2 || target.length < 2) return null;
      return { source, target };
    },
    baseConfidence: 0.90
  },
  // Pattern: "need X for Y" or "X required for Y"
  {
    type: "requires",
    patterns: [
      /(?:need|require|requires)\s+(?:to\s+)?["']?(?:the\s+)?([\w\s]+?)(?:\s+(?:for|to|in order to)\s+(.+?))?(?:[.,;]|\s+(?:we|to|so|because)|$)/i,
      /(?:will need|will require)\s+["']?(?:the\s+)?([\w\s]+?)(?:\s+(?:for|to|before)\s+(.+?))?(?:[.,;]|$)/i,
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      const target = match[2]?.trim() || "future_work";
      if (!source || source.length < 2) return null;
      return { source, target };
    },
    baseConfidence: 0.85
  },
  // Pattern: "decided to use X"
  {
    type: "decision",
    patterns: [
      /(?:decided|decision)\s+(?:to\s+use|is|:)?\s+["']?(?:use|go with|implement|adopt)?\s+["']?(.+?)(?:[.,;]|$)/i,
      /(?:we(?:'re| are)?\s+)?(?:going with|choosing|selecting|settled on)\s+["']?(.+?)(?:[.,;]|$)/i,
    ],
    extractGroups: (match) => {
      const target = match[1]?.trim();
      if (!target || target.length < 2) return null;
      return { source: "decision", target };
    },
    baseConfidence: 0.95
  },
  // Pattern: "Once X, then Y"
  {
    type: "conditional",
    patterns: [
      /(?:once|if|after|when)\s+["']?we\s+(?:have\s+)?(.+?)["']?[,;\s]+(?:we\s+)?(?:can|will|then)\s+["']?(.+?)(?:[.,;]|$)/i,
      /(?:once|if|after|when)\s+["']?(.+?)["']?\s+is\s+(?:done|complete|ready)[,;\s]+(?:we\s+)?(?:can|will|then)\s+["']?(.+?)(?:[.,;]|$)/i,
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      const target = match[2]?.trim();
      if (!source || !target || source.length < 2 || target.length < 2) return null;
      return { source, target };
    },
    baseConfidence: 0.80
  },
  // Pattern: "X will be needed"
  {
    type: "predicts",
    patterns: [
      /["']?([\w\s]+?)["']?\s+(?:will|going to)\s+(?:need|be needed|be required)/i,
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      if (!source || source.length < 2) return null;
      return { source, target: "future_work" };
    },
    baseConfidence: 0.75
  },
];

interface DirectionalPattern {
  type: DirectedRelation["type"];
  patterns: RegExp[];
  extractGroups: (match: RegExpMatchArray) => { source: string; target: string } | null;
  baseConfidence: number;
}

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
    const relations = this.extractDirectionalRelations(episodeMessages, concepts);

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
      conceptRelations: relations, // Session 32: Directional relations
      messageCount: episodeMessages.length,
      compressedTokenCount: compressedTokens,
      originalTokenCount: originalTokens,
      averageConfidence: relations.size > 0 ? 0.85 : 0.8,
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
      PATTERNS.decision.lastIndex = 0;
      
      let match;
      while ((match = PATTERNS.decision.exec(content)) !== null) {
        decisions.push({
          text: match[1].trim(),
          importance: 0.8,
          reasoning: "Extracted from discussion"
        });
      }
    }
    
    return decisions.slice(0, 3);
  }

  private extractConstraints(messages: EpisodicMessage[]): Constraint[] {
    const constraints: Constraint[] = [];
    
    for (const msg of messages) {
      const content = msg.content || "";
      PATTERNS.constraint.lastIndex = 0;
      
      let match;
      while ((match = PATTERNS.constraint.exec(content)) !== null) {
        constraints.push({
          text: match[1].trim(),
          type: this.classifyConstraintType(match[1])
        });
      }
    }
    
    return constraints.slice(0, 3);
  }

  private extractInsights(messages: EpisodicMessage[]): Insight[] {
    const insights: Insight[] = [];
    
    for (const msg of messages) {
      const content = msg.content || "";
      PATTERNS.insight.lastIndex = 0;
      
      let match;
      while ((match = PATTERNS.insight.exec(content)) !== null) {
        insights.push({
          text: match[1].trim(),
          novelty: 0.6
        });
      }
    }
    
    return insights.slice(0, 3);
  }

  private extractConcepts(messages: EpisodicMessage[]): string[] {
    const allContent = messages.map(m => m.content || "").join(" ").toLowerCase();
    const concepts = new Set<string>();
    
    // Extract technical concepts
    PATTERNS.technicalConcept.lastIndex = 0;
    let match;
    while ((match = PATTERNS.technicalConcept.exec(allContent)) !== null) {
      concepts.add(match[1].toLowerCase());
    }
    
    return Array.from(concepts).slice(0, 10);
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

  /**
   * Extract directional relations from episode messages (Session 32)
   * 
   * This enables:
   * - Reasoning chains: following "enables" relations
   * - Forward-utility scoring: "predicts" relations maintain high scores
   * - Cold-start retrieval: traverse relations to find connected episodes
   */
  private extractDirectionalRelations(
    messages: EpisodicMessage[],
    concepts: string[]
  ): Map<string, DirectedRelation[]> {
    const relations = new Map<string, DirectedRelation[]>();
    const conceptSet = new Set(concepts.map(c => c.toLowerCase()));
    
    // Initialize empty relation lists for all concepts
    for (const concept of concepts) {
      relations.set(concept.toLowerCase(), []);
    }
    
    // Extract relations from all messages
    for (const msg of messages) {
      if (!msg.content) continue;
      
      for (const pattern of RELATION_PATTERNS) {
        for (const regex of pattern.patterns) {
          regex.lastIndex = 0;
          let match;
          
          while ((match = regex.exec(msg.content)) !== null) {
            const extracted = pattern.extractGroups(match);
            if (!extracted) continue;
            
            const { source, target } = extracted;
            const sourceLower = source.toLowerCase();
            
            // Only keep relations where source is in our concepts
            // (or source is "decision" for decision patterns)
            if (sourceLower !== "decision" && !conceptSet.has(sourceLower)) {
              continue;
            }
            
            // Calculate confidence signals based on match quality and context
            const signals: ConfidenceSignals = this.calculateConfidenceSignals(
              pattern,
              match,
              msg.content,
              concepts
            );
            
            // Composite confidence weighted combination of signals
            const compositeConfidence = this.calculateCompositeConfidence(signals, pattern.baseConfidence);
            
            const relation: DirectedRelation = {
              type: pattern.type,
              source: source,
              target: target,
              confidence: compositeConfidence,
              confidenceSignals: signals,
              context: msg.content.slice(Math.max(0, match.index - 50), match.index + match[0].length + 50)
            };
            
            // Add to source concept's relations
            const sourceKey = sourceLower === "decision" ? target.toLowerCase() : sourceLower;
            if (relations.has(sourceKey)) {
              const existing = relations.get(sourceKey)!;
              // Avoid duplicates
              const isDuplicate = existing.some(r => 
                r.type === relation.type && 
                r.source === relation.source && 
                r.target === relation.target
              );
              if (!isDuplicate) {
                existing.push(relation);
              }
            }
          }
        }
      }
    }
    
    return relations;
  }


  /**
   * Calculate confidence signals for a relation extraction (Session 35)
   * Provides granular signals for v24a's confidence calibration framework
   */
  private calculateConfidenceSignals(
    pattern: DirectionalPattern,
    match: RegExpMatchArray,
    fullContext: string,
    concepts: string[]
  ): ConfidenceSignals {
    // Signal 1: Pattern match quality (how complete was the match?)
    const patternMatchQuality = this.calculatePatternMatchQuality(match, fullContext);
    
    // Signal 2: Semantic coherence (do source/target concepts appear together?)
    const extracted = pattern.extractGroups(match);
    const source = extracted?.source || "";
    const target = extracted?.target || "";
    const semanticCoherence = this.checkConceptProximity(source.toLowerCase(), target.toLowerCase(), fullContext);
    
    // Signal 3: Context support (is this in a high-signal context like "decided" or "insight"?)
    const contextSupport = this.calculateContextSupport(fullContext, match.index || 0);
    
    // Signal 4: Concept salience (are the concepts important in the overall episode?)
    const conceptSalience = this.calculateConceptSalience([source, target], concepts);
    
    return {
      patternMatchQuality,
      semanticCoherence,
      contextSupport,
      conceptSalience
    };
  }
  
  private calculatePatternMatchQuality(match: RegExpMatchArray, fullContext: string): number {
    const matchLength = match[0]?.length || 0;
    const averageWordLength = 5;
    const expectedTokens = matchLength / averageWordLength;
    
    // Full captures = higher quality
    let captureCount = 0;
    for (let i = 1; i < match.length; i++) {
      if (match[i]) captureCount++;
    }
    
    // Base quality on capture completeness
    if (captureCount === 0) return 0.6; // No captures
    if (captureCount === 1) return 0.8; // One capture (enables pattern)
    if (captureCount >= 2) return 0.95; // Full extraction
    
    return 0.7;
  }
  
  private calculateContextSupport(fullContext: string, matchIndex: number): number {
    // Extract surrounding 100 chars for context analysis
    const contextWindow = fullContext.slice(
      Math.max(0, matchIndex - 50),
      Math.min(fullContext.length, matchIndex + 100)
    ).toLowerCase();
    
    // High-signal contexts
    const highSignalWords = /\b(decided|insight|critical|key point|realized|discovered)\b/;
    const mediumSignalWords = /\b(need|requires|enables|allows|using|with)\b/;
    
    if (highSignalWords.test(contextWindow)) return 1.0;
    if (mediumSignalWords.test(contextWindow)) return 0.85;
    return 0.7; // Default
  }
  
  private calculateConceptSalience(connectedConcepts: string[], allConcepts: string[]): number {
    // Concepts that appear multiple times are more salient
    const allConceptSet = new Set(allConcepts.map(c => c.toLowerCase()));
    let salientCount = 0;
    
    for (const concept of connectedConcepts) {
      if (concept && allConceptSet.has(concept.toLowerCase())) {
        salientCount++;
      }
    }
    
    return salientCount / Math.max(1, connectedConcepts.length);
  }
  
  /**
   * Calculate composite confidence from signals (Session 35)
   * Calibrated weights for combining multiple confidence signals
   */
  private calculateCompositeConfidence(signals: ConfidenceSignals, baseConfidence: number): number {
    // Calibrated weights (these can be tuned via v24a's calibration framework)
    const weights = {
      patternMatch: 0.30,
      semanticCoherence: 0.25,
      contextSupport: 0.25,
      conceptSalience: 0.20
    };
    
    const signalScore = 
      signals.patternMatchQuality * weights.patternMatch +
      signals.semanticCoherence * weights.semanticCoherence +
      signals.contextSupport * weights.contextSupport +
      signals.conceptSalience * weights.conceptSalience;
    
    // Blend signal-derived confidence with pattern base confidence
    // Base confidence captures "enables" vs "predicts" (different reliability)
    const blended = (signalScore * 0.6) + (baseConfidence * 0.4);
    
    return Math.min(1, Math.max(0, blended));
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
        parts.push(` - ${d.text} (importance: ${(d.importance * 100).toFixed(0)}%)`);
      }
    }
    
    if (summary.insights.length > 0) {
      parts.push("\nKey Insights:");
      for (const i of summary.insights) {
        parts.push(` - ${i.text} (novelty: ${(i.novelty * 100).toFixed(0)}%)`);
      }
    }
    
    if (summary.concepts.length > 0) {
      parts.push("\nConcepts: " + summary.concepts.join(", "));
    }

    // Session 32: Include directional relations in summary
    if (summary.conceptRelations && summary.conceptRelations.size > 0) {
      const allRelations: string[] = [];
      for (const [concept, rels] of summary.conceptRelations.entries()) {
        if (rels.length > 0) {
          const relationStrs = rels.map(r => `${r.type}→${r.target}`).slice(0, 2);
          allRelations.push(`${concept}:${relationStrs.join(",")}`);
        }
      }
      if (allRelations.length > 0) {
        parts.push("\nRelations: " + allRelations.slice(0, 5).join("; "));
      }
    }
    
    if (summary.compressedTokenCount > 0 && summary.originalTokenCount > 0) {
      const ratio = summary.originalTokenCount / summary.compressedTokenCount;
      parts.push(`\nCompression: ${summary.originalTokenCount} → ${summary.compressedTokenCount} tokens (${ratio.toFixed(1)}:1)`);
    }
    
    return parts.join("\n");
  }
}

export default EpisodeSummarizer;
