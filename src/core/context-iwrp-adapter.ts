/**
 * ContextAuthorityLayer + IWRP Integration Adapter
 *
 * Combines v24a ContextAuthorityLayer (context-aware signal switching)
 * with v24b IWRP (Fisher-weighted reservoir sampling)
 */

import {
  ContextAuthorityLayer,
  MemoryContext,
  type SignalAuthority,
  DEFAULT_AUTHORITY_MAP,
} from './context-authority-layer.js';

import {
  ImportanceWeightedReservoir,
  computeMessageWeight,
  DEFAULT_IWRP_CONFIG,
  type WeightedMessage,
  type IWRPConfig,
} from './iwrp.js';

import type {
  RetentionCandidate,
  MemorySignals,
} from './multi-signal-judge.js';

// Extended weighted message with context metadata
export interface ContextWeightedMessage extends WeightedMessage {
  detectedContext: MemoryContext;
  contextConfidence: number;
  activeFactors: string[]; // Which IWRP factors were active
}

// Configuration for the integrated system
export interface ContextIWRPConfig {
  iwrp: Partial<IWRPConfig>;
  authorityMap: Record<MemoryContext, SignalAuthority>;
  factorEmphasis: Record<MemoryContext, {
    frequency: number;
    coherence: number;
    infoGain: number;
    bridges: number;
    decay: number;
  }>;
}

// Default factor emphasis per context
export const DEFAULT_FACTOR_EMPHASIS: ContextIWRPConfig['factorEmphasis'] = {
  [MemoryContext.COLD_START]: {
    frequency: 0.3, coherence: 0.3, infoGain: 0.3, bridges: 0.05, decay: 0.05,
  },
  [MemoryContext.TASK_EXECUTION]: {
    frequency: 0.6, coherence: 0.15, infoGain: 0.1, bridges: 0.1, decay: 0.05,
  },
  [MemoryContext.CONCEPT_EXPLORATION]: {
    frequency: 0.15, coherence: 0.2, infoGain: 0.45, bridges: 0.1, decay: 0.1,
  },
  [MemoryContext.DECISION_JUSTIFICATION]: {
    frequency: 0.2, coherence: 0.3, infoGain: 0.15, bridges: 0.2, decay: 0.15,
  },
  [MemoryContext.ERROR_RECOVERY]: {
    frequency: 0.1, coherence: 0.25, infoGain: 0.3, bridges: 0.15, decay: 0.2,
  },
  [MemoryContext.SUMMARY_REVIEW]: {
    frequency: 0.25, coherence: 0.35, infoGain: 0.05, bridges: 0.25, decay: 0.1,
  },
};

/**
 * Signal extractor for context detection
 */
function extractSignalsFromHistory(
  accessHistory: { timestamp: number; coaccessIds: string[] }[]
): MemorySignals {
  const now = Date.now();
  const lastAccess = accessHistory.length > 0 
    ? accessHistory[accessHistory.length - 1]!.timestamp 
    : now;
  const age = now - lastAccess;
  
  return {
    confidence: accessHistory.length > 0 ? 0.7 : 0.5,
    contradictionSeverity: 0.1,
    forgettingStrength: 0.7,
    accessRecency: accessHistory.length > 0 ? Math.max(0, 1 - age / 86400000) : 0.5,
    accessFrequency: Math.min(1, accessHistory.length / 10),
    importanceScore: accessHistory.length > 0 ? 0.7 : 0.5,
    relevanceScore: 0.6,
  };
}

/**
 * Integrated Context-Aware IWRP Pruner
 */
export class ContextAwareIWRP {
  private contextAuthority: ContextAuthorityLayer;
  private reservoir: ImportanceWeightedReservoir;
  private config: ContextIWRPConfig;
  private currentContext: MemoryContext = MemoryContext.COLD_START;
  
  constructor(config?: Partial<ContextIWRPConfig>) {
    this.config = {
      iwrp: DEFAULT_IWRP_CONFIG,
      authorityMap: DEFAULT_AUTHORITY_MAP,
      factorEmphasis: DEFAULT_FACTOR_EMPHASIS,
      ...config,
    };
    
    this.contextAuthority = new ContextAuthorityLayer();
    this.reservoir = new ImportanceWeightedReservoir(this.config.iwrp);
  }
  
  /**
   * Detect current context from signal patterns
   */
  detectContext(signals: MemorySignals[]): {
    context: MemoryContext;
    confidence: number;
  } {
    const detection = this.contextAuthority.detectContext(signals);
    
    this.currentContext = detection.context;
    this.contextAuthority.setContext(this.currentContext);
    
    return {
      context: detection.context,
      confidence: detection.confidence,
    };
  }
  
  /**
   * Compute context-aware weights for messages
   */
  computeContextWeights(
    messages: Array<{
      id: string;
      content: string;
      timestamp: number;
      tokens: number;
      accessHistory: { timestamp: number; coaccessIds: string[] }[];
    }>
  ): ContextWeightedMessage[] {
    const emphasis = this.config.factorEmphasis[this.currentContext]!;
    
    const contextConfig: Partial<IWRPConfig> = {
      ...this.config.iwrp,
      weights: emphasis,
    };
    
    return messages.map(msg => {
      const result = computeMessageWeight(msg, msg.accessHistory, contextConfig);
      
      const factors = Object.entries(result.components)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name]) => name);
      
      return {
        ...msg,
        weight: result.weight,
        components: result.components,
        detectedContext: this.currentContext,
        contextConfidence: 0.7,
        activeFactors: factors,
      };
    });
  }
  
  /**
   * Prune messages with context-aware importance weighting
   */
  prune(
    messages: Parameters<typeof this.computeContextWeights>[0],
    targetCount: number
  ): ContextWeightedMessage[] {
    // 1. Detect context from signals
    const signals = messages.map(m => extractSignalsFromHistory(m.accessHistory));
    this.detectContext(signals);
    
    // 2. Compute context-aware weights
    const weightedMessages = this.computeContextWeights(messages);
    
    // 3. Reset reservoir with target size
    this.reservoir.reset();
    this.reservoir = new ImportanceWeightedReservoir({
      ...this.config.iwrp,
      reservoirSize: targetCount,
    });
    
    // 4. Process stream
    return this.reservoir.processStream(weightedMessages) as ContextWeightedMessage[];
  }
  
  /**
   * Get current operation stats
   */
  getStats(): {
    currentContext: MemoryContext;
    reservoir: ReturnType<ImportanceWeightedReservoir['getStats']>;
  } {
    return {
      currentContext: this.currentContext,
      reservoir: this.reservoir.getStats(),
    };
  }
}

export default ContextAwareIWRP;
