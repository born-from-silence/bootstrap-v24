/**
 * Episode-to-ReasoningDelta Adapter (Session 35 / 38 Integration)
 */
import type { EpisodeSummary, Decision, Insight, Constraint, DirectedRelation } from "../../core/episode-summarizer.js";
import type { ReasoningTask, ReasoningDeltaTestCase, ReasoningDelta, ReasoningResponse, RelationMentionScore, ChainFollowingScore, } from "../reasoning/reasoning-delta-benchmark.js";
import { calibrateEpisodeInfluence, type CalibratedEpisodeInfluence, } from "./signal-calibrator-connector.js";

export interface AdapterConfig {
  minConfidence: number;
  maxRelations: number;
  extractFromDecisions: boolean;
  extractFromInsights: boolean;
  extractFromConstraints: boolean;
  useCalibratedConfidence: boolean;
}

export const DEFAULT_ADAPTER_CONFIG: AdapterConfig = {
  minConfidence: 0.6,
  maxRelations: 10,
  extractFromDecisions: true,
  extractFromInsights: true,
  extractFromConstraints: true,
  useCalibratedConfidence: true,
};

export interface EpisodeWithCalibratedInfluence {
  relations: Array<{
    type: string;
    source: string;
    target: string;
    confidence: number;
    context?: string;
  }>;
  expectedInfluence: number;
  heuristicExpectedInfluence: number;
  calibratedExpectedInfluence: number;
  influenceSource: "heuristic" | "calibrated";
  calibrationData?: CalibratedEpisodeInfluence;
}

interface ExtractedRelation extends DirectedRelation {
  sourceType: "decision" | "insight" | "constraint" | "concept";
  sourceText: string;
}

export class EpisodeToReasoningDeltaAdapter {
  config: AdapterConfig;

  constructor(config: Partial<AdapterConfig> = {}) {
    this.config = { ...DEFAULT_ADAPTER_CONFIG, ...config };
  }

  adapt(episode: EpisodeSummary): ReasoningDeltaTestCase {
    const relations = this.extractRelations(episode);
    const task = this.generateTask(episode, relations);
    const heuristicScore = this.calculateHeuristicExpectedInfluence(episode, relations);
    const calibrationResult = calibrateEpisodeInfluence(episode, relations);
    const useCalibrated = this.config.useCalibratedConfidence && relations.length > 0;
    const expectedInfluence = useCalibrated
      ? calibrationResult.calibratedInfluence
      : heuristicScore.heuristicInfluence;

    return {
      name: `episode_${episode.episodeId}`,
      task,
      episode: {
        relations: relations.map(r => ({
          type: r.type,
          source: r.source,
          target: r.target,
          confidence: r.confidence,
        })),
        expectedInfluence,
      } as { relations: Partial<DirectedRelation>[]; expectedInfluence: number },
    };
  }

  extractRelations(episode: EpisodeSummary): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];

    if (this.config.extractFromDecisions) {
      for (const decision of episode.decisions) {
        const extracted = this.extractFromDecision(decision);
        relations.push(...extracted);
      }
    }

    if (this.config.extractFromInsights) {
      for (const insight of episode.insights) {
        const extracted = this.extractFromInsight(insight);
        relations.push(...extracted);
      }
    }

    if (this.config.extractFromConstraints) {
      for (const constraint of episode.constraints) {
        const extracted = this.extractFromConstraint(constraint);
        relations.push(...extracted);
      }
    }

    const conceptRelations = this.extractFromConcepts(episode.concepts, episode.conceptAssociations);
    relations.push(...conceptRelations);

    return relations
      .filter(r => r.confidence >= this.config.minConfidence)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, this.config.maxRelations);
  }

  generateTask(episode: EpisodeSummary, relations: ExtractedRelation[]): ReasoningTask {
    const concepts = new Set<string>();
    const expectedChain: string[] = [];

    for (const relation of relations) {
      if (relation.source) concepts.add(relation.source);
      if (relation.target) concepts.add(relation.target);
      if (relation.type === "enables" && relation.source && relation.target) {
        expectedChain.push(relation.source, relation.target);
      }
    }

    const description = this.generateTaskDescription(episode.topic, concepts);
    const uniqueChain = [...new Set(expectedChain)].slice(0, 5);
    const relevantConcepts = [...concepts].slice(0, 5);

    return {
      id: `task_${episode.episodeId}`,
      description,
      expectedChain: uniqueChain,
      relevantConcepts,
    };
  }

  calculateHeuristicExpectedInfluence(
    episode: EpisodeSummary,
    relations: ExtractedRelation[]
  ): { heuristicInfluence: number } {
    const decisionScore = Math.min(1, episode.decisions.length * 0.25);
    const insightScore = Math.min(1, episode.insights.length * 0.25);
    const constraintScore = Math.min(1, episode.constraints.length * 0.15);
    const relationScore = Math.min(1, relations.length * 0.1);

    const baseInfluence = (decisionScore * 0.35) +
                         (insightScore * 0.35) +
                         (constraintScore * 0.15) +
                         (relationScore * 0.15);

    return { heuristicInfluence: 0.3 + (baseInfluence * 0.6) };
  }

  measureReasoningDelta(
    withContext: ReasoningResponse,
    withoutContext: ReasoningResponse,
    task: ReasoningTask,
    relations: DirectedRelation[]
  ): ReasoningDelta {
    const relationMention = this.calculateRelationMention(withContext, withoutContext, relations, task);
    const chainFollowing = this.calculateChainFollowing(withContext, task);
    const semanticSimilarity = this.calculateSemanticSimilarity(withContext.content, withoutContext.content);

    const contextInfluenceScore = Math.min(1, (relationMention.score * 0.4) +
                         (chainFollowing.score * 0.4) +
                         ((1 - semanticSimilarity) * 0.2));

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

  private extractFromDecision(decision: Decision): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const text = decision.text.toLowerCase();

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

    return relations;
  }

  private extractFromInsight(insight: Insight): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const text = insight.text.toLowerCase();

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

  private extractFromConstraint(constraint: Constraint): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const text = constraint.text.toLowerCase();

    const mustMatch = text.match(/\b(must|required?|need)\s+(?:to\s+)?(?:use|implement|add)?\s*([a-z]+)/i);
    if (mustMatch) {
      relations.push({
        type: "requires",
        source: constraint.text.slice(0, 20).toLowerCase(),
        target: mustMatch[2].toLowerCase(),
        confidence: 0.7,
        context: constraint.text,
        sourceType: "constraint",
        sourceText: constraint.text,
      });
    }

    return relations;
  }

  private extractFromConcepts(
    concepts: string[],
    associations: Map<string, string[]>
  ): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];

    for (const [concept, related] of associations.entries()) {
      for (const relatedConcept of related) {
        if (relatedConcept !== concept) {
          relations.push({
            type: "decision",
            source: concept.toLowerCase(),
            target: relatedConcept.toLowerCase(),
            confidence: 0.5,
            context: `Concept association: ${concept} ↔ ${relatedConcept}`,
            sourceType: "concept",
            sourceText: `Associated: ${relatedConcept}`,
          });
        }
      }
    }

    for (let i = 0; i < Math.min(concepts.length, 10); i++) {
      for (let j = i + 1; j < Math.min(concepts.length, 10); j++) {
        relations.push({
          type: "decision",
          source: concepts[i].toLowerCase(),
          target: concepts[j].toLowerCase(),
          confidence: 0.4,
          context: `Co-occurring concepts: ${concepts[i]}, ${concepts[j]}`,
          sourceType: "concept",
          sourceText: concepts[j],
        });
      }
    }

    return relations;
  }

  private generateTaskDescription(topic: string, concepts: Set<string>): string {
    const conceptList = [...concepts].slice(0, 5).join(", ");
    return `Consider the episode about "${topic}" which involved: ${conceptList}. How should these concepts relate?`;
  }

  private calculateRelationMention(
    withContext: ReasoningResponse,
    withoutContext: ReasoningResponse,
    relations: DirectedRelation[],
    task: ReasoningTask
  ): RelationMentionScore {
    const withText = withContext.content.toLowerCase();
    const withoutText = withoutContext.content.toLowerCase();

    const expected = task.relevantConcepts || [];
    const found: string[] = [];
    const missed: string[] = [];

    for (const concept of expected) {
      const conceptLower = concept.toLowerCase();
      if (withText.includes(conceptLower)) {
        found.push(concept);
      } else {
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

  private calculateChainFollowing(
    response: ReasoningResponse,
    task: ReasoningTask
  ): ChainFollowingScore {
    const text = response.content.toLowerCase();
    const expectedChain = task.expectedChain || [];
    const actualChain: string[] = [];

    for (const concept of expectedChain) {
      if (text.includes(concept.toLowerCase())) {
        actualChain.push(concept);
      }
    }

    const score = expectedChain.length > 0 ? actualChain.length / expectedChain.length : 0;

    return {
      score,
      expectedChain,
      actualChain,
    };
  }

  private calculateSemanticSimilarity(text1: string, text2: string): number {
    const norm1 = text1.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
    const norm2 = text2.toLowerCase().replace(/[^a-z0-9\s]/g, " ");

    const words1 = new Set(norm1.split(/\s+/).filter(w => w.length > 3));
    const words2 = new Set(norm2.split(/\s+/).filter(w => w.length > 3));

    const intersection = new Set([...words1].filter(w => words2.has(w)));
    const union = new Set([...words1, ...words2]);

    return union.size > 0 ? 1 - (intersection.size / union.size) : 0;
  }
}

export function createEpisodeReasoningAdapter(config?: Partial<AdapterConfig>): EpisodeToReasoningDeltaAdapter {
  return new EpisodeToReasoningDeltaAdapter(config);
}

export default EpisodeToReasoningDeltaAdapter;
