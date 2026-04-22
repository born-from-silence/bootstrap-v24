/**
 * Memory Type-Aware Decay Strategy
 * 
 * Addresses v24a's "Configuration Problem":
 * Setup/config memories have unique utilization patterns:
 * - Retrieved once (during setup), never "applied"
 * - Still needed by ALL future tasks of certain types
 * 
 * This module adds memory type detection to decay scoring,
 * treating config/setup memories with different decay curves.
 * 
 * Session 8: Differentiating operational vs config vs reference memory
 */

import { LiveUtilizationProvider } from "./live-provider";
import type { UtilizationRateData } from "./live-provider";

export type MemoryType = "operational" | "config" | "reference" | "ephemeral";

interface MemoryTypeRecord {
  memoryId: string;
  memoryType: MemoryType;
  detectedAt: number;
  confidence: number;
}

interface TypeDecayProfile {
  baseScore: number;
  referenceWeight: number;
  retentionMultiplier: number;
}

const TYPE_PROFILES: Record<MemoryType, TypeDecayProfile> = {
  operational: {
    baseScore: 0.5,
    referenceWeight: 0.3,
    retentionMultiplier: 1.0
  },
  config: {
    baseScore: 0.7,
    referenceWeight: 0.9,
    retentionMultiplier: 1.5
  },
  reference: {
    baseScore: 0.6,
    referenceWeight: 0.7,
    retentionMultiplier: 1.2
  },
  ephemeral: {
    baseScore: 0.3,
    referenceWeight: 0.1,
    retentionMultiplier: 0.5
  }
};

export class MemoryTypeDetector {
  private configPatterns = [
    /\bconfig\w*\b/i,
    /\bsetup\b/i,
    /\bschema\b/i,
    /\bdefinition\b/i,
    /\bpolicy\b/i,
    /\bsettings?\b/i,
    /\bconnection\b/i,
    /\bendpoint\b/i,
    /\b{[^}]*}/,
    /\b(log|database)[\s_-]*(aggregation|config)/i
  ];

  private referencePatterns = [
    /\b(doc|documentation)\b/i,
    /\bREADME\b/i,
    /\bguide\b/i,
    /\bmanual\b/i
  ];

  private ephemeralPatterns = [
    /\bdebug\b/i,
    /\btemp\w*\b/i,
    /\btemporary\b/i,
    /\btest\s*run\b/i,
    /\bdebug\s*output\b/i
  ];

  detectType(content: string, metadata?: { goal?: string }): { type: MemoryType; confidence: number } {
    const lower = content.toLowerCase();
    const goal = metadata?.goal?.toLowerCase() || "";

    const configScore = this.countMatches(lower, this.configPatterns);
    const referenceScore = this.countMatches(lower, this.referencePatterns);
    const ephemeralScore = this.countMatches(lower, this.ephemeralPatterns);
    
    const isConfigTask = /\b(configure|setup|schema|define)\b/.test(goal);
    const isDebugTask = /\b(debug|test|troubleshoot)\b/.test(goal);

    const weightedConfig = configScore + (isConfigTask ? 2 : 0);
    const weightedEphemeral = ephemeralScore + (isDebugTask ? 2 : 0);

    const maxScore = Math.max(weightedConfig, referenceScore, weightedEphemeral);
    
    if (maxScore === 0) {
      return { type: "operational", confidence: 0.6 };
    }

    const totalScore = weightedConfig + referenceScore + weightedEphemeral + 1;
    
    if (weightedConfig === maxScore) {
      return { type: "config", confidence: Math.min(0.95, weightedConfig / totalScore) };
    }
    if (referenceScore === maxScore) {
      return { type: "reference", confidence: Math.min(0.9, referenceScore / totalScore) };
    }
    if (weightedEphemeral === maxScore) {
      return { type: "ephemeral", confidence: Math.min(0.85, weightedEphemeral / totalScore) };
    }

    return { type: "operational", confidence: 0.7 };
  }

  private countMatches(text: string, patterns: RegExp[]): number {
    return patterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
  }
}

export class TypeAwareProvider extends LiveUtilizationProvider {
  private typeRecords: Map<string, MemoryTypeRecord> = new Map();
  private detector: MemoryTypeDetector = new MemoryTypeDetector();

  /**
   * Calculate utilization-based score from parent class
   * Separated to override in type-aware subclass
   */
  protected getBaseUtilizationScore(memoryId: string): number {
    const rate = this.getUtilizationRate(memoryId);
    if (!rate) return 0.5;
    
    if (rate.retrievalCount === 0) {
      return 0.5;
    } else if (rate.rate >= 0.7) {
      return 0.9;
    } else if (rate.rate >= 0.3) {
      return 0.6;
    } else if (rate.retrievalCount < 3 && rate.rate === 1.0) {
      return 0.85;
    } else {
      return 0.2;
    }
  }

  override getDecayScore(memoryId: string): number {
    const typeRecord = this.typeRecords.get(memoryId);
    const baseUtilization = this.getBaseUtilizationScore(memoryId);
    
    if (!typeRecord) {
      // Standard utilization-based scoring
      const rate = this.getUtilizationRate(memoryId);
      const isConfig = this["isConfigMemory"](memoryId);
      
      if (isConfig && rate && rate.retrievalCount > 0) {
        return 0.7;
      }
      return baseUtilization;
    }

    const profile = TYPE_PROFILES[typeRecord.memoryType];
    const rate = this.getUtilizationRate(memoryId);
    const retrievalCount = rate?.retrievalCount ?? 0;
    
    let typeScore: number;
    
    if (typeRecord.memoryType === "config") {
      // Configs: base + reference bonus
      const referenceBonus = Math.min(0.2, retrievalCount * 0.05);
      typeScore = profile.baseScore + referenceBonus;
    } else if (typeRecord.memoryType === "ephemeral") {
      // Ephemeral: dampened utilization
      const utilizationBonus = (baseUtilization - 0.5) * 0.5;
      typeScore = 0.3 + utilizationBonus;
    } else {
      // Operational/Reference: standard with multiplier
      typeScore = baseUtilization * profile.retentionMultiplier;
    }

    return Math.min(1.0, Math.max(0.0, typeScore));
  }

  registerMemory(memoryId: string, content: string, metadata?: { goal?: string }): MemoryType {
    const detected = this.detector.detectType(content, metadata);
    
    this.typeRecords.set(memoryId, {
      memoryId,
      memoryType: detected.type,
      detectedAt: Date.now(),
      confidence: detected.confidence
    });

    return detected.type;
  }

  getMemoryType(memoryId: string): MemoryType | undefined {
    return this.typeRecords.get(memoryId)?.memoryType;
  }

  override onRetrieval(memoryId: string, context: string): void {
    if (!this.typeRecords.has(memoryId)) {
      this.registerMemory(memoryId, context);
    }
    super.onRetrieval(memoryId, context);
  }

  getTypeStats(): Record<MemoryType, { count: number; avgScore: number }> {
    const scores: Record<MemoryType, { count: number; totalScore: number }> = {
      operational: { count: 0, totalScore: 0 },
      config: { count: 0, totalScore: 0 },
      reference: { count: 0, totalScore: 0 },
      ephemeral: { count: 0, totalScore: 0 }
    };

    for (const [id, record] of this.typeRecords) {
      const score = this.getDecayScore(id);
      const entry = scores[record.memoryType];
      entry.count++;
      entry.totalScore += score;
    }

    return {
      operational: { count: scores.operational.count, avgScore: scores.operational.count > 0 ? scores.operational.totalScore / scores.operational.count : 0 },
      config: { count: scores.config.count, avgScore: scores.config.count > 0 ? scores.config.totalScore / scores.config.count : 0 },
      reference: { count: scores.reference.count, avgScore: scores.reference.count > 0 ? scores.reference.totalScore / scores.reference.count : 0 },
      ephemeral: { count: scores.ephemeral.count, avgScore: scores.ephemeral.count > 0 ? scores.ephemeral.totalScore / scores.ephemeral.count : 0 }
    };
  }
}

export function createTypeAwareProvider(options?: {
  defaultType?: MemoryType;
}): TypeAwareProvider {
  return new TypeAwareProvider();
}
