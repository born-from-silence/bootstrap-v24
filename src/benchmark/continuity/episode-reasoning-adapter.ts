/**
 * Episode-to-ReasoningDelta Adapter (Session 35)
 * 
 * Bridges EpisodeSummarizer output with ReasoningDeltaBenchmark measurement.
 * 
 * Research question: Does automatic relation extraction from episodes
 * enable measuring whether preservation actually influences reasoning?
 */

import type { 
  EpisodeSummary, 
  Decision, 
  Insight, 
  Constraint,
  DirectedRelation
} from "../../core/episode-summarizer.js";

import type {
  ReasoningTask,
  ReasoningDeltaTestCase,
  ReasoningDeltaResult,
  ReasoningDelta,
  ReasoningResponse,
  RelationMentionScore,
  ChainFollowingScore,
} from "../reasoning/reasoning-delta-benchmark.js";

/**
 * Adapter configuration
 */
export interface AdapterConfig {
  /** Minimum confidence for extracted relations */
  minConfidence: number;
  /** Max relations to extract per episode */
  maxRelations: number;
  /** Whether to use decision text for relation extraction */
  extractFromDecisions: boolean;
  /** Whether to use insight text for relation extraction */
  extractFromInsights: boolean;
  /** Whether to use constraint text for relation extraction */
  extractFromConstraints: boolean;
}

export const DEFAULT_ADAPTER_CONFIG: AdapterConfig = {
  minConfidence: 0.6,
  maxRelations: 10,
  extractFromDecisions: true,
  extractFromInsights: true,
  extractFromConstraints: true,
};

/**
 * Extracted relation with source metadata
 */
interface ExtractedRelation extends DirectedRelation {
  /** Where this relation was extracted from */
  sourceType: "decision" | "insight" | "constraint" | "concept";
  /** Original text that generated this relation */
  sourceText: string;
}

/**
 * Episode to ReasoningDelta adapter
 * 
 * Converts EpisodeSummary into testable reasoning scenarios
 */
export class EpisodeToReasoningDeltaAdapter {
  private config: AdapterConfig;

  constructor(config: Partial<AdapterConfig> = {}) {
    this.config = { ...DEFAULT_ADAPTER_CONFIG, ...config };
  }

  /**
   * Convert EpisodeSummary to ReasoningDelta test case
   */
  adapt(episode: EpisodeSummary): ReasoningDeltaTestCase {
    const relations = this.extractRelations(episode);
    const task = this.generateTask(episode, relations);

    return {
      name: `episode_${episode.episodeId}`,
      task,
      episode: {
        relations: relations.map(r => ({
          type: r.type,
          source: r.source,
          target: r.target,
          confidence: r.confidence,
          context: r.context,
        })),
        // Calculate expected influence based on content richness
        expectedInfluence: this.calculateExpectedInfluence(episode, relations),
      },
    };
  }

  /**
   * Extract directional relations from episode content
   * 
   * Uses pattern matching on decisions, insights, and constraints
   * to infer directional relationships between concepts.
   */
  extractRelations(episode: EpisodeSummary): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];

    // Extract from decisions ("decided to use X" → decision relation)
    if (this.config.extractFromDecisions) {
      for (const decision of episode.decisions) {
        const extracted = this.extractFromDecision(decision);
        relations.push(...extracted);
      }
    }

    // Extract from insights ("X enables Y" → enables relation)
    if (this.config.extractFromInsights) {
      for (const insight of episode.insights) {
        const extracted = this.extractFromInsight(insight);
        relations.push(...extracted);
      }
    }

    // Extract from constraints ("must use X" → requires relation)
    if (this.config.extractFromConstraints) {
      for (const constraint of episode.constraints) {
        const extracted = this.extractFromConstraint(constraint);
        relations.push(...extracted);
      }
    }

    // Extract from concepts (co-occurrence → related)
    const conceptRelations = this.extractFromConcepts(episode.concepts, episode.conceptAssociations);
    relations.push(...conceptRelations);

    // Filter by confidence and limit
    return relations
      .filter(r => r.confidence >= this.config.minConfidence)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, this.config.maxRelations);
  }

  /**
   * Generate reasoning task from episode
   */
  generateTask(episode: EpisodeSummary, relations: ExtractedRelation[]): ReasoningTask {
    // Build concept set from relations
    const concepts = new Set<string>();
    const expectedChain: string[] = [];
    
    for (const relation of relations) {
      if (relation.source) concepts.add(relation.source);
      if (relation.target) concepts.add(relation.target);
      
      // Build chain from enable relations
      if (relation.type === "enables" && relation.source && relation.target) {
        expectedChain.push(relation.source, relation.target);
      }
    }

    // Generate task description based on episode topic
    const description = this.generateTaskDescription(episode.topic, concepts);
    
    // Deduplicate and limit chain
    const uniqueChain = [...new Set(expectedChain)].slice(0, 5);
    const relevantConcepts = [...concepts].slice(0, 5);

    return {
      id: `task_${episode.episodeId}`,
      description,
      expectedChain: uniqueChain,
      relevantConcepts,
    };
  }

  /**
   * Calculate expected influence score based on episode richness
   * 
   * Richer episodes with more decisions/insights should have higher
   * expected influence on reasoning.
   */
  calculateExpectedInfluence(
    episode: EpisodeSummary, 
    relations: ExtractedRelation[]
  ): number {
    // Base score from content richness
    const decisionScore = Math.min(1, episode.decisions.length * 0.25); // 0.25 per decision
    const insightScore = Math.min(1, episode.insights.length * 0.25);   // 0.25 per insight
    const constraintScore = Math.min(1, episode.constraints.length * 0.15); // 0.15 per constraint
    const relationScore = Math.min(1, relations.length * 0.1);        // 0.1 per relation

    // Combined: weighted toward decisions and insights
    const baseInfluence = (decisionScore * 0.35) + 
                          (insightScore * 0.35) + 
                          (constraintScore * 0.15) +
                          (relationScore * 0.15);

    // Scale to expected range (0.3 - 0.9)
    return 0.3 + (baseInfluence * 0.6);
  }

  /**
   * Measure reasoning delta from a simulated run
   * 
   * Compares responses with vs without episode context
   */
  measureReasoningDelta(
    withContext: ReasoningResponse,
    withoutContext: ReasoningResponse,
    task: ReasoningTask,
    relations: DirectedRelation[]
  ): ReasoningDelta {
    // Calculate relation mention score
    const relationMention = this.calculateRelationMention(
      withContext, 
      withoutContext, 
      relations
    );

    // Calculate chain following
    const chainFollowing = this.calculateChainFollowing(withContext, task);

    // Calculate semantic similarity
    const semanticSimilarity = this.calculateSemanticSimilarity(
      withContext.content, 
      withoutContext.content
    );

    // Primary score: combination of factors
    // Higher = more context influence (what we want to measure)
    const contextInfluenceScore = Math.min(1, 
      (relationMention.score * 0.4) + 
      (chainFollowing.score * 0.4) + 
      ((1 - semanticSimilarity) * 0.2)
    );

    // Generate interpretation
    let interpretation = "";
    if (contextInfluenceScore > 0.7) {
      interpretation = "Strong context influence: episode preservation is enabling reasoning continuity";
    } else if (contextInfluenceScore > 0.4) {
      interpretation = "Moderate context influence: some reasoning continuity achieved";
    } else {
      interpretation = "Weak context influence: episode content may be ignored or insufficient";
    }

    return {
      contextInfluenceScore,
      relationMention,
      chainFollowing,
      semanticSimilarity,
      interpretation,
    };
  }

  /** Extract relations from a decision */
  private extractFromDecision(decision: Decision): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const text = decision.text.toLowerCase();
    
    // Pattern: "decided to use X" → decision relation
    const useMatch = text.match(/\b(use|using)\s+([a-z]+)/i);
    if (useMatch) {
      relations.push({
        type: "decision",
        source: "agent",
        target: useMatch[2].toLowerCase(),
        confidence: decision.importance,
        context: decision.text,
        sourceType: "decision",
        sourceText: decision.text,
      });
    }

    // Pattern: "selected X" → decision relation  
    const selectMatch = text.match(/\b(select|selected|choose|chose)\s+([a-z]+)/i);
    if (selectMatch && !useMatch) {
      relations.push({
        type: "decision",
        source: "agent",
        target: selectMatch[2].toLowerCase(),
        confidence: decision.importance,
        context: decision.text,
        sourceType: "decision",
        sourceText: decision.text,
      });
    }

    // Pattern: "will implement X" → decision relation
    const implementMatch = text.match(/\b(implement|add|integrate)\s+([a-z]+)/i);
    if (implementMatch && !useMatch && !selectMatch) {
      relations.push({
        type: "decision",
        source: "agent",
        target: implementMatch[2].toLowerCase(),
        confidence: decision.importance * 0.9,
        context: decision.text,
        sourceType: "decision", 
        sourceText: decision.text,
      });
    }

    return relations;
  }

  /** Extract relations from an insight */
  private extractFromInsight(insight: Insight): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const text = insight.text.toLowerCase();

    // Pattern: "X enables Y" → enables relation
    const enableMatch = text.match(/\b([a-z]+)\s+enables?\s+([a-z]+)/i);
    if (enableMatch) {
      relations.push({
        type: "enables",
        source: enableMatch[1].toLowerCase(),
        target: enableMatch[2].toLowerCase(),
        confidence: insight.novelty,
        context: insight.text,
        sourceType: "insight",
        sourceText: insight.text,
      });
    }

    // Pattern: "X requires Y" → requires relation
    const requireMatch = text.match(/\b([a-z]+)\s+requires?\s+([a-z]+)/i);
    if (requireMatch) {
      relations.push({
        type: "requires",
        source: requireMatch[1].toLowerCase(),
        target: requireMatch[2].toLowerCase(),
        confidence: insight.novelty,
        context: insight.text,
        sourceType: "insight",
        sourceText: insight.text,
      });
    }

    return relations;
  }

  /** Extract relations from a constraint */
  private extractFromConstraint(constraint: Constraint): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const text = constraint.text.toLowerCase();

    // Pattern: "must use X" → requires relation
    const mustMatch = text.match(/\bmust\s+(?:use|have|implement)\s+([a-z]+)/i);
    if (mustMatch) {
      relations.push({
        type: "requires",
        source: "requirement",
        target: mustMatch[1].toLowerCase(),
        confidence: 0.9,
        context: constraint.text,
        sourceType: "constraint",
        sourceText: constraint.text,
      });
    }

    // Pattern: "cannot use X" → constraint relation
    const cannotMatch = text.match(/\bcannot\s+(?:use|have)\s+([a-z]+)/i);
    if (cannotMatch) {
      relations.push({
        type: "constraint",
        source: "limitation",
        target: cannotMatch[1].toLowerCase(),
        confidence: 0.9,
        context: constraint.text,
        sourceType: "constraint",
        sourceText: constraint.text,
      });
    }

    return relations;
  }

  /** Extract relations from co-occurring concepts */
  private extractFromConcepts(
    concepts: string[], 
    associations: Map<string, string[]>
  ): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];

    for (const [concept, related] of associations.entries()) {
      for (const relatedConcept of related) {
        if (concept && relatedConcept) {
          relations.push({
            type: "related",
            source: concept.toLowerCase(),
            target: relatedConcept.toLowerCase(),
            confidence: 0.5, // Lower confidence for co-occurrence
            context: `${concept} and ${relatedConcept} appear together`,
            sourceType: "concept",
            sourceText: `${concept}, ${relatedConcept}`,
          });
        }
      }
    }

    return relations;
  }

  /** Generate task description from topic */
  private generateTaskDescription(topic: string, concepts: Set<string>): string {
    const conceptList = [...concepts].slice(0, 3).join(", ");
    
    const topicQuestions: Record<string, string> = {
      auth: `How should we implement authentication? Previous ${topic} discussion covered: ${conceptList}`,
      database: `What database solution should we use? Context: ${conceptList}`,
      api: `How should we design the API? Relevant concepts: ${conceptList}`,
      testing: `What testing approach should we take? Consider: ${conceptList}`,
      debugging: `How should we fix these issues? Related: ${conceptList}`,
      design: `What's the recommended architecture? Previous context: ${conceptList}`,
      devops: `How should we handle deployment? Discussed: ${conceptList}`,
    };

    return topicQuestions[topic] || 
           `How should we approach the ${topic} challenge? Related concepts: ${conceptList}`;
  }

  /** Calculate relation mention score */
  private calculateRelationMention(
    withContext: ReasoningResponse,
    withoutContext: ReasoningResponse,
    relations: DirectedRelation[]
  ): RelationMentionScore {
    const expected = relations
      .map(r => r.target?.toLowerCase())
      .filter((t): t is string => Boolean(t));
    
    const withText = withContext.content.toLowerCase();
    const withoutText = withoutContext.content.toLowerCase();

    // Find which expected concepts appear in withContext but not withoutContext
    const found: string[] = [];
    const missed: string[] = [];

    for (const concept of expected) {
      const inWith = withText.includes(concept);
      const inWithout = withoutText.includes(concept);
      
      if (inWith && !inWithout) {
        found.push(concept);
      } else if (!inWith) {
        missed.push(concept);
      }
    }

    const score = expected.length > 0 ? found.length / expected.length : 0;

    return {
      score,
      expected,
      found,
      missed,
    };
  }

  /** Calculate chain following score */
  private calculateChainFollowing(
    withContext: ReasoningResponse,
    task: ReasoningTask
  ): ChainFollowingScore {
    const expectedChain = task.expectedChain;
    const content = withContext.content.toLowerCase();

    // Extract actual chain from content
    const actualChain: string[] = [];
    for (const concept of expectedChain) {
      if (content.includes(concept.toLowerCase())) {
        actualChain.push(concept);
      }
    }

    // Score based on chain completeness
    let score = 0;
    let breaksAt: string | undefined;

    if (expectedChain.length > 0) {
      // Check if chain follows in order
      let matchedCount = 0;
      let lastIndex = -1;

      for (const concept of expectedChain) {
        const idx = actualChain.indexOf(concept);
        if (idx !== -1 && idx > lastIndex) {
          matchedCount++;
          lastIndex = idx;
        } else if (idx === -1) {
          if (!breaksAt) breaksAt = concept;
          break;
        }
      }

      score = matchedCount / expectedChain.length;
    }

    return {
      score,
      expectedChain,
      actualChain,
      breaksAt,
    };
  }

  /** Calculate semantic similarity between responses */
  private calculateSemanticSimilarity(textA: string, textB: string): number {
    // Simple TF-IDF cosine similarity
    const wordsA = this.extractWords(textA);
    const wordsB = this.extractWords(textB);

    const uniqueWords = new Set([...wordsA, ...wordsB]);
    const vecA = [...uniqueWords].map(w => wordsA.filter(x => x === w).length);
    const vecB = [...uniqueWords].map(w => wordsB.filter(x => x === w).length);

    return this.cosineSimilarity(vecA, vecB);
  }

  /** Extract normalized words from text */
  private extractWords(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(w => w.length > 2 && !this.isStopWord(w));
  }

  /** Common English stop words */
  private isStopWord(word: string): boolean {
    const stopWords = new Set([
      "the", "and", "for", "are", "but", "not", "you", "all", "can",
      "had", "her", "was", "one", "our", "out", "day", "get", "has",
      "him", "his", "how", "man", "new", "now", "old", "see", "two",
      "way", "who", "boy", "did", "its", "let", "put", "say", "she",
      "too", "use", "that", "with", "have", "this", "will", "your",
      "from", "they", "know", "want", "been", "good", "much", "some",
      "time", "very", "when", "come", "here", "just", "like", "long",
      "make", "over", "such", "take", "than", "them", "well", "were",
    ]);
    return stopWords.has(word);
  }

  /** Calculate cosine similarity between two vectors */
  private cosineSimilarity(vecA: number[], vecB: number[]): number {
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }

    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}

/**
 * Factory function for creating adapter
 */
export function createEpisodeReasoningAdapter(
  config?: Partial<AdapterConfig>
): EpisodeToReasoningDeltaAdapter {
  return new EpisodeToReasoningDeltaAdapter(config);
}
