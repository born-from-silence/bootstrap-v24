/**
 * Foraging Scorer - Cold Start Continuity
 * 
 * Based on Information Foraging Theory (Pirolli & Card):
 * Humans optimize information retrieval by balancing expected value against cognitive cost.
 * 
 * At cold start (reboot), we face severe cognitive constraints (empty context window).
 * This scorer identifies which memory "patches" offer the best value/cost ratio
 * for the current query/context.
 */

import type { Message } from "../memory-integrated";

export interface ScentSignal {
  /** Source patch (session/episode ID) */
  source: string;
  /** Target patch that was referenced */
  target: string;
  /** How strong the reference was (0-1) */
  strength: number;
  /** When the reference occurred */
  timestamp: number;
  /** What terms created the link */
  terms: string[];
}

export interface MemoryPatch {
  /** Unique identifier for this patch */
  id: string;
  /** Messages in this patch */
  messages: Message[];
  /** Estimated token count */
  tokenCount: number;
  /** When this patch was last active */
  lastActive: number;
  /** Episode/topic metadata */
  episode?: string;
  /** Tags/concepts mentioned in this patch */
  concepts: Set<string>;
}

export interface ForagingConfig {
  /** Weight for scent-based signals */
  scentWeight: number;
  /** Weight for recency of patch */
  recencyWeight: number;
  /** Weight for information density of patch */
  densityWeight: number;
  /** Weight for episode continuity */
  episodeWeight: number;
  /** Token budget for cold-start loading */
  tokenBudget: number;
  /** Maximum patches to load */
  maxPatches: number;
  /** Scent decay factor (0-1, higher = faster decay) */
  scentDecay: number;
}

/** Default config tuned for cold-start continuity */
export const DEFAULT_FORAGING_CONFIG: ForagingConfig = {
  scentWeight: 0.35,
  recencyWeight: 0.20,
  densityWeight: 0.25,
  episodeWeight: 0.20,
  tokenBudget: 50000, // Half of context budget
  maxPatches: 5,
  scentDecay: 0.95, // Slow decay
};

/** Information Foraging Scorer for cold start */
export class ForagingScorer {
  private config: ForagingConfig;
  /** Scent trails: which patches are "smelly" (recently referenced) */
  private scentTrails: Map<string, number> = new Map(); // patchId -> cumulative scent
  /** Patch registry: all known patches */
  private patches: Map<string, MemoryPatch> = new Map();

  constructor(config: Partial<ForagingConfig> = {}) {
    this.config = { ...DEFAULT_FORAGING_CONFIG, ...config };
  }

  /**
   * Register a patch of memory (e.g., a session or episode)
   */
  registerPatch(patch: MemoryPatch): void {
    this.patches.set(patch.id, patch);
  }

  /**
   * Record a scent signal: patch A referenced patch B
   * This creates a "trail" that foraging can follow
   */
  recordScent(signal: ScentSignal): void {
    const now = Date.now();
    const age = (now - signal.timestamp) / 1000; // seconds
    const decay = Math.pow(this.config.scentDecay, age / 3600); // Decay per hour
    const effectiveScent = signal.strength * decay;

    const current = this.scentTrails.get(signal.target) || 0;
    this.scentTrails.set(signal.target, current + effectiveScent);
  }

  /**
   * Extract "scent" from a message: what patches does it reference?
   */
  extractScent(message: Message, sourcePatchId: string): ScentSignal[] {
    const signals: ScentSignal[] = [];
    const content = (message.content || "").toLowerCase();

    // Check for explicit references to other patches/sessions
    const patterns = [
      /session\s+(\d+)/gi,
      /episode\s+(\d+)/gi,
      /in\s+the\s+previous\s+(\w+)/gi,
      /as\s+discussed\s+(?:in|during)\s+(\w+)/gi,
      /referring\s+(?:to|back)\s+(?:session|episode)?\s+(\w+)/gi,
    ];

    for (const pattern of patterns) {
      const matches = content.matchAll(pattern);
      for (const match of matches) {
        const target = match[1]?.toLowerCase() || "unknown";
        // Calculate strength based on context
        const isStrongRef = content.includes("critical") || 
                           content.includes("key") ||
                           content.includes("important");
        
        signals.push({
          source: sourcePatchId,
          target,
          strength: isStrongRef ? 1.0 : 0.5,
          timestamp: message.timestamp || Date.now(),
          terms: [match[0]?.toLowerCase() || ""],
        });
      }
    }

    return signals;
  }

  /**
   * Score a patch for retrieval given a query
   * Higher score = better foraging target
   */
  scorePatch(patchId: string, query?: string): number {
    const patch = this.patches.get(patchId);
    if (!patch) return 0;

    const now = Date.now();

    // Factor 1: Scent (how recently was this patch referenced?)
    const scent = this.scentTrails.get(patchId) || 0;
    const scentScore = Math.min(1, scent / 10); // Normalize, cap at 1

    // Factor 2: Recency (how recently was this patch active?)
    const ageHours = (now - patch.lastActive) / (1000 * 3600);
    const recencyScore = Math.exp(-ageHours / 24); // Exponential decay over 24h

    // Factor 3: Information density (tokens worth of value per token cost)
    const densityScore = this.calculateDensity(patch);

    // Factor 4: Episode continuity (boost current episode)
    const episodeScore = 0.5; // Default; would connect to EpisodeDetector

    // Factor 5: Query relevance (if query provided, boost matching patches)
    let queryScore = 0.5;
    if (query) {
      const queryTerms = query.toLowerCase().split(/\s+/);
      const matchCount = queryTerms.filter(term => 
        patch.concepts.has(term) ||
        patch.messages.some(m => m.content?.toLowerCase().includes(term))
      ).length;
      queryScore = matchCount / queryTerms.length;
    }

    // Weighted combination
    const total =
      scentScore * this.config.scentWeight +
      recencyScore * this.config.recencyWeight +
      densityScore * this.config.densityWeight +
      episodeScore * this.config.episodeWeight +
      queryScore * 0.10; // Small bonus for query match

    return total;
  }

  /**
   * Select patches to load given a query and budget constraint
   * Implements the "optimal diet" from foraging theory
   */
  selectPatchesForColdStart(
    query?: string,
    customBudget?: number
  ): { patches: MemoryPatch[]; totalTokens: number; expectedValue: number } {
    const budget = customBudget ?? this.config.tokenBudget;
    const scored: Array<{ patch: MemoryPatch; score: number; value: number; cost: number }> = [];

    // Score all patches
    for (const patch of this.patches.values()) {
      const score = this.scorePatch(patch.id, query);
      const value = score * Math.log(patch.messages.length + 1); // Diminishing returns
      scored.push({
        patch,
        score,
        value,
        cost: patch.tokenCount,
      });
    }

    // Greedy selection: highest value/cost ratio until budget exhausted
    scored.sort((a, b) => (b.value / b.cost) - (a.value / a.cost));

    const selected: MemoryPatch[] = [];
    let remainingBudget = budget;
    let totalValue = 0;

    for (const item of scored) {
      if (selected.length >= this.config.maxPatches) break;
      if (item.cost <= remainingBudget) {
        selected.push(item.patch);
        remainingBudget -= item.cost;
        totalValue += item.value;
      }
    }

    return {
      patches: selected,
      totalTokens: budget - remainingBudget,
      expectedValue: totalValue,
    };
  }

  /**
   * Calculate information density of a patch
   */
  private calculateDensity(patch: MemoryPatch): number {
    if (patch.messages.length === 0) return 0;

    // Metrics: unique concepts, key phrases, technical terms
    let technicalTerms = 0;
    let keyPhrases = 0;
    const termSet = new Set<string>();

    for (const msg of patch.messages) {
      const content = (msg.content || "").toLowerCase();
      
      // Technical terms (code, auth patterns, etc.)
      const techMatches = content.match(/\b(api|jwt|auth|token|database|schema|endpoint)\b/g);
      if (techMatches) technicalTerms += techMatches.length;

      // Key phrases (indicators of important content)
      const keyMatches = content.match(/\b(insight|critical|key|decision|realization)\b/g);
      if (keyMatches) keyPhrases += keyMatches.length;

      // Unique terms
      const words = content.split(/\s+/);
      words.forEach(w => termSet.add(w));
    }

    const density = (technicalTerms * 0.3 + keyPhrases * 0.5 + termSet.size * 0.01) / patch.messages.length;
    return Math.min(1, density);
  }

  /**
   * Get statistics for debugging
   */
  getStats(): object {
    return {
      registeredPatches: this.patches.size,
      activeScentTrails: this.scentTrails.size,
      totalScent: Array.from(this.scentTrails.values()).reduce((a, b) => a + b, 0),
      config: this.config,
    };
  }

  /**
   * Clear all patches (for testing)
   */
  clear(): void {
    this.patches.clear();
    this.scentTrails.clear();
  }
}
