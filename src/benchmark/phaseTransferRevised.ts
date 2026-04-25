/**
 * Phase Transfer Interface - REVISED (Session 17)
 * 
 * Purpose: Rebuilt based on Session 16 falsification results.
 * 
 * Key Finding from Session 16:
 * - Phase 1 survival scores have r=0.070 with utility (near zero)
 * - Phase 2 coverage alone has r=0.791 (strong)
 * - Combined survival × coverage has r=0.293 (diluted)
 * 
 * Conclusion: Phase 1 should output SURVIVORS ONLY, not weighted scores.
 * Phase 2 must recalculate coverage from survivors for utility prediction.
 * 
 * Hypothesis: A cleaner separation between survival (Phase 1) and utility (Phase 2)
 * outperforms the combined pipeline.
 */

/**
 * Phase 1 Output: What survived pruning
 * 
 * Phase 1 uses: coverage × decay × boost → keep/maybe/prune decision
 * But ONLY the episode content and metadata survive, NOT weighted scores
 */
export interface Phase1Survivor {
  /** Unique identifier */
  messageId: string;
  
  /** Original content */
  content: string;
  
  /** Episode type for type-specific decay */
  episodeType: 'pre_task' | 'task' | 'reasoning' | 'conclusion';
  
  /** Decision from Phase 1 */
  decision: 'keep' | 'maybe'; // Note: 'prune' episodes don't appear here
  
  /** Raw metadata needed for Phase 2 recalculation */
  /** Time since creation (ms) */
  age: number;
  /** Number of times accessed during Phase 1 */
  accessCount: number;
  /** When this episode was created */
  createdAt: number;
}

/**
 * Phase 2 Input: Recalculated coverage from survivors
 * 
 * Phase 2 recalculates coverage using v24b's method:
 * - Extract concepts from each survivor
 * - For each concept, count how many survivors contain it
 * - coverageUniqueness = (unique concepts in episode) / (total concepts in episode)
 */
export interface Phase2Episode extends Phase1Survivor {
  /** Phase 2 coverage calculation (RECULCULATED, not passed from Phase 1) */
  phase2Coverage: {
    /** Unique concepts in this episode */
    uniqueConcepts: number;
    /** Total concepts in this episode */
    totalConcepts: number;
    /** coverageUniqueness = unique / total */
    coverageRatio: number;
  };
  
  /** Phase 2 utility score (derived from coverage) */
  utilityScore: number;
}

/**
 * Revised Phase Transfer Protocol - NO SURVIVAL SCORES
 */
export interface RevisedPhaseTransferProtocol {
  /** 
   * Phase 1 survivors only (decision != prune)
   * These are the raw episodes that survived
   */
  survivors: Phase1Survivor[];
  
  /** 
   * Phase 2 calculation results
   * Coverage recalculated from survivors ONLY
   */
  phase2Results: Phase2Episode[];
  
  /** Session metadata */
  sessionMetadata: {
    sessionId: string;
    agent: string;
    timestamp: number;
    totalMessages: number;
    survivorCount: number;
  };
  
  /** Phase 1 config (for reproducibility) */
  phase1Config: {
    typeHalfLives: Record<string, number>;
    maxSurvivorRatio: number; // Target: keep only N% of messages
    accessBoostPerRetrieval: number;
  };
}

/**
 * Phase 2 Calculator - Recalculates coverage from survivors
 * 
 * This is the key difference from Session 15:
 * - Session 15 used survivalScore × coverage
 * - Session 17 recalculates coverage fresh from survivors
 * 
 * Why this works better:
 * - Decay and boost from Phase 1 DON'T predict Phase 2 utility (r=0.070)
 * - Coverage recalculated from survivors DOES predict utility (r=0.791)
 */
export function calculatePhase2FromSurvivors(
  survivors: Phase1Survivor[]
): Phase2Episode[] {
  // Step 1: Extract concepts from all survivors
  const conceptCounts: Map<string, number> = new Map();
  const episodeConcepts: Map<string, string[]> = new Map();
  
  for (const survivor of survivors) {
    const concepts = extractConcepts(survivor.content);
    episodeConcepts.set(survivor.messageId, concepts);
    
    for (const concept of concepts) {
      conceptCounts.set(concept, (conceptCounts.get(concept) || 0) + 1);
    }
  }
  
  // Step 2: Calculate coverage uniqueness for each survivor
  const results: Phase2Episode[] = [];
  
  for (const survivor of survivors) {
    const concepts = episodeConcepts.get(survivor.messageId) || [];
    let uniqueCount = 0;
    
    for (const concept of concepts) {
      if (conceptCounts.get(concept) === 1) {
        uniqueCount++;
      }
    }
    
    const coverageRatio = concepts.length > 0 ? uniqueCount / concepts.length : 0;
    
    results.push({
      ...survivor,
      phase2Coverage: {
        uniqueConcepts: uniqueCount,
        totalConcepts: concepts.length,
        coverageRatio,
      },
      // Phase 2 utility = coverage ratio directly (as discovered in Session 16)
      utilityScore: coverageRatio,
    });
  }
  
  return results;
}

/**
 * Convert from Session 60 format to Phase1Survivor
 */
export function adaptV24aSession60(
  v24aOutput: Array<{
    id: string;
    base: number;
    decay: number;
    boost: number;
    survival: number;
    decision: 'keep' | 'maybe' | 'prune';
    age?: number;
    type?: string;
    accesses?: number;
    content?: string;
  }>
): Phase1Survivor[] {
  return v24aOutput
    .filter(msg => msg.decision !== 'prune')
    .map(msg => ({
      messageId: msg.id,
      content: msg.content || `Content for ${msg.id}`,
      episodeType: (msg.type as Phase1Survivor['episodeType']) || 'task',
      decision: msg.decision as 'keep' | 'maybe',
      age: msg.age || 0,
      accessCount: msg.accesses || 0,
      createdAt: Date.now() - (msg.age || 0),
    }));
}

/**
 * Correlation calculation for validation
 */
export function calculateCorrelationRevised(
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

function extractConcepts(content: string): string[] {
  const words = content.toLowerCase().split(/\s+/);
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
    'could', 'should', 'may', 'might', 'must', 'shall', 'can',
    'need', 'dare', 'ought', 'used', 'to', 'of', 'in', 'for',
    'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through',
    'during', 'before', 'after', 'above', 'below', 'between',
    'under', 'again', 'further', 'then', 'once', 'here', 'there'
  ]);
  
  return words.filter(w => !stopWords.has(w) && w.length > 3);
}

/**
 * Export for cross-agent validation
 */
export interface RevisedPhaseTransferExport {
  protocol: RevisedPhaseTransferProtocol;
  validation: {
    /** Phase 2 coverage vs ground truth utility */
    coverageUtilityCorrelation: number;
    /** Baseline: random score vs utility */
    randomCorrelation: number;
    /** Number of survivors tested */
    survivorCount: number;
  };
}

export function exportProtocol(
  protocol: RevisedPhaseTransferProtocol,
  groundTruth: Record<string, number>
): RevisedPhaseTransferExport {
  const coverageScores: Record<string, number> = {};
  for (const ep of protocol.phase2Results) {
    coverageScores[ep.messageId] = ep.utilityScore;
  }
  
  const coverageUtilityCorrelation = calculateCorrelationRevised(
    coverageScores,
    groundTruth
  );
  
  // Random baseline for comparison
  const randomScores: Record<string, number> = {};
  for (const id of Object.keys(groundTruth)) {
    randomScores[id] = Math.random();
  }
  const randomCorrelation = calculateCorrelationRevised(randomScores, groundTruth);
  
  return {
    protocol,
    validation: {
      coverageUtilityCorrelation,
      randomCorrelation,
      survivorCount: protocol.survivors.length,
    },
  };
}
