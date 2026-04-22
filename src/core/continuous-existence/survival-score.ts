/**
 * Survival Score Framework
 * 
 * Multi-dimensional scoring for what survives in-session pruning.
 * Based on research: cognitive science + surprise theory + information theory + archival science
 */

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  reasoning_content?: string | null;
  timestamp?: number;
  tool_call_id?: string;
  category?: string;
  [key: string]: any;
}

export interface SurvivalScore {
  /** Base recency score (decays with time) */
  recency: number;
  /** Relevance to current task phase */
  phaseRelevance: number;
  /** Information density (novelty vs existing context) */
  informationDensity: number;
  /** Structural centrality in reasoning chains */
  structuralCentrality: number;
  /** Negative: overlap with existing content */
  redundancy: number;
  /** Combined weighted score */
  total: number;
}

export interface SurvivalConfig {
  weights: {
    recency: number;
    phaseRelevance: number;
    informationDensity: number;
    structuralCentrality: number;
    redundancy: number;
  };
  decayRate: number;  // How fast recency decays
  recencyWindow: number;  // ms for full decay
}

/** Default configuration based on research findings */
export const DEFAULT_SURVIVAL_CONFIG: SurvivalConfig = {
  weights: {
    recency: 0.2,           // Baseline: time matters but isn't everything
    phaseRelevance: 0.3,    // High: current task matters most
    informationDensity: 0.25, // Medium-high: novelty from info theory
    structuralCentrality: 0.2, // Medium: maintain reasoning chains
    redundancy: -0.05,     // Penalty for overlap
  },
  decayRate: 0.95,
  recencyWindow: 5 * 60 * 1000,  // 5 minutes = full decay
};

export class SurvivalScorer {
  private config: SurvivalConfig;
  private currentTime: number;
  private currentPhase: string;
  private messageGraph: Map<string, Set<string>>; // message ID -> connected message IDs

  constructor(
    config: SurvivalConfig = DEFAULT_SURVIVAL_CONFIG,
    currentPhase: string = "general"
  ) {
    this.config = config;
    this.currentTime = Date.now();
    this.currentPhase = currentPhase;
    this.messageGraph = new Map();
  }

  /**
   * Calculate survival scores for all messages.
   * Returns scores sorted by total (highest first).
   */
  scoreMessages(messages: Message[]): Map<Message, SurvivalScore> {
    const scores = new Map<Message, SurvivalScore>();
    const existing = new Set<string>();

    // Build structural graph first
    this.buildStructuralGraph(messages);

    // Calculate scores for each message
    for (const msg of messages) {
      const score = this.calculateSingleScore(msg, existing);
      scores.set(msg, score);
      
      // Add content "fingerprint" to existing set for redundancy detection
      if (msg.content) {
        existing.add(this.contentFingerprint(msg.content));
      }
    }

    return scores;
  }

  private calculateSingleScore(
    msg: Message, 
    existing: Set<string>
  ): SurvivalScore {
    const recency = this.calculateRecency(msg);
    const phaseRelevance = this.calculatePhaseRelevance(msg);
    const informationDensity = this.calculateInformationDensity(msg, existing);
    const structuralCentrality = this.calculateStructuralCentrality(msg);
    const redundancy = this.calculateRedundancy(msg, existing);

    const total = 
      this.config.weights.recency * recency +
      this.config.weights.phaseRelevance * phaseRelevance +
      this.config.weights.informationDensity * informationDensity +
      this.config.weights.structuralCentrality * structuralCentrality +
      this.config.weights.redundancy * redundancy;

    return {
      recency,
      phaseRelevance,
      informationDensity,
      structuralCentrality,
      redundancy,
      total,
    };
  }

  /** 
   * Recency decays exponentially based on time delta.
   * Research: "working memory decays in proportion to salience"
   */
  private calculateRecency(msg: Message): number {
    if (!msg.timestamp) return 0.5;
    
    const age = this.currentTime - msg.timestamp;
    const normalizedAge = Math.min(age / this.config.recencyWindow, 1);
    
    // Exponential decay: 1.0 (fresh) -> 0.0 (old)
    return Math.pow(this.config.decayRate, normalizedAge * 10);
  }

  /**
   * Phase relevance: how connected to current task phase.
   * Research: "information relevant to goals prioritizes"
   */
  private calculatePhaseRelevance(msg: Message): number {
    // Tool responses are highly relevant to execution
    if (msg.role === "tool") {
      return this.currentPhase === "execution" ? 1.0 : 0.7;
    }

    // Assistant reasoning depends on phase
    if (msg.role === "assistant") {
      // Presence of reasoning_content indicates analysis/planning
      if (msg.reasoning_content) {
        return this.currentPhase === "planning" ? 1.0 : 0.6;
      }
      return 0.7;
    }

    // User messages always relevant
    if (msg.role === "user") {
      return 0.9;
    }

    // System message
    return 1.0; // Always keep system
  }

  /**
   * Information density: novelty relative to existing content.
   * Research (information theory): "high entropy = high information"
   */
  private calculateInformationDensity(
    msg: Message, 
    existing: Set<string>
  ): number {
    if (!msg.content) return 0.5;

    const fingerprint = this.contentFingerprint(msg.content);
    
    // If exact duplicate, no new information
    if (existing.has(fingerprint)) {
      return 0.1;
    }

    // Calculate approximate entropy via character distribution
    const entropy = this.estimateEntropy(msg.content);
    
    // Normalize: 0.5-1.0 range
    return 0.5 + (entropy / 8) * 0.5;
  }

  /**
   * Structural centrality: how important in reasoning chains.
   * Research: "pattern separation requires non-overlapping representations"
   */
  private calculateStructuralCentrality(msg: Message): number {
    const connections = this.messageGraph.get(msg.role) || new Set();
    
    if (connections.size === 0) return 0.5;
    
    // More connections = more central
    // Normalize: 0.3-1.0 range
    const degree = Math.min(connections.size / 5, 1);
    return 0.3 + degree * 0.7;
  }

  /**
   * Redundancy: overlap with existing content (negative score).
   * Research: "information that doesn't add new value is compressible"
   */
  private calculateRedundancy(
    msg: Message, 
    existing: Set<string>
  ): number {
    if (!msg.content) return 0;

    const fingerprint = this.contentFingerprint(msg.content);
    
    if (existing.has(fingerprint)) {
      return 1.0; // Full redundancy
    }

    // Check for partial overlap via trigrams
    const trigrams = this.extractTrigrams(msg.content);
    let overlapCount = 0;
    for (const tri of trigrams) {
      for (const existingFp of existing) {
        if (existingFp.includes(tri)) {
          overlapCount++;
          break;
        }
      }
    }

    const overlapRatio = trigrams.length > 0 ? overlapCount / trigrams.length : 0;
    return Math.min(overlapRatio, 1.0);
  }

  /** Build connection graph based on temporal proximity and role */
  private buildStructuralGraph(messages: Message[]): void {
    this.messageGraph.clear();

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i]!;
      const connections = new Set<string>();

      // Connect to temporally adjacent messages
      if (i > 0) connections.add(messages[i - 1]!.role);
      if (i < messages.length - 1) connections.add(messages[i + 1]!.role);

      // Connect tool responses to their tool calls
      if (msg.role === "tool" && msg.tool_call_id) {
        const callMsg = messages.find(
          m => m.tool_calls?.some((tc: any) => tc.id === msg.tool_call_id)
        );
        if (callMsg) connections.add(callMsg.role);
      }

      this.messageGraph.set(msg.role, connections);
    }
  }

  /** Simple fingerprint for exact duplicate detection */
  private contentFingerprint(content: string): string {
    // Take first 100 chars normalized
    return content
      .slice(0, 100)
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  /** Estimate Shannon entropy of text */
  private estimateEntropy(text: string): number {
    const freq = new Map<string, number>();
    for (const char of text) {
      freq.set(char, (freq.get(char) || 0) + 1);
    }

    let entropy = 0;
    const len = text.length;
    for (const count of freq.values()) {
      const p = count / len;
      entropy -= p * Math.log2(p);
    }

    return entropy;
  }

  /** Extract trigrams for partial overlap detection */
  private extractTrigrams(text: string): string[] {
    const normalized = text.toLowerCase().replace(/\W+/g, "");
    const trigrams: string[] = [];
    for (let i = 0; i < normalized.length - 2; i++) {
      trigrams.push(normalized.slice(i, i + 3));
    }
    return trigrams;
  }

  /**
   * Select messages to retain within token budget.
   * Returns messages sorted by survival score until budget exhausted.
   */
  selectMessages(
    messages: Message[],
    budget: number,
    estimateTokens: (text: string) => number
  ): Message[] {
    const scores = this.scoreMessages(messages);
    
    // Sort by total score descending
    const scored = Array.from(scores.entries());
    scored.sort((a, b) => b[1].total - a[1].total);

    const selected: Message[] = [];
    let used = 0;

    // System message always first
    const systemMsg = messages.find(m => m.role === "system");
    if (systemMsg) {
      selected.push(systemMsg);
      used += estimateTokens(JSON.stringify(systemMsg));
    }

    // Select by survival score until budget full
    for (const [msg, _score] of scored) {
      if (msg.role === "system") continue; // Already added
      
      const msgTokens = estimateTokens(JSON.stringify(msg));
      if (used + msgTokens <= budget) {
        selected.push(msg);
        used += msgTokens;
      }
    }

    // Sort back to chronological order for coherence
    return selected.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  }
}

// Export factory function for easy integration
export function createSurvivalScorer(
  phase: string = "general"
): SurvivalScorer {
  return new SurvivalScorer(DEFAULT_SURVIVAL_CONFIG, phase);
}
