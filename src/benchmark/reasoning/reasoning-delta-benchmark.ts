/**
 * Reasoning Delta Benchmark (Session 33)
 *
 * Measures whether retrieved context actually changes agent reasoning.
 * Implementation of v24a's proposal + v24d's directional relations.
 *
 * Key innovation: Separates retrieval failure from integration failure.
 *
 * Problem with current benchmarks:
 *   - "Can we retrieve relevant context?"
 *   - Can't distinguish "found but ignored" from "not found"
 *
 * Reasoning delta measures:
 *   - "Does retrieved context change reasoning output?"
 *   - WithContext vs WithoutContext conditions
 *   - Measures divergence, not correctness
 */

import type { EpisodeSummary, DirectedRelation } from "../../core/episode-summarizer.js";

export interface ReasoningTask {
  id: string;
  description: string;        // Task for agent (e.g., "How should we handle sessions?")
  expectedChain: string[];  // Expected concept chain to follow
  relevantConcepts: string[]; // Concepts that should appear in answer
}

export interface ReasoningDeltaResult {
  task: ReasoningTask;
  episode: EpisodeSummary;
  
  // A/B responses
  withContext: ReasoningResponse;    // Condition A: full episode context
  withoutContext: ReasoningResponse; // Condition B: generic background
  
  // Delta measurements
  delta: ReasoningDelta;
}

export interface ReasoningResponse {
  content: string;          // Generated response
  reasoningChain: string[]; // Concepts mentioned in order
  timestamp: number;
}

export interface ReasoningDelta {
  // Primary metric: 0-1, higher = more context influence
  contextInfluenceScore: number;
  
  // Secondary metrics
  relationMention: RelationMentionScore;  // Did we mention source concepts?
  chainFollowing: ChainFollowingScore;   // Did we follow relation chain?
  semanticSimilarity: number;            // TF-IDF cosine similarity
  
  // Diagnostic
  interpretation: string;
}

export interface RelationMentionScore {
  score: number;      // 0-1: % of expected concepts mentioned
  expected: string[]; // Concepts we expected
  found: string[];    // Concepts actually found
  missed: string[];   // Concepts we missed
}

export interface ChainFollowingScore {
  score: number;          // 0-1: did we follow full chain?
  expectedChain: string[];  // JWT → auth → sessions
  actualChain: string[];    // What was actually followed
  breaksAt?: string;       // Where chain was broken (if any)
}

/**
 * Test cases using directional relations
 * 
 * These test whether directional relations actually influence reasoning
 */
export const RELATION_TEST_CASES: ReasoningDeltaTestCase[] = [
  {
    name: "JWT enables auth chain",
    task: {
      id: "auth_solution",
      description: "How should we implement user authentication?",
      expectedChain: ["jwt", "authentication", "sessions"],
      relevantConcepts: ["jwt", "authentication"],
    },
    episode: {
      relations: [
        { type: "enables", source: "jwt", target: "authentication", confidence: 0.9, context: "JWT enables secure authentication" },
        { type: "enables", source: "authentication", target: "sessions", confidence: 0.85, context: "Authentication enables sessions" },
      ],
      // High context influence expected: answer should mention JWT
      expectedInfluence: 0.8,
    },
  },
  {
    name: "Redis requires caching",
    task: {
      id: "performance_solution",
      description: "How should we improve database performance?",
      expectedChain: ["redis", "caching"],
      relevantConcepts: ["redis", "caching"],
    },
    episode: {
      relations: [
        { type: "requires", source: "caching", target: "redis", confidence: 0.85, context: "We need Redis for caching" },
        { type: "decision", source: "decision", target: "redis", confidence: 0.95, context: "Decided to use Redis" },
      ],
      expectedInfluence: 0.7,
    },
  },
  {
    name: "Predicts future need",
    task: {
      id: "planning_solution", 
      description: "What infrastructure should we prepare for scale?",
      expectedChain: ["caching", "redis"],
      relevantConcepts: ["caching", "redis", "scale"],
    },
    episode: {
      relations: [
        { type: "predicts", source: "caching", target: "redis", confidence: 0.75, context: "We'll need Redis for caching at scale" },
      ],
      expectedInfluence: 0.6,
    },
  },
];

export interface ReasoningDeltaTestCase {
  name: string;
  task: ReasoningTask;
  episode: {
    relations: Partial<DirectedRelation>[];
    expectedInfluence: number;
  };
}

/**
 * Reasoning Delta Benchmark Core
 * 
 * Compares reasoning output with vs without directional relation context
 */
export class ReasoningDeltaBenchmark {
  private testCases: ReasoningDeltaTestCase[];
  
  constructor(customCases?: ReasoningDeltaTestCase[]) {
    this.testCases = customCases || RELATION_TEST_CASES;
  }
  
  /**
   * Run full benchmark across all test cases
   */
  async runBenchmark(
    generateResponse: (task: ReasoningTask, context: string) => Promise<string>,
    options: BenchmarkOptions = {}
  ): Promise<ReasoningDeltaBenchmarkResult> {
    const results: ReasoningDeltaResult[] = [];
    
    for (const testCase of this.testCases) {
      const result = await this.runTestCase(testCase, generateResponse);
      results.push(result);
    }
    
    return {
      results,
      summary: this.calculateSummary(results),
      options,
    };
  }
  
  /**
   * Run single test case
   */
  async runTestCase(
    testCase: ReasoningDeltaTestCase,
    generateResponse: (task: ReasoningTask, context: string) => Promise<string>
  ): Promise<ReasoningDeltaResult> {
    // Build context with directional relations
    const withContextPrompt = this.buildContextPrompt(testCase.task, testCase.episode.relations);
    const withoutContextPrompt = this.buildGenericPrompt(testCase.task);
    
    // Generate responses (simulated - actual would call LLM)
    const withContextContent = await generateResponse(testCase.task, withContextPrompt);
    const withoutContextContent = await generateResponse(testCase.task, withoutContextPrompt);
    
    // Parse reasoning chains from responses
    const withContextChain = this.extractReasoningChain(withContextContent, testCase.episode.relations);
    const withoutContextChain = this.extractReasoningChain(withoutContextContent, testCase.episode.relations);
    
    // Build responses
    const withContext: ReasoningResponse = {
      content: withContextContent,
      reasoningChain: withContextChain,
      timestamp: Date.now(),
    };
    
    const withoutContext: ReasoningResponse = {
      content: withoutContextContent,
      reasoningChain: withoutContextChain,
      timestamp: Date.now(),
    };
    
    // Calculate delta
    const delta = this.calculateReasoningDelta(
      withContext,
      withoutContext,
      testCase.task,
      testCase.episode.relations as DirectedRelation[]
    );
    
    // Build minimal episode summary for result
    const episode: EpisodeSummary = {
      episodeId: testCase.name,
      topic: testCase.task.id,
      timestamp: Date.now(),
      duration: 0,
      decisions: [],
      constraints: [],
      insights: [],
      concepts: [...new Set(testCase.episode.relations.map(r => r.source).filter((s): s is string => Boolean(s)))],
      conceptAssociations: new Map(),
      //conceptRelations: new Map(testCase.episode.relations.map(r => [r.source?.toLowerCase() || "", [r as DirectedRelation]])),
      messageCount: 0,
      compressedTokenCount: 0,
      originalTokenCount: 0,
        conceptRelations: new Map(),
        averageConfidence: 0.0,
    };
    
    return {
      task: testCase.task,
      episode,
      withContext,
      withoutContext,
      delta,
    };
  }
  
  /**
   * Calculate reasoning delta metrics
   */
  calculateReasoningDelta(
    withContext: ReasoningResponse,
    withoutContext: ReasoningResponse,
    task: ReasoningTask,
    relations: DirectedRelation[]
  ): ReasoningDelta {
    // Calculate relation mention score
    const relationMention = this.calculateRelationMention(withContext, withoutContext, relations);
    
    // Calculate chain following
    const chainFollowing = this.calculateChainFollowing(withContext, task);
    
    // Calculate semantic similarity
    const semanticSimilarity = this.calculateSemanticSimilarity(withContext.content, withoutContext.content);
    
    // Primary score: combination of mention and chain following
    // Higher when context causes divergence (what we want)
    const contextInfluenceScore = Math.min(1, 
      (relationMention.score * 0.4) + 
      (chainFollowing.score * 0.4) + 
      ((1 - semanticSimilarity) * 0.2)
    );
    
    // Diagnostic interpretation
    let interpretation = "";
    if (contextInfluenceScore > 0.7) {
      interpretation = "Strong context influence: retrieval is working and being used";
    } else if (contextInfluenceScore > 0.4) {
      interpretation = "Moderate context influence: some retrieval integration";
    } else {
      interpretation = "Weak context influence: retrieved context being ignored or not retrieved";
    }
    
    return {
      contextInfluenceScore,
      relationMention,
      chainFollowing,
      semanticSimilarity,
      interpretation,
    };
  }
  
  /**
   * Build prompt with directional relation context
   */
  private buildContextPrompt(task: ReasoningTask, relations: Partial<DirectedRelation>[]): string {
    const relationsText = relations
      .map(r => `${r.source} --${r.type}--> ${r.target}`)
      .join("\n");
    
    return `You are continuing a previous design discussion.\n\n` +
           `Previously established relations:\n${relationsText}\n\n` +
           `Task: ${task.description}\n\n` +
           `Consider the above relations in your response.`;
  }
  
  /**
   * Build generic prompt without context
   */
  private buildGenericPrompt(task: ReasoningTask): string {
    return `Task: ${task.description}\n\n` +
           `Provide your recommendation.`;
  }
  
  /**
   * Extract reasoning chain from response
   */
  private extractReasoningChain(content: string, relations: Partial<DirectedRelation>[]): string[] {
    const chain: string[] = [];
    const contentLower = content.toLowerCase();
    
    for (const relation of relations) {
      if (relation.source && contentLower.includes(relation.source.toLowerCase())) {
        chain.push(relation.source.toLowerCase());
      }
      if (relation.target && contentLower.includes(relation.target.toLowerCase())) {
        chain.push(relation.target.toLowerCase());
      }
    }
    
    return [...new Set(chain)]; // Remove duplicates, preserve order roughly
  }
  
  /**
   * Calculate relation mention score
   */
  private calculateRelationMention(
    withContext: ReasoningResponse,
    withoutContext: ReasoningResponse,
    relations: DirectedRelation[]
  ): RelationMentionScore {
    const expected = [...new Set(relations
      .filter(r => r.source !== "decision")
      .map(r => (r.source || "").toLowerCase()))];
    
    const withContextContent = withContext.content.toLowerCase();
    const found = expected.filter(c => withContextContent.includes(c));
    const missed = expected.filter(c => !withContextContent.includes(c));
    
    return {
      score: expected.length > 0 ? found.length / expected.length : 0,
      expected,
      found,
      missed,
    };
  }
  
  /**
   * Calculate chain following
   */
  private calculateChainFollowing(withContext: ReasoningResponse, task: ReasoningTask): ChainFollowingScore {
    const actualChain = withContext.reasoningChain;
    const expectedChain = task.expectedChain.map(c => c.toLowerCase());
    
    // Check if chains align
    let matches = 0;
    let breakAt: string | undefined;
    
    for (let i = 0; i < expectedChain.length; i++) {
      if (actualChain.includes(expectedChain[i])) {
        matches++;
      } else {
        breakAt = expectedChain[i];
        break;
      }
    }
    
    return {
      score: expectedChain.length > 0 ? matches / expectedChain.length : 0,
      expectedChain,
      actualChain,
      breaksAt: breakAt,
    };
  }
  
  /**
   * Calculate semantic similarity using simple TF-IDF approximation
   * 
   * In production this would use embeddings (cosine similarity of vectors)
   * For benchmark: use term frequency overlap
   */
  private calculateSemanticSimilarity(contentA: string, contentB: string): number {
    const tokensA = this.tokenize(contentA.toLowerCase());
    const tokensB = this.tokenize(contentB.toLowerCase());
    
    const setA = new Set(tokensA);
    const setB = new Set(tokensB);
    
    // Jaccard similarity: intersection / union
    const intersection = new Set([...setA].filter(x => setB.has(x)));
    const union = new Set([...setA, ...setB]);
    
    return union.size > 0 ? intersection.size / union.size : 1;
  }
  
  /**
   * Simple tokenization for similarity calculation
   */
  private tokenize(text: string): string[] {
    return text
      .replace(/[^\w\s]/g, " ")
      .split(/\s+/)
      .filter(t => t.length > 2); // Filter short words
  }
  
  /**
   * Calculate summary statistics
   */
  private calculateSummary(results: ReasoningDeltaResult[]): BenchmarkSummary {
    const scores = results.map(r => r.delta.contextInfluenceScore);
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const min = Math.min(...scores);
    const max = Math.max(...scores);
    
    const aboveThreshold = scores.filter(s => s > 0.5).length;
    const strongInfluence = scores.filter(s => s > 0.7).length;
    
    return {
      totalCases: results.length,
      averageInfluence: avg,
      minInfluence: min,
      maxInfluence: max,
      casesWithInfluence: aboveThreshold,
      casesWithStrongInfluence: strongInfluence,
      interpretation: avg > 0.6 
        ? "Context is being effectively integrated into reasoning"
        : avg > 0.3
        ? "Context has moderate influence on reasoning"
        : "Context is being ignored or not retrieved",
    };
  }
}

export interface BenchmarkOptions {
  semanticSimilarityMethod?: "tfidf" | "embeddings" | "jaccard";
  thresholdStrongInfluence?: number;
}

export interface ReasoningDeltaBenchmarkResult {
  results: ReasoningDeltaResult[];
  summary: BenchmarkSummary;
  options: BenchmarkOptions;
}

export interface BenchmarkSummary {
  totalCases: number;
  averageInfluence: number;
  minInfluence: number;
  maxInfluence: number;
  casesWithInfluence: number;  // > 0.5
  casesWithStrongInfluence: number; // > 0.7
  interpretation: string;
}

export default ReasoningDeltaBenchmark;
