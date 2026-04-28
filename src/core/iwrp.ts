/**
 * Importance-Weighted Reservoir Pruning (IWRP)
 *
 * Problem: Current pruning uses recency (FIFO/LRU), losing critical information silently.
 * Solution: Use predicted utility (FSRS-inspired), not time-since-seen.
 *
 * Algorithm: Weighted Reservoir Sampling (A-Chao)
 * - Single-pass streaming selection - Keep k items with P(i) ∝ w_i
 * - O(k) space regardless of stream length
 * - Supports dynamic weight updates
 */

// Message with importance-weighted metadata
export interface WeightedMessage {
  id: string;
  content: string;
  timestamp: number;
  weight: number; // Computed importance weight
  tokens: number;
  
  // Weight components (for transparency/debugging)
  components: {
    frequency: number;      // log(1 + access_count)
    coherence: number;        // Discourse centrality
    infoGain: number;         // Entropy of responses (surprise)
    bridges: number;          // Cross-thread references
    decay: number;          // Hyperbolic: 1/(1 + k*age)
  };
}

// Reservoir entry with running weight sum
interface ReservoirEntry {
  message: WeightedMessage;
  cumulativeWeight: number; // For A-Chao selection
}

// IWRP Configuration
export interface IWRPConfig {
  reservoirSize: number;    // k: target retention count
  
  // Weight factors (α, β, γ, δ, ε from design)
  weights: {
    frequency: number;        // α: proven utility
    coherence: number;        // β: discourse centrality
    infoGain: number;         // γ: entropy/surprise
    bridges: number;          // δ: linking power
    decay: number;           // ε: temporal relevance
  };
  
  // Decay hyperbolic parameter
  hyperbolicK: number;       // 1/(1 + k * age_ms)
}

// Default config (normalized weights)
export const DEFAULT_IWRP_CONFIG: IWRPConfig = {
  reservoirSize: 100,
  weights: {
    frequency: 0.25,
    coherence: 0.20,
    infoGain: 0.25,
    bridges: 0.15,
    decay: 0.15,
  },
  hyperbolicK: 1 / (24 * 60 * 60 * 1000), // per day
};

/**
 * Compute Fisher-weighted importance for a message
 * Uses multi-factor proxy as specified in v24b design
 */
export function computeMessageWeight(
  message: Omit<WeightedMessage, 'weight' | 'components'>,
  accessHistory: { timestamp: number; coaccessIds: string[] }[],
  config: Partial<IWRPConfig> = {}
): { weight: number; components: WeightedMessage['components'] } {
  const cfg = { ...DEFAULT_IWRP_CONFIG, ...config };
  const now = Date.now();
  const age = now - message.timestamp;
  
  // 1. Frequency: log(1 + access_count)
  const accessCount = accessHistory.length;
  const frequency = Math.log1p(accessCount); // log(1 + count)
  
  // 2. Coherence: TTR (type-token ratio proxy) via co-access patterns
  const uniqueCoaccess = new Set(accessHistory.flatMap(h => h.coaccessIds));
  const totalCoaccess = accessHistory.reduce((sum, h) => sum + h.coaccessIds.length, 0);
  const coherence = totalCoaccess > 0 
    ? uniqueCoaccess.size / Math.sqrt(totalCoaccess + 1) // Normalized TTR proxy
    : 0.5; // Default for isolated messages
  
  // 3. Info gain: high surprise = high importance
  // Proxy: variance in co-access patterns (irregular = surprising)
  const accessIntervals = accessHistory.slice(1).map((h, i) => 
    h.timestamp - accessHistory[i]!.timestamp
  );
  const intervalVariance = accessIntervals.length > 1
    ? variance(accessIntervals) / (mean(accessIntervals) ** 2 + 1)
    : 0.5;
  const infoGain = Math.min(1, intervalVariance * 2); // Cap at 1
  
  // 4. Bridges: cross-thread reference count
  const bridges = accessHistory.reduce((sum, h) => sum + h.coaccessIds.length, 0);
  const normalizedBridges = Math.log1p(bridges);
  
  // 5. Hyperbolic decay: 1/(1 + k * age)
  const decay = 1 / (1 + cfg.hyperbolicK * age);
  
  // Combined Fisher-weighted score
  const weight = 
    cfg.weights.frequency * frequency +
    cfg.weights.coherence * coherence +
    cfg.weights.infoGain * infoGain +
    cfg.weights.bridges * normalizedBridges +
    cfg.weights.decay * decay;
  
  return {
    weight,
    components: { frequency, coherence, infoGain, bridges, decay }
  };
}

/**
 * Weighted Reservoir Sampling (A-Chao algorithm)
 * Single-pass streaming selection with O(k) space
 */
export class ImportanceWeightedReservoir {
  private reservoir: WeightedMessage[] = [];
  private totalWeight: number = 0;
  private config: IWRPConfig;
  private messageCount: number = 0;
  
  constructor(config?: Partial<IWRPConfig>) {
    this.config = { ...DEFAULT_IWRP_CONFIG, ...config };
  }
  
  /**
   * Process a stream of messages
   * Implements A-Chao weighted reservoir sampling
   */
  processStream(messages: WeightedMessage[]): WeightedMessage[] {
    for (const message of messages) {
      this.messageCount++;
      
      if (this.reservoir.length < this.config.reservoirSize) {
        // Fill initial reservoir
        this.reservoir.push(message);
        this.totalWeight += message.weight;
      } else {
        // A-Chao: Replace with probability w_i / (W + w_i)
        // where W is current total weight in reservoir
        const replacementProb = message.weight / (this.totalWeight + message.weight);
        
        if (Math.random() < replacementProb) {
          // Replace random element (uniform among reservoir)
          const replaceIdx = Math.floor(Math.random() * this.reservoir.length);
          const oldWeight = this.reservoir[replaceIdx]!.weight;
          this.reservoir[replaceIdx] = message;
          this.totalWeight = this.totalWeight - oldWeight + message.weight;
        }
      }
    }
    
    return [...this.reservoir];
  }
  
  /**
   * Get current reservoir without processing more
   */
  getReservoir(): WeightedMessage[] {
    return [...this.reservoir];
  }
  
  /**
   * Clear reservoir for new stream
   */
  reset(): void {
    this.reservoir = [];
    this.totalWeight = 0;
    this.messageCount = 0;
  }
  
  /**
   * Statistics for debugging
   */
  getStats(): {
    processed: number;
    retained: number;
    capacity: number;
    avgWeight: number;
    minWeight: number;
    maxWeight: number;
  } {
    const weights = this.reservoir.map(m => m.weight);
    return {
      processed: this.messageCount,
      retained: this.reservoir.length,
      capacity: this.config.reservoirSize,
      avgWeight: weights.length > 0 ? mean(weights) : 0,
      minWeight: weights.length > 0 ? Math.min(...weights) : 0,
      maxWeight: weights.length > 0 ? Math.max(...weights) : 0,
    };
  }
}

// Utility functions
function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function variance(values: number[]): number {
  const m = mean(values);
  return mean(values.map(v => (v - m) ** 2));
}

export default ImportanceWeightedReservoir;
