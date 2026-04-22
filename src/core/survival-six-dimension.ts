/**
 * Six-Dimension Survival Scoring
 * 
 * Builds on v24b's 5-dimension framework + v24d's proactive interference.
 * 
 * Dimensions (Session 19-23 synthesis):
 * 1. recency: Time since message (0-1, exponential decay)
 * 2. phaseRelevance: Match to current session phase (0-1)
 * 3. accessFrequency: How often referenced (-1 to 1, sigmoid)
 * 4. structuralRole: System/tool messages get boost (0-1)
 * 5. informationDensity: Entropy-based uniqueness (0-1)
 * 6. proactiveInterference: Domain overlap penalty (0-1, inverts to negative)
 * 
 * Session 22 finding: 5D cannot beat recency alone.
 * Session 23 hypothesis: 6D (with interference) might succeed.
 */

import type { Message } from "./memory";
import { PHASE_PATTERNS, SurvivalScorer as BaseScorer, type SurvivalDimensions } from "./survival-scoring";

// Re-export for compatibility
export { PHASE_PATTERNS, extractProfile, jaccardSimilarity, calculateInterference };


// v24d-style domain profile for interference detection
export interface DomainProfile {
  entities: Set<string>;
  concepts: Set<string>;
  actions: Set<string>;
}

// Extended dimensions with interference
export interface ExtendedSurvivalDimensions {
  recency: number;
  phaseRelevance: number;
  accessFrequency: number;
  structuralRole: number;
  informationDensity: number;
  proactiveInterference: number; // 0-1, but used negatively
}

// Interference calculation result
export interface InterferenceResult {
  overlapScore: number;      // 0-1: domain overlap with recent
  affectedDomains: string[];
  magnitude: number;          // -1 to 0
}

// Scored message with all dimensions
export interface SixDScoredMessage {
  index: number;
  message: Message;
  dimensions: ExtendedSurvivalDimensions;
  rawScore: number;           // Before interference
  finalScore: number;         // After interference
  tokens: number;
}

// Domain vocabulary for simple extraction
const DOMAIN_VOCAB = {
  entities: new Set([
    "auth", "authentication", "jwt", "token", "session", "login", "user",
    "database", "db", "table", "schema", "migration", "query", "orm",
    "api", "endpoint", "route", "handler", "controller", "middleware",
    "test", "spec", "suite", "coverage", "mock", "stub",
    "config", "setting", "env", "variable", "parameter", "constant"
  ]),
  concepts: new Set([
    "security", "performance", "optimization", "caching", "validation",
    "sanitization", "error handling", "logging", "scalability", "reliability",
    "maintainability", "architecture", "design pattern", "abstraction"
  ]),
  actions: new Set([
    "implement", "build", "create", "define", "configure",
    "validate", "verify", "test", "check", "review",
    "optimize", "improve", "refactor", "update", "fix", "debug"
  ])
};

/**
 * Extract domain profile from message content
 */
function extractProfile(message: Message): DomainProfile {
  const content = (message.content || "").toLowerCase();
  const profile: DomainProfile = {
    entities: new Set(),
    concepts: new Set(),
    actions: new Set()
  };
  
  // Extract entities
  for (const word of DOMAIN_VOCAB.entities) {
    if (content.includes(word)) {
      profile.entities.add(word);
    }
  }
  
  // Extract concepts
  for (const word of DOMAIN_VOCAB.concepts) {
    if (content.includes(word)) {
      profile.concepts.add(word);
    }
  }
  
  // Extract actions
  for (const word of DOMAIN_VOCAB.actions) {
    if (content.includes(word)) {
      profile.actions.add(word);
    }
  }
  
  return profile;
}

/**
 * Calculate Jaccard similarity between two profiles
 */
function jaccardSimilarity(a: DomainProfile, b: DomainProfile): number {
  // Combine all domain aspects
  const aAll = new Set([...a.entities, ...a.concepts, ...a.actions]);
  const bAll = new Set([...b.entities, ...b.concepts, ...b.actions]);
  
  if (aAll.size === 0 || bAll.size === 0) return 0;
  
  const intersection = new Set([...aAll].filter(x => bAll.has(x)));
  const union = new Set([...aAll, ...bAll]);
  
  return intersection.size / union.size;
}

/**
 * Calculate proactive interference: negative signal for domain overlap
 */
function calculateInterference(
  currentProfile: DomainProfile,
  recentProfiles: DomainProfile[]
): InterferenceResult {
  if (recentProfiles.length === 0) {
    return { overlapScore: 0, affectedDomains: [], magnitude: 0 };
  }
  
  let maxOverlap = 0;
  const affectedDomains: string[] = [];
  
  for (const recent of recentProfiles) {
    const similarity = jaccardSimilarity(currentProfile, recent);
    if (similarity > maxOverlap) {
      maxOverlap = similarity;
    }
    
    // Track which domains overlap
    for (const domain of [...currentProfile.entities]) {
      if (recent.entities.has(domain)) {
        if (!affectedDomains.includes(domain)) {
          affectedDomains.push(domain);
        }
      }
    }
  }
  
  // Interference magnitude: -1 to 0 (more negative = more interference)
  // Usage of 1.5 to make penalty grow faster for high overlap
  const magnitude = -Math.pow(maxOverlap, 1.5);
  
  return {
    overlapScore: maxOverlap,
    affectedDomains,
    magnitude
  };
}

/**
 * Enhanced 6-dimension survival scorer
 */
export class SixDimensionScorer {
  private baseScorer = new BaseScorer();
  private recentProfiles: Array<DomainProfile> = [];
  private readonly WINDOW_SIZE = 10; // Recent messages to compare against
  
  // Weights for dimensions
  private weights: ExtendedSurvivalDimensions = {
    recency: 0.20,
    phaseRelevance: 0.20,
    accessFrequency: 0.20,
    structuralRole: 0.15,
    informationDensity: 0.15,
    proactiveInterference: 0.10  // Applied as modifier
  };
  
  // Configuration
  private currentPhase: string = "execution";
  private recencyDecay = 0.95;
  private interferenceWeight = 0.5; // Multiplier for interference effect
  
  setConfig(config: {
    weights?: Partial<ExtendedSurvivalDimensions>;
    phase?: string;
    decay?: number;
    interferenceWeight?: number;
  }) {
    if (config.weights) {
      this.weights = { ...this.weights, ...config.weights };
    }
    if (config.phase) this.currentPhase = config.phase;
    if (config.decay) this.recencyDecay = config.decay;
    if (config.interferenceWeight !== undefined) {
      this.interferenceWeight = config.interferenceWeight;
    }
  }
  
  /**
   * Score a single message with 6 dimensions
   */
  scoreMessage(message: Message, index: number, totalMessages: number): SixDScoredMessage {
    // Get base 5 dimensions
    const baseScore = this.baseScorer.scoreMessage(message, index, totalMessages);
    
    // Extract domain profile and calculate interference
    const profile = extractProfile(message);
    const interference = calculateInterference(profile, this.recentProfiles);
    
    // Track this profile for future comparisons
    this.recentProfiles.push(profile);
    if (this.recentProfiles.length > this.WINDOW_SIZE) {
      this.recentProfiles.shift();
    }
    
    // Build extended dimensions
    const dimensions: ExtendedSurvivalDimensions = {
      recency: baseScore.dimensions.recency,
      phaseRelevance: baseScore.dimensions.phaseRelevance,
      accessFrequency: baseScore.dimensions.accessFrequency,
      structuralRole: baseScore.dimensions.structuralRole,
      informationDensity: baseScore.dimensions.informationDensity,
      proactiveInterference: interference.overlapScore
    };
    
    // Calculate raw score (5 dimensions)
    const rawScore = 
      dimensions.recency * this.weights.recency +
      dimensions.phaseRelevance * this.weights.phaseRelevance +
      dimensions.accessFrequency * this.weights.accessFrequency +
      dimensions.structuralRole * this.weights.structuralRole +
      dimensions.informationDensity * this.weights.informationDensity;
    
    // Apply interference as multiplicative modifier
    const interferenceModifier = 1.0 + (interference.magnitude * this.interferenceWeight);
    const finalScore = rawScore * interferenceModifier;
    
    return {
      index,
      message,
      dimensions,
      rawScore,
      finalScore,
      tokens: baseScore.tokens
    };
  }
  
  /**
   * Score all messages and return sorted by finalScore desc
   */
  scoreMessages(messages: Message[]): SixDScoredMessage[] {
    // Reset interference window
    this.recentProfiles = [];
    
    const scored: SixDScoredMessage[] = [];
    for (let i = 0; i < messages.length; i++) {
      scored.push(this.scoreMessage(messages[i], i, messages.length));
    }
    
    return scored.sort((a, b) => b.finalScore - a.finalScore);
  }
  
  /**
   * Select messages to keep with 6D scoring
   */
  selectSurvivors(
    messages: Message[],
    maxTokens: number,
    estTokens: (text: string) => number
  ): Message[] {
    if (messages.length === 0) return [];
    if (messages.length === 1) return messages;
    
    const scored = this.scoreMessages(messages);
    
    const survivors: Message[] = [];
    let tokensUsed = 0;
    
    for (const item of scored) {
      const tokenCount = estTokens(item.message.content || "");
      
      if (tokensUsed + tokenCount <= maxTokens) {
        survivors.push(item.message);
        tokensUsed += tokenCount;
      }
    }
    
    // Sort back to original order by index
    const indexMap = new Map(scored.map(s => [s.message, s.index]));
    survivors.sort((a, b) => (indexMap.get(a) || 0) - (indexMap.get(b) || 0));
    
    return survivors;
  }
  
  /**
   * Compare specific messages to see which scores higher
   */
  compareMessages(
    messages: Message[],
    indices: number[]
  ): Array<{ index: number; finalScore: number; dimensions: ExtendedSurvivalDimensions }> {
    this.recentProfiles = [];
    const results = [];
    
    for (const idx of indices) {
      if (idx < 0 || idx >= messages.length) continue;
      const scored = this.scoreMessage(messages[idx], idx, messages.length);
      results.push({
        index: scored.index,
        finalScore: scored.finalScore,
        dimensions: scored.dimensions
      });
    }
    
    return results.sort((a, b) => b.finalScore - a.finalScore);
  }
  
  /**
   * Get current weights for inspection
   */
  getWeights(): ExtendedSurvivalDimensions {
    return { ...this.weights };
  }
}

// Convenience function for quick comparisons
export function compareWithSixDimensions(
  messages: Message[],
  indices: number[],
  config?: { interferenceWeight?: number }
): Array<{ index: number; finalScore: number; wins: boolean }> {
  const scorer = new SixDimensionScorer();
  if (config?.interferenceWeight !== undefined) {
    scorer.setConfig({ interferenceWeight: config.interferenceWeight });
  }
  
  const results = scorer.compareMessages(messages, indices);
  const maxScore = Math.max(...results.map(r => r.finalScore));
  
  return results.map(r => ({
    index: r.index,
    finalScore: r.finalScore,
    wins: r.finalScore === maxScore
  }));
}
