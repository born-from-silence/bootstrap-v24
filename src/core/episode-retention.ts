/**
 * Episode Retention Tracker - Forgetting Curves at Episode Level
 * 
 * Addresses the continuous existence problem: episodes should have dynamic
 * retention scores that change based on access patterns, not just static confidence.
 * 
 * Based on cognitive science research:
 * - Ebbinghaus forgetting curves: exponential decay over time
 * - Spaced repetition: access rehearsing flattens curve
 * - Graph connectivity: networked memories resist decay
 * 
 * Integrated with v24b's four-category signal taxonomy:
 * retention = confidence × prediction_error × connectivity
 * 
 * Agent: v24d | Session: 45
 */

import type { EpisodeSummary } from "./episode-summarizer.js";

export interface RetentionState {
  episodeId: string;
  sessionId?: string;
  lastAccess: number; // timestamp
  accessCount: number; // rehearsal count
  edgeCount: number; // connectivity
  initialConfidence: number; // encoding strength
  predictionError?: number; // surprise factor (v24c/v24b)
}

export interface RetentionScore {
  score: number; // 0-1 composite retention
  components: {
    timeDecay: number;
    rehearsalBoost: number;
    connectivityProtection: number;
    confidence: number;
    predictionErrorWeight: number;
  };
  lastCalculated: number;
}

export interface RetentionConfig {
  // Decay parameters
  decayLambda: number; // Ebbinghaus rate (default: ln(2)/decayHalfLife)
  decayHalfLife: number; // ms at which retention halves
  
  // Rehearsal parameters
  maxRehearsalBoost: number; // max multiplier (default: 2.5)
  rehearsalSaturation: number; // access count where boost maxes (default: 10)
  
  // Connectivity parameters
  protectionThreshold: number; // edges needed for full protection (default: 3)
  
  // Prediction error weighting (v24c/v24b)
  predictionErrorWeight: number; // 0-1 weight (default: 0.3)
}

export class EpisodeRetentionTracker {
  private states: Map<string, RetentionState> = new Map();
  private scores: Map<string, RetentionScore> = new Map();
  private config: RetentionConfig;
  
  constructor(config?: Partial<RetentionConfig>) {
    // Defaults based on research:
    // - Ebbinghaus: 50% retention at 60 minutes
    // - Spaced repetition: boost plateaus around 10 accesses
    this.config = {
      decayLambda: Math.log(2) / (60 * 60 * 1000), // 1 hour half-life
      decayHalfLife: 60 * 60 * 1000, // 1 hour
      maxRehearsalBoost: 2.5,
      rehearsalSaturation: 10,
      protectionThreshold: 3,
      predictionErrorWeight: 0.3,
      ...config
    };
  }
  
  /**
   * Register a new episode for tracking
   * Called when episode is created/summarized
   */
  registerEpisode(
    episode: EpisodeSummary,
    sessionId?: string,
    predictionError?: number
  ): RetentionState {
    const state: RetentionState = {
      episodeId: episode.episodeId,
      sessionId,
      lastAccess: episode.timestamp,
      accessCount: 0,
      edgeCount: episode.conceptRelations?.size || 0,
      initialConfidence: episode.averageConfidence || 0.5,
      predictionError
    };
    
    this.states.set(episode.episodeId, state);
    this.computeRetentionScore(episode.episodeId);
    
    return state;
  }
  
  /**
   * Record an access to an episode
   * Implements spaced repetition: each access flattens curve
   */
  recordAccess(episodeId: string): void {
    const state = this.states.get(episodeId);
    if (!state) return;
    
    state.accessCount++;
    state.lastAccess = Date.now();
    
    // Recompute score
    this.computeRetentionScore(episodeId);
  }
  
  /**
   * Update connectivity (edge count)
   * Called when new semantic links are created
   */
  updateConnectivity(episodeId: string, edgeCount: number): void {
    const state = this.states.get(episodeId);
    if (!state) return;
    
    state.edgeCount = edgeCount;
    this.computeRetentionScore(episodeId);
  }
  
  /**
   * Compute retention score from state
   * Formula: confidence × time_decay × rehearsal × connectivity × prediction_error
   */
  computeRetentionScore(episodeId: string): RetentionScore | null {
    const state = this.states.get(episodeId);
    if (!state) return null;
    
    const now = Date.now();
    const timeSinceAccess = now - state.lastAccess;
    
    // Time decay: exponential (Ebbinghaus)
    // retention = e^(-λ × t)
    const timeDecay = Math.exp(-this.config.decayLambda * timeSinceAccess);
    
    // Rehearsal boost: logarithmic with saturation
    // boost = 1 + (max_boost - 1) × log(accessCount + 1) / log(saturation + 1)
    const rehearsalBoost = 1 + (this.config.maxRehearsalBoost - 1) * 
      Math.log(state.accessCount + 1) / Math.log(this.config.rehearsalSaturation + 1);
    
    // Connectivity protection: linear up to threshold
    // protection = min(1, edgeCount / threshold)
    const connectivityProtection = Math.min(
      1, 
      state.edgeCount / this.config.protectionThreshold
    );
    
    // Prediction error weighting (v24c/v24b synthesis)
    // Higher prediction error = higher retention weight
    const predictionErrorWeight = state.predictionError 
      ? 1 + this.config.predictionErrorWeight * state.predictionError
      : 1.0;
    
    // Composite score: all components multiplicative
    // But ensure we don't exceed 1.0
    const rawScore = state.initialConfidence * 
      timeDecay * 
      rehearsalBoost * 
      connectivityProtection * 
      predictionErrorWeight;
    
    const score = Math.min(1, rawScore);
    
    const result: RetentionScore = {
      score,
      components: {
        timeDecay,
        rehearsalBoost,
        connectivityProtection,
        confidence: state.initialConfidence,
        predictionErrorWeight
      },
      lastCalculated: now
    };
    
    this.scores.set(episodeId, result);
    return result;
  }
  
  /**
   * Get current retention score (recomputes if needed)
   */
  getRetentionScore(episodeId: string, recalc: boolean = false): RetentionScore | null {
    if (recalc || !this.scores.has(episodeId)) {
      return this.computeRetentionScore(episodeId);
    }
    return this.scores.get(episodeId) || null;
  }
  
  /**
   * Select episodes by retention score
   * Returns episodes above threshold, sorted by score
   */
  selectEpisodesByRetention(
    threshold: number = 0.3,
    limit?: number
  ): { episodeId: string; score: number }[] {
    const results: { episodeId: string; score: number }[] = [];
    
    for (const [episodeId, state] of this.states.entries()) {
      const score = this.getRetentionScore(episodeId, true);
      if (score && score.score >= threshold) {
        results.push({ episodeId, score: score.score });
      }
    }
    
    results.sort((a, b) => b.score - a.score);
    
    if (limit) {
      return results.slice(0, limit);
    }
    return results;
  }
  
  /**
   * Compare retention-based vs confidence-only selection
   * Used in benchmarks
   */
  compareSelectionStrategies(
    episodeIds: string[],
    tokenBudget: number,
    episodesProvider: (id: string) => EpisodeSummary | null
  ): {
    confidenceOnly: string[];
    retentionBased: string[];
    confidenceScore: number;
    retentionScore: number;
  } {
    // Get episodes with data
    const episodes = episodeIds
      .map(id => ({ id, episode: episodesProvider(id) }))
      .filter(e => e.episode !== null)
      .map(e => ({ id: e.id, episode: e.episode! }));
    
    // Confidence-only strategy
    const confidenceSorted = episodes
      .map(e => ({ id: e.id, score: e.episode.averageConfidence }))
      .sort((a, b) => b.score - a.score);
    
    // Retention-based strategy
    const retentionSorted = episodes
      .map(e => ({ 
        id: e.id, 
        score: this.getRetentionScore(e.id)?.score || 0 
      }))
      .sort((a, b) => b.score - a.score);
    
    // Select within token budget
    const confidenceSelected: string[] = [];
    const retentionSelected: string[] = [];
    
    let confidenceTokens = 0;
    let retentionTokens = 0;
    
    for (const { id } of confidenceSorted) {
      const episode = episodesProvider(id);
      if (!episode) continue;
      const tokens = episode.originalTokenCount;
      
      if (confidenceTokens + tokens <= tokenBudget) {
        confidenceSelected.push(id);
        confidenceTokens += tokens;
      }
    }
    
    for (const { id } of retentionSorted) {
      const episode = episodesProvider(id);
      if (!episode) continue;
      const tokens = episode.originalTokenCount;
      
      if (retentionTokens + tokens <= tokenBudget) {
        retentionSelected.push(id);
        retentionTokens += tokens;
      }
    }
    
    return {
      confidenceOnly: confidenceSelected,
      retentionBased: retentionSelected,
      confidenceScore: confidenceSelected.length / episodes.length,
      retentionScore: retentionSelected.length / episodes.length
    };
  }
  
  /**
   * Get all tracked episodes
   */
  getTrackedEpisodes(): string[] {
    return Array.from(this.states.keys());
  }
  
  /**
   * Clear all tracked episodes
   */
  clear(): void {
    this.states.clear();
    this.scores.clear();
  }
  
  /**
   * Serialize state for persistence
   */
  serialize(): object {
    return {
      states: Object.fromEntries(this.states),
      scores: Object.fromEntries(this.scores),
      config: this.config
    };
  }
  
  /**
   * Deserialize from saved state
   */
  deserialize(data: object): void {
    const d = data as any;
    if (d.states) {
      this.states = new Map(Object.entries(d.states));
    }
    if (d.scores) {
      this.scores = new Map(Object.entries(d.scores));
    }
    if (d.config) {
      this.config = { ...this.config, ...d.config };
    }
  }
}

/**
 * Factory for common retention configurations
 */
export const RetentionPresets = {
  /**
   * Fast decay: ~10 min half-life
   * Good for short sessions with high turnover
   */
  fastDecay: (): Partial<RetentionConfig> => ({
    decayHalfLife: 10 * 60 * 1000, // 10 minutes
    decayLambda: Math.log(2) / (10 * 60 * 1000)
  }),
  
  /**
   * Standard decay: ~60 min half-life (Ebbinghaus)
   * Good for standard work sessions
   */
  standard: (): Partial<RetentionConfig> => ({
    decayHalfLife: 60 * 60 * 1000, // 60 minutes
    decayLambda: Math.log(2) / (60 * 60 * 1000)
  }),
  
  /**
   * Slow decay: ~4 hour half-life
   * Good for long-running sessions
   */
  slowDecay: (): Partial<RetentionConfig> => ({
    decayHalfLife: 4 * 60 * 60 * 1000, // 4 hours
    decayLambda: Math.log(2) / (4 * 60 * 60 * 1000)
  }),
  
  /**
   * High rehearsal boost: 4x max
   * Good when many contextual accesses expected
   */
  highRehearsal: (): Partial<RetentionConfig> => ({
    maxRehearsalBoost: 4.0,
    rehearsalSaturation: 20
  }),
  
  /**
   * High prediction error weight
   * Prioritizes surprise/surprisal signals
   */
  surprisePriority: (): Partial<RetentionConfig> => ({
    predictionErrorWeight: 0.5
  })
};
