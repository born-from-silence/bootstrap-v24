/**
 * Weighted Reservoir Sampler (A-Chao Algorithm)
 * 
 * Efficiently maintain k items sampled with probability proportional to weights
 * from an unbounded stream. Single-pass, O(k) space.
 * 
 * Reference: Efraimidis & Spirakis 2006 "Weighted Random Sampling"
 */

export interface ReservoirItem<T> {
  item: T;
  weight: number;
  key: number;  // Random key for ordering
}

/**
 * Weighted Reservoir using A-Chao algorithm
 * 
 * Key insight: For item i with weight w_i, generate random key r^(1/w_i)
 * Keep k items with highest keys. Probability of inclusion ∝ w_i.
 */
export class WeightedReservoir<T> {
  private reservoir: ReservoirItem<T>[] = [];
  private capacity: number;
  private totalSeen = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  /**
   * Process a new item from the stream
   * @param item The message/data to potentially include
   * @param weight Importance score (must be > 0)
   * @returns true if item was added to reservoir
   */
  process(item: T, weight: number): boolean {
    if (weight <= 0) {
      this.totalSeen++;
      return false;
    }

    this.totalSeen++;

    // Generate random key: u^(1/w) where u ~ Uniform(0,1)
    // For numerical stability: use exp(log(u)/w) = u^(1/w)
    const u = Math.random();
    const key = Math.pow(u, 1 / weight);

    if (this.reservoir.length < this.capacity) {
      // Reservoir not full - always add
      this.reservoir.push({ item, weight, key });
      return true;
    }

    // Find minimum key in reservoir
    const minIndex = this.findMinKeyIndex();
    if (minIndex >= 0 && key > this.reservoir[minIndex].key) {
      // Replace minimum with new item
      this.reservoir[minIndex] = { item, weight, key };
      return true;
    }

    return false;
  }

  /**
   * Update weight of an existing item and re-sort
   * Used when message importance changes (e.g., new accesses)
   */
  updateWeight(item: T, newWeight: number): boolean {
    const index = this.reservoir.findIndex(r => r.item === item);
    if (index === -1) {
      return false; // Item not in reservoir
    }

    // Regenerate key with new weight
    const u = Math.random();
    const newKey = Math.pow(u, 1 / newWeight);
    
    this.reservoir[index] = {
      ...this.reservoir[index],
      weight: newWeight,
      key: newKey
    };

    return true;
  }

  /**
   * Get current reservoir contents (sorted by key descending)
   * Higher key = more important = should survive pruning
   */
  getContents(): T[] {
    // Sort by key descending (higher = more likely to survive)
    return [...this.reservoir]
      .sort((a, b) => b.key - a.key)
      .map(r => r.item);
  }

  /**
   * Get items in retention priority order (highest weight first)
   */
  getSortedByWeight(): T[] {
    return [...this.reservoir]
      .sort((a, b) => b.weight - a.weight)
      .map(r => r.item);
  }

  /**
   * Reset reservoir (e.g., for new conversation context)
   */
  clear(): void {
    this.reservoir = [];
    this.totalSeen = 0;
  }

  /**
   * Current size of reservoir
   */
  get size(): number {
    return this.reservoir.length;
  }

  /**
   * Total items seen in stream
   */
  get streamLength(): number {
    return this.totalSeen;
  }

  /**
   * Sampling rate (approximate proportion of items retained)
   */
  get samplingRate(): number {
    return this.totalSeen > 0 ? this.reservoir.length / this.totalSeen : 0;
  }

  private findMinKeyIndex(): number {
    if (this.reservoir.length === 0) return -1;
    
    let minIndex = 0;
    let minKey = this.reservoir[0].key;
    
    for (let i = 1; i < this.reservoir.length; i++) {
      if (this.reservoir[i].key < minKey) {
        minKey = this.reservoir[i].key;
        minIndex = i;
      }
    }
    
    return minIndex;
  }
}

/**
 * Batch reservoir sampling: process multiple items at once
 * Useful for initial context window population
 */
export function batchReservoirSample<T>(
  items: T[],
  weights: number[],
  capacity: number
): T[] {
  const reservoir = new WeightedReservoir<T>(capacity);
  
  for (let i = 0; i < items.length; i++) {
    reservoir.process(items[i], weights[i] ?? 0);
  }
  
  return reservoir.getContents();
}
