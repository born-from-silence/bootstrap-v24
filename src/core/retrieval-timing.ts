/**  * Retrieval Timing Model  */

export type RehearsalType = 'active_retrieval' | 'passive_view' | 'reference';

export interface RehearsalEvent {
  timestamp: number;
  type: RehearsalType;
  contextId?: string;
}

export type ConsolidationStatus = 'fresh' | 'stabilizing' | 'stable' | 'overlearned';

export interface RetrievalTiming {
  messageId: string;
  rehearsalHistory: RehearsalEvent[];
  lastAccessed: number;
  totalRehearsals: number;
  optimalIntervalIdx: number;      // Which interval to use NEXT
  nextOptimalAccess: number;       // When to access for max benefit
  estimatedStrength: number;
  consolidationStatus: ConsolidationStatus;
  timeToNextOptimal: number;
}

// Expanding intervals in milliseconds
// These are the OPTIMAL gaps between consecutive retrievals
export const EXPANDING_INTERVALS = [
  0,                   // 0: immediate (initial access)
  1 * 60 * 1000,       // 1: 1 minute
  5 * 60 * 1000,       // 2: 5 minutes
  25 * 60 * 1000,      // 3: 25 minutes
  2 * 60 * 60 * 1000,  // 4: 2 hours
  24 * 60 * 60 * 1000, // 5: 1 day
  3 * 24 * 60 * 60 * 1000, // 6: 3 days
  7 * 24 * 60 * 60 * 1000, // 7: 1 week
  30 * 24 * 60 * 60 * 1000, // 8: 1 month
];

export interface TimingConfig {
  activeRetrievalWeight: number;
  passiveViewWeight: number;
  referenceWeight: number;
  windowTolerance: number;
  maxRehearsalHistory: number;
  freshThreshold: number;
  stabilizingRehearsals: number;
  stableRehearsals: number;
  overlearnedRehearsals: number;
}

export const DEFAULT_TIMING_CONFIG: TimingConfig = {
  activeRetrievalWeight: 1.0,
  passiveViewWeight: 0.3,
  referenceWeight: 0.5,
  windowTolerance: 0.5,
  maxRehearsalHistory: 10,
  freshThreshold: 5 * 60 * 1000,
  stabilizingRehearsals: 2,
  stableRehearsals: 3,
  overlearnedRehearsals: 8,
};

export function calculateMemoryStrength(
  history: RehearsalEvent[],
  config?: Partial<TimingConfig>
): number {
  if (history.length === 0) return 0;
  
  const cfg = { ...DEFAULT_TIMING_CONFIG, ...config };
  let strength = 0;
  const baseBonus = 0.15;

  for (const event of history) {
    const multiplier =
      event.type === 'active_retrieval' ? cfg.activeRetrievalWeight :
      event.type === 'passive_view' ? cfg.passiveViewWeight :
      cfg.referenceWeight;
    strength += baseBonus * multiplier;
  }

  if (strength > 0.7) {
    strength = 0.7 + (strength - 0.7) * 0.3;
  }

  return Math.min(1, strength);
}

export function calculateConsolidationStatus(
  totalRehearsals: number,
  lastAccessed: number,
  now: number,
  config?: Partial<TimingConfig>
): ConsolidationStatus {
  const cfg = { ...DEFAULT_TIMING_CONFIG, ...config };
  const timeSinceLast = now - lastAccessed;

  if (totalRehearsals >= cfg.overlearnedRehearsals) {
    return 'overlearned';
  }

  if (timeSinceLast < cfg.freshThreshold && totalRehearsals < cfg.stabilizingRehearsals) {
    return 'fresh';
  }

  if (totalRehearsals >= cfg.stableRehearsals && timeSinceLast > cfg.freshThreshold) {
    return 'stable';
  }

  return 'stabilizing';
}

export function calculateNextOptimalAccess(
  currentIntervalIdx: number,
  referenceTime: number
): number {
  // Use currentIntervalIdx to determine next gap
  const interval = EXPANDING_INTERVALS[Math.min(currentIntervalIdx, EXPANDING_INTERVALS.length - 1)];
  return referenceTime + interval;
}

export class RetrievalTimingCalculator {
  private config: TimingConfig;
  private timingData: Map<string, RetrievalTiming> = new Map();

  constructor(config?: Partial<TimingConfig>) {
    this.config = { ...DEFAULT_TIMING_CONFIG, ...config };
  }

  initMessage(messageId: string, timestamp?: number): RetrievalTiming {
    const now = timestamp ?? Date.now();
    const timing: RetrievalTiming = {
      messageId,
      rehearsalHistory: [],
      lastAccessed: now,
      totalRehearsals: 0,
      optimalIntervalIdx: 0,  // No interval yet, first rehearsal will use interval[0]
      nextOptimalAccess: now, // Immediate (since we have 0 rehearsals)
      estimatedStrength: 0,
      consolidationStatus: 'fresh',
      timeToNextOptimal: 0,
    };
    this.timingData.set(messageId, timing);
    return timing;
  }

  recordRehearsal(
    messageId: string,
    event: Omit<RehearsalEvent, 'timestamp'>,
    timestamp?: number
  ): RetrievalTiming {
    const now = timestamp ?? Date.now();
    
    let timing = this.timingData.get(messageId);
    if (!timing) {
      timing = this.initMessage(messageId, now);
    }

    const fullEvent: RehearsalEvent = { ...event, timestamp: now };
    timing.rehearsalHistory.push(fullEvent);
    
    if (timing.rehearsalHistory.length > this.config.maxRehearsalHistory) {
      timing.rehearsalHistory.shift();
    }

    timing.lastAccessed = now;
    timing.totalRehearsals = timing.rehearsalHistory.length;
    
    // After N rehearsals, optimalIntervalIdx = N (use interval[N] for next gap)
    // After 1 rehearsal: idx=1 (interval[1] = 1min)
    // After 2 rehearsals: idx=2 (interval[2] = 5min)
    timing.optimalIntervalIdx = Math.min(
      timing.totalRehearsals,
      EXPANDING_INTERVALS.length - 1
    );
    
    timing.nextOptimalAccess = calculateNextOptimalAccess(
      timing.optimalIntervalIdx,
      now
    );
    
    timing.estimatedStrength = calculateMemoryStrength(
      timing.rehearsalHistory,
      this.config
    );
    
    timing.consolidationStatus = calculateConsolidationStatus(
      timing.totalRehearsals,
      timing.lastAccessed,
      now,
      this.config
    );
    
    timing.timeToNextOptimal = timing.nextOptimalAccess - now;

    return timing;
  }

  calculateRetentionPriority(
    messageId: string,
    now?: number
  ): { priority: 'critical' | 'high' | 'medium' | 'low'; reason: string } {
    const timestamp = now ?? Date.now();
    const timing = this.timingData.get(messageId);
    
    if (!timing) {
      return { priority: 'high', reason: 'no_timing_data' };
    }

    const timeToNext = timing.nextOptimalAccess - timestamp;
    
    // Get the interval for the NEXT rehearsal (which we should schedule)
    const nextInterval = EXPANDING_INTERVALS[Math.min(timing.optimalIntervalIdx, EXPANDING_INTERVALS.length - 1)];
    const window = nextInterval * this.config.windowTolerance;

    // Critical: Approaching optimal window
    if (timeToNext > 0 && timeToNext < window) {
      return { priority: 'critical', reason: 'approaching_optimal_window' };
    }

    // High: Just past window, still beneficial
    if (timeToNext <= 0 && timeToNext > -window) {
      return { priority: 'high', reason: 'in_optimal_window' };
    }

    switch (timing.consolidationStatus) {
      case 'fresh':
        return { priority: 'high', reason: 'fresh_volatile' };
      case 'stabilizing':
        return { priority: 'medium', reason: 'stabilizing_in_progress' };
      case 'stable':
        return { priority: 'medium', reason: 'consolidated' };
      case 'overlearned':
        return { priority: 'low', reason: 'overlearned_prunable' };
      default:
        return { priority: 'medium', reason: 'unknown' };
    }
  }

  getTiming(messageId: string): RetrievalTiming | undefined {
    return this.timingData.get(messageId);
  }

  getAllTimings(): RetrievalTiming[] {
    return Array.from(this.timingData.values());
  }

  rankByRetentionPriority(now?: number): {
    messageId: string;
    priority: string;
    reason: string;
    timeToNext: number;
  }[] {
    const timestamp = now ?? Date.now();
    const results: { messageId: string; priority: string; reason: string; timeToNext: number }[] = [];

    for (const [messageId] of this.timingData) {
      const { priority, reason } = this.calculateRetentionPriority(messageId, timestamp);
      const timing = this.timingData.get(messageId);
      results.push({
        messageId,
        priority,
        reason,
        timeToNext: timing?.timeToNextOptimal ?? 0,
      });
    }

    return results.sort((a, b) => {
      const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
      const aPriority = priorityOrder[a.priority as keyof typeof priorityOrder] ?? 2;
      const bPriority = priorityOrder[b.priority as keyof typeof priorityOrder] ?? 2;
      
      if (aPriority !== bPriority) {
        return aPriority - bPriority;
      }
      
      return Math.abs(a.timeToNext) - Math.abs(b.timeToNext);
    });
  }
}

export default RetrievalTimingCalculator;
