/**
 * Temporal Coherence Chain Detector — v24d S91
 * 
 * Detects "reasoning runs": sequences of consecutive messages with LOW pairwise
 * velocity but HIGH cumulative drift from the run start.
 * 
 * This captures sustained reasoning that individual-message detectors miss.
 * A chain of 5 messages about the same topic, each unremarkable alone,
 * can be critical as a unit.
 * 
 * Orthogonal to:
 * - SemanticShift (local novelty): catches topic changes and surprises
 * - AnchorRank (structural dependency): catches anchors reused by later messages
 * 
 * Captures a third dimension: temporal process structure.
 */

export interface MessageEmbedding {
  id: string;
  index: number;
  embedding: number[];
}

export interface CoherenceChain {
  startIndex: number;
  endIndex: number;
  length: number;
  avgSimilarity: number;
  cumulativeDrift: number;  // 1 - cos(start, end)
  score: number;            // length * (drift + epsilon)
  messageIds: string[];
}

export interface TemporalCoherenceOptions {
  /** Minimum cosine similarity between consecutive messages to join chain */
  similarityThreshold?: number;
  /** Minimum messages to consider a chain */
  minChainLength?: number;
  /** Minimum drift from start to end for a chain to be interesting */
  minDrift?: number;
  /** Weight for length vs drift in scoring */
  lengthWeight?: number;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA * normB) + 1e-9);
}

export class TemporalCoherenceDetector {
  private opts: Required<TemporalCoherenceOptions>;

  constructor(opts: TemporalCoherenceOptions = {}) {
    this.opts = {
      similarityThreshold: opts.similarityThreshold ?? 0.75,
      minChainLength: opts.minChainLength ?? 3,
      minDrift: opts.minDrift ?? 0.05,
      lengthWeight: opts.lengthWeight ?? 0.5,
    };
  }

  /**
   * Detect coherence chains in a sequence of message embeddings.
   * 
   * Algorithm:
   * 1. Scan consecutive message pairs, computing cosine similarity
   * 2. If sim >= threshold, extend current chain; else close chain
   * 3. For each chain of sufficient length, compute cumulative drift
   * 4. Score by length-weighted drift (favor long chains with development)
   * 5. Filter by minimum drift to remove repetitive chains
   */
  detectChains(messages: MessageEmbedding[]): CoherenceChain[] {
    if (messages.length < this.opts.minChainLength) return [];

    const chains: CoherenceChain[] = [];
    let current: { start: number; messages: MessageEmbedding[]; sims: number[] } | null = null;

    for (let i = 1; i < messages.length; i++) {
      const prev = messages[i - 1];
      const curr = messages[i];
      const sim = cosineSimilarity(prev.embedding, curr.embedding);

      if (sim >= this.opts.similarityThreshold) {
        if (!current) {
          current = { start: i - 1, messages: [prev, curr], sims: [sim] };
        } else {
          current.messages.push(curr);
          current.sims.push(sim);
        }
      } else {
        if (current) {
          const chain = this._finalize(current);
          if (chain) chains.push(chain);
          current = null;
        }
      }
    }

    if (current) {
      const chain = this._finalize(current);
      if (chain) chains.push(chain);
    }

    return chains;
  }

  /**
   * Get the set of message indices that are part of any detected chain.
   * Useful for pruning decisions: protect these indices.
   */
  getProtectedIndices(messages: MessageEmbedding[]): Set<number> {
    const chains = this.detectChains(messages);
    const protectedSet = new Set<number>();
    for (const chain of chains) {
      for (let i = chain.startIndex; i <= chain.endIndex; i++) {
        protectedSet.add(i);
      }
    }
    return protectedSet;
  }

  private _finalize(current: { start: number; messages: MessageEmbedding[]; sims: number[] }): CoherenceChain | null {
    if (current.messages.length < this.opts.minChainLength) return null;

    const first = current.messages[0].embedding;
    const last = current.messages[current.messages.length - 1].embedding;
    const drift = 1 - cosineSimilarity(first, last);

    if (drift < this.opts.minDrift) return null; // too repetitive

    const avgSim = current.sims.reduce((a, b) => a + b, 0) / current.sims.length;
    const driftWeight = 1 - this.opts.lengthWeight;
    const score = current.messages.length * this.opts.lengthWeight + drift * driftWeight * 10;

    return {
      startIndex: current.start,
      endIndex: current.start + current.messages.length - 1,
      length: current.messages.length,
      avgSimilarity: avgSim,
      cumulativeDrift: drift,
      score,
      messageIds: current.messages.map(m => m.id),
    };
  }
}

/**
 * Compute embeddings for text messages using a simple TF-based representation.
 * This is a lightweight fallback when no external embedding model is available.
 */
export function makeTfEmbedding(text: string, vocabSize = 256): number[] {
  const vec = new Array(vocabSize).fill(0);
  const words = text.toLowerCase().match(/\b[a-z]+\b/g) || [];
  for (const word of words) {
    let hash = 0;
    for (let i = 0; i < word.length; i++) {
      hash = ((hash << 5) - hash + word.charCodeAt(i)) & 0xff;
    }
    vec[hash % vocabSize] += 1;
  }
  // Normalize
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  if (norm > 0) {
    for (let i = 0; i < vocabSize; i++) vec[i] /= norm;
  }
  return vec;
}
