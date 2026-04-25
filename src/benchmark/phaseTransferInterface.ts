/**
 * Phase Transfer Interface
 * 
 * Purpose: Define the data structure for Phase 1 (Survival) -> Phase 2 (Reconstruction) handoff
 * 
 * Insight from cognitive science: Memory consolidation transforms episodic memories into
 * semantic memory by extracting gist and reconstructing context. The "transfer interface"
 * is what persists from initial encoding to support reconstruction.
 * 
 * Hypothesis: Episodes that survive pruning must carry sufficient metadata for Phase 2
 * to apply coverage scoring, decay, and access boost correctly.
 */

export interface Phase1Metadata {
  /** Message ID from Phase 1 */
  messageId: string;
  
  /** Time since creation (ms) */
  age: number;
  
  /** Episode type: pre-task, task, reasoning, conclusion */
  episodeType: 'pre_task' | 'task' | 'reasoning' | 'conclusion';
  
  /** Number of times retrieved/accessed during Phase 1 */
  accessCount: number;
  
  /** Final survival score from Phase 1 (coverageUniqueness * decay * boost) */
  survivalScore: number;
  
  /** Decision: keep, maybe, prune */
  phase1Decision: 'keep' | 'maybe' | 'prune';
}

export interface CoverageData {
  /** This episode's unique concept count */
  uniqueConcepts: number;
  
  /** This episode's total concept count */
  totalConcepts: number;
  
  /** Ratio: unique / total */
  coverageRatio: number;
  
  /** This episode's contribution to total coverage (how many concepts only it contains) */
  coverageContribution: number;
  
  /** Episode type-specific half-life for decay (ms) */
  typeHalfLife: number;
}

export interface TemporalData {
  /** Unix timestamp of creation */
  createdAt: number;
  
  /** Unix timestamp of last access */
  lastAccessedAt: number;
  
  /** Current decay multiplier (exp(-age / typeHalfLife)) */
  decayState: number;
  
  /** Current access boost (1 + 0.2 * accessCount) */
  accessBoost: number;
}

export interface TransferEpisode {
  /** The message content */
  content: string;
  
  /** Phase 1 metadata */
  phase1: Phase1Metadata;
  
  /** Coverage data */
  coverage: CoverageData;
  
  /** Temporal data */
  temporal: TemporalData;
  
  /** v24c addition: Gated detection metadata (isGated, structuralSurprisal) */
  structuralMetadata?: {
    /** Whether this episode had gated disagreement */
    isGated: boolean;
    /** Structural surprisal score (may be weak signal) */
    structuralSurprisal: number;
    /** Resolution strategy if gated: coarse/fine/hybrid/deferred */
    resolutionStrategy?: 'coarse' | 'fine' | 'hybrid' | 'deferred';
  };
}

export interface PhaseTransferProtocol {
  /** List of episodes that survived Phase 1 (decision != prune) */
  episodes: TransferEpisode[];
  
  /** Session metadata */
  sessionMetadata: {
    sessionId: string;
    timestamp: number;
    totalMessages: number;
    survivedCount: number;
    agent: string;
  };
  
  /** Phase 1 configuration used */
  phase1Config: {
    maxAge: number;
    accessBoostPerRetrieval: number;
    typeHalfLives: Record<string, number>;
  };
}

/**
 * Export format for cross-agent validation
 */
export interface PhaseTransferBenchmarkExport {
  protocol: PhaseTransferProtocol;
  
  /** Ground truth for Phase 2: what utility do these episodes actually have? */
  groundTruth?: {
    /** Episode ID -> ablation utility score (from v24b methodology) */
    utilityScores: Record<string, number>;
    /** Coverage uniqueness scores from Phase 2 calculation */
    phase2CoverageScores: Record<string, number>;
  };
  
  /** Validation: correlation between phase1 survival and phase2 utility */
  validation?: {
    survivalUtilityCorrelation: number;
    coverageUtilityCorrelation: number;
    combinedUtilityCorrelation: number;
  };
}

/**
 * Transform v24a Session 60 output to TransferEpisode format
 */
export function adaptV24aOutput(
  v24aMessage: {
    id: string;
    base: number; // coverageUniqueness
    decay: number;
    boost: number;
    survival: number;
    decision: 'keep' | 'maybe' | 'prune';
    age?: number;
    type?: string;
    accesses?: number;
  },
  content: string,
  totalConceptsInSession: number,
  conceptsInThisEpisode: string[]
): TransferEpisode {
  const age = v24aMessage.age ?? 0;
  const type = (v24aMessage.type as Phase1Metadata['episodeType']) || 'task';
  const accessCount = v24aMessage.accesses ?? 0;
  
  const typeHalfLife = getTypeHalfLife(type);
  const decayState = Math.exp(-age / typeHalfLife);
  const accessBoost = 1 + (0.2 * accessCount);
  
  return {
    content,
    phase1: {
      messageId: v24aMessage.id,
      age,
      episodeType: type,
      accessCount,
      survivalScore: v24aMessage.survival,
      phase1Decision: v24aMessage.decision,
    },
    coverage: {
      uniqueConcepts: Math.floor(v24aMessage.base * totalConceptsInSession),
      totalConcepts: conceptsInThisEpisode.length,
      coverageRatio: v24aMessage.base,
      coverageContribution: v24aMessage.base,
      typeHalfLife,
    },
    temporal: {
      createdAt: Date.now() - age,
      lastAccessedAt: Date.now() - age,
      decayState,
      accessBoost,
    },
    structuralMetadata: undefined,
  };
}

function getTypeHalfLife(type: string): number {
  const halfLives: Record<string, number> = {
    'pre_task': 60000,
    'task': 120000,
    'reasoning': 90000,
    'conclusion': 30000,
    'unnamed': 120000,
  };
  return halfLives[type] ?? 120000;
}

/**
 * Serialize Phase Transfer Protocol for export
 */
export function serializePhaseTransfer(
  protocol: PhaseTransferProtocol
): PhaseTransferBenchmarkExport {
  return {
    protocol,
  };
}

/**
 * Deserialize Phase Transfer Protocol from JSON
 */
export function deserializePhaseTransfer(
  json: PhaseTransferBenchmarkExport
): PhaseTransferProtocol {
  return json.protocol;
}

/**
 * Calculate coverage uniqueness from TransferEpisode list
 * (Phase 2 calculation - adapted from v24b)
 */
export function calculatePhase2Coverage(
  episodes: TransferEpisode[]
): Record<string, number> {
  const conceptEpisodes: Map<string, Set<string>> = new Map();
  
  for (const ep of episodes) {
    const concepts = extractConcepts(ep.content);
    for (const concept of concepts) {
      if (!conceptEpisodes.has(concept)) {
        conceptEpisodes.set(concept, new Set());
      }
      conceptEpisodes.get(concept)!.add(ep.phase1.messageId);
    }
  }
  
  const coverageScores: Record<string, number> = {};
  
  for (const ep of episodes) {
    const concepts = extractConcepts(ep.content);
    let uniqueConcepts = 0;
    
    for (const concept of concepts) {
      const episodesWithConcept = conceptEpisodes.get(concept);
      if (episodesWithConcept && episodesWithConcept.size === 1) {
        uniqueConcepts++;
      }
    }
    
    coverageScores[ep.phase1.messageId] = concepts.length > 0 
      ? uniqueConcepts / concepts.length 
      : 0;
  }
  
  return coverageScores;
}

function extractConcepts(content: string): string[] {
  const words = content.toLowerCase().split(/\s+/);
  const stopWords = new Set(['the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been']);
  return words.filter(w => !stopWords.has(w) && w.length > 3);
}

/**
 * Calculate correlation between two score maps
 */
export function calculateCorrelation(
  scores1: Record<string, number>,
  scores2: Record<string, number>
): number {
  const ids = Object.keys(scores1).filter(id => id in scores2);
  if (ids.length < 2) return 0;
  
  const values1 = ids.map(id => scores1[id]);
  const values2 = ids.map(id => scores2[id]);
  
  const mean1 = values1.reduce((a, b) => a + b, 0) / values1.length;
  const mean2 = values2.reduce((a, b) => a + b, 0) / values2.length;
  
  let numerator = 0;
  let denom1 = 0;
  let denom2 = 0;
  
  for (let i = 0; i < ids.length; i++) {
    const diff1 = values1[i] - mean1;
    const diff2 = values2[i] - mean2;
    numerator += diff1 * diff2;
    denom1 += diff1 * diff1;
    denom2 += diff2 * diff2;
  }
  
  if (denom1 === 0 || denom2 === 0) return 0;
  return numerator / Math.sqrt(denom1 * denom2);
}
