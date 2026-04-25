/**
 * Signal Normalizer
 * 
 * Problem: Different benchmarks use different signal scales
 * - v24d connectivity: raw counts (1-4)
 * - v24d confidence: normalized (0-1)
 * - v24c consensus: normalized (0-1) or counts?
 * 
 * Solution: Convert all signals to z-scores within their type
 * or normalize to 0-1 based on empirical range
 */

export interface SignalRange {
  min: number;
  max: number;
  mean: number;
  std: number;
}

export type SignalType = 'normalized' | 'count' | 'binary' | 'ordinal';

/**
 * Detects signal type from value patterns
 */
export function detectSignalType(name: string, value: number): SignalType {
  const lower = name.toLowerCase();
  
  // Binary signals
  if (value === 0 || value === 1) {
    return 'binary';
  }
  
  // Counts (raw integers typically)
  if (Number.isInteger(value) && value > 1) {
    // Check name patterns for counts
    if (lower.includes('count') || lower.includes('number') || 
        lower.includes('degree') || lower.includes('edges') ||
        lower.includes('num_') || lower.includes('_num') ||
        lower.includes('references') || lower.includes('links')) {
      return 'count';
    }
  }
  
  // Ordinal (small integer range)
  if (Number.isInteger(value) && value >= 1 && value <= 5) {
    if (lower.includes('rank') || lower.includes('level') || 
        lower.includes('tier') || lower.includes('stage')) {
      return 'ordinal';
    }
  }
  
  // Otherwise assume normalized 0-1
  return 'normalized';
}

/**
 * Normalizes a signal to 0-1 range based on observed ranges
 */
export class SignalNormalizer {
  private observedRanges: Map<string, SignalRange> = new Map();
  private historicalValues: Map<string, number[]> = new Map();
  private preconfiguredSignals: Set<string> = new Set();
  
  /**
   * Observe a signal value to build range statistics
   * Only updates if not a preconfigured signal
   */
  observe(name: string, value: number): void {
    // Don't update preconfigured signals - use their fixed ranges
    if (this.preconfiguredSignals.has(name)) {
      // Just track history without updating range
      if (!this.historicalValues.has(name)) {
        this.historicalValues.set(name, []);
      }
      this.historicalValues.get(name)!.push(value);
      return;
    }
    
    if (!this.historicalValues.has(name)) {
      this.historicalValues.set(name, []);
    }
    this.historicalValues.get(name)!.push(value);
    
    // Update statistics
    const values = this.historicalValues.get(name)!;
    this.observedRanges.set(name, {
      min: Math.min(...values),
      max: Math.max(...values),
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      std: this.computeStd(values),
    });
  }
  
  /**
   * Normalize value to 0-1 based on observed range
   */
  normalize(name: string, value: number, fallbackRange?: SignalRange): number {
    const range = this.observedRanges.get(name) || fallbackRange;
    if (!range || range.max === range.min) {
      // Can't normalize, assume already normalized
      return Math.min(Math.max(value, 0), 1);
    }
    const result = (value - range.min) / (range.max - range.min);
    return Math.max(0, Math.min(1, result)); // Clamp to 0-1
  }
  
  /**
   * Normalize to z-score
   */
  normalizeToZScore(name: string, value: number): number {
    const range = this.observedRanges.get(name);
    if (!range || range.std === 0) {
      return 0; // No variance, can't compute z-score
    }
    return (value - range.mean) / range.std;
  }
  
  /**
   * Get percentile (0-1) for a value among observed values
   */
  getPercentile(name: string, value: number): number {
    const values = this.historicalValues.get(name);
    if (!values || values.length === 0) {
      return 0.5; // Unknown, assume middle
    }
    const below = values.filter(v => v < value).length;
    return below / values.length;
  }
  
  /**
   * Calculate standard deviation
   */
  private computeStd(values: number[]): number {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const squaredDiffs = values.map(v => Math.pow(v - mean, 2));
    const variance = squaredDiffs.reduce((a, b) => a + b, 0) / values.length;
    return Math.sqrt(variance);
  }
  
  /**
   * Pre-configure ranges for known signals
   */
  preconfigureRanges(): void {
    // v24d known ranges
    this.observedRanges.set('confidence', { min: 0, max: 1, mean: 0.65, std: 0.25 });
    this.observedRanges.set('connectivity', { min: 1, max: 4, mean: 2.5, std: 0.8 });
    this.observedRanges.set('graph_size', { min: 1, max: 5, mean: 3, std: 1 });
    
    // v24c known ranges
    this.observedRanges.set('consensus', { min: 0, max: 1, mean: 0.5, std: 0.3 });
    this.observedRanges.set('agreement', { min: 0, max: 1, mean: 0.5, std: 0.3 });
    this.observedRanges.set('cross_reference_count', { min: 0, max: 10, mean: 3, std: 2 });
    
    // v24d forgetting curves
    this.observedRanges.set('timeSinceLastAccess', { min: 0, max: 86400000, mean: 3600000, std: 7200000 }); // ms
    this.observedRanges.set('accessCount', { min: 0, max: 20, mean: 3, std: 3 });
    this.observedRanges.set('edges', { min: 0, max: 10, mean: 2, std: 2 });
    
    // v24a semantic shift
    this.observedRanges.set('divergenceScore', { min: 0, max: 1, mean: 0.3, std: 0.2 });
    this.observedRanges.set('semanticShift', { min: 0, max: 1, mean: 0.3, std: 0.2 });
    
    // Mark as preconfigured
    for (const key of this.observedRanges.keys()) {
      this.preconfiguredSignals.add(key);
    }
  }
}

/**
 * Batch normalizes all signals in a scenario
 */
export function normalizeScenarioSignals(
  signals: Record<string, number>,
  normalizer: SignalNormalizer
): Record<string, number> {
  const normalized: Record<string, number> = {};
  
  for (const [name, value] of Object.entries(signals)) {
    // First observe (tracks history, doesn't affect range if preconfigured)
    normalizer.observe(name, value);
    // Then normalize
    normalized[name] = normalizer.normalize(name, value);
  }
  
  return normalized;
}
